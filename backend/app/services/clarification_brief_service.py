from copy import deepcopy
from datetime import datetime, timezone
import logging
from typing import Any
from uuid import UUID

from pydantic import ValidationError

from app.core.encryption import EncryptionError, decrypt_brief_document, encrypt_brief_document
from app.database.mongodb import briefs_collection, clarification_sessions_collection
from ai_engine.app.nodes.analysis import PRD_PROMPT_VERSION
from ai_engine.app.schemas import ClarificationProjectPlan, TechnologySuggestionResult
from app.integrations.ai_integration import (
    IntegrationUnavailable,
    generate_clarification_project_brief,
    generate_clarification_technology_suggestions,
)
from app.integrations.email_integration import build_safe_action_url
from app.integrations.email_templates import (
    render_approval_or_revision_email,
    render_requirements_or_prd_ready_email,
)
from app.integrations.evidence_integration import validate_requirements
from app.schemas.brief_schema import GeneratedBrief, Requirement
from app.schemas.auth_schema import AuthUser
from app.security.resource_access import SessionIdentifier, find_project_session_document, project_session_query
from app.schemas.clarification_brief_schema import (
    ALLOWED_APPROVAL_SECTIONS,
    BriefChangeEntry,
    BriefSectionApproval,
    BriefUnresolvedDecision,
    BriefUserRole,
    ClarificationBriefResponse,
    UpdateBriefSectionApprovalsRequest,
)
from app.schemas.clarification_session_schema import (
    ClarificationSessionResponse,
    UpdateClarificationBriefRequest,
)
from app.services.clarification_session_service import (
    SessionConflictError,
    session_response_from_document,
)
from app.services.notification_service import notify_project_participants
from app.services.prd_workflow_service import (
    normalize_generated_user_roles,
    reconcile_client_user_roles,
    revalidate_preserved_user_roles,
    validate_open_question_links,
)
from app.utils.exceptions import AIProcessingError, DatabaseError, EvidenceValidationError, InvalidInputError, NotFoundError


logger = logging.getLogger("briefready")


def _without_mongo_id(document: dict[str, Any]) -> dict[str, Any]:
    internal_fields = {
        "_id", "owner_id", "assigned_freelancer_ids", "authorization_revision", "_ai_metadata",
    }
    stripped = {key: value for key, value in document.items() if key not in internal_fields}
    return decrypt_brief_document(stripped) or {}


def _response_payload(session: ClarificationSessionResponse) -> dict[str, Any]:
    return {
        "original_request": session.original_request,
        "requirements": [item.model_dump() for item in session.requirements if item.active],
        "questions": [
            {
                "id": item.id,
                "requirement_id": item.requirement_id,
                "question": item.question,
                "why_needed": item.why_needed,
                "priority": item.priority,
                "required": item.required,
                "answer": item.answer,
                "skipped": item.skipped,
            }
            for item in session.questions if item.active
        ],
    }


def _unresolved_decisions(
    requirements: list[dict[str, Any]],
    questions: list[dict[str, Any]],
) -> list[BriefUnresolvedDecision]:
    question_by_decision = {
        item["requirement_id"]: item
        for item in questions
        if item.get("active", True)
    }
    unresolved = []
    for requirement in requirements:
        if not requirement.get("active", True) or requirement["status"] not in {"unclear", "missing"}:
            continue
        question = question_by_decision.get(requirement["id"])
        unresolved.append(
            BriefUnresolvedDecision(
                requirement_id=requirement["id"],
                description=requirement["requirement"],
                status=requirement["status"],
                reason=requirement["reason"],
                skipped=question.get("skipped", False) if question else False,
                question_id=question["id"] if question else None,
            )
        )
    return unresolved


async def _existing_brief(
    collection, brief_id: str, session_id: str
) -> ClarificationBriefResponse | None:
    try:
        existing = collection.find_one({"brief_id": brief_id, "clarification_session_id": session_id})
        if existing is None:
            return None
        return ClarificationBriefResponse.model_validate(_without_mongo_id(existing))
    except EncryptionError:
        logger.warning(
            "Brief %s for session %s could not be decrypted with the current key; treating as missing.",
            brief_id,
            session_id,
        )
        return None
    except Exception as exc:
        logger.warning("Failed to retrieve generated brief %s for session %s: %s", brief_id, session_id, type(exc).__name__)
        raise DatabaseError("Generated brief could not be retrieved") from exc


async def get_generated_clarification_brief(
    session_id: SessionIdentifier,
    actor: AuthUser,
) -> ClarificationBriefResponse:
    """Return an existing generated brief for any authorized project reader (owner, assigned freelancer, or admin)."""
    sessions = clarification_sessions_collection()
    briefs = briefs_collection()
    if sessions is None or briefs is None:
        raise DatabaseError("Clarification sessions and briefs require an active MongoDB connection")
    try:
        raw_session = find_project_session_document(sessions, session_id, actor, "read")
    except Exception as exc:
        raise DatabaseError("Clarification session could not be retrieved") from exc
    if raw_session is None:
        raise NotFoundError("Clarification session was not found")
    brief_id = raw_session.get("generated_brief_id")
    if not brief_id:
        raise NotFoundError("No generated brief is linked to this clarification session")
    existing = await _existing_brief(briefs, brief_id, str(session_id))
    if existing is None:
        raise NotFoundError("Generated brief was not found")
    return existing


async def generate_brief_from_clarification_session(
    session_id: SessionIdentifier,
    actor: AuthUser,
    *,
    allow_unresolved: bool = False,
) -> ClarificationBriefResponse:
    sessions = clarification_sessions_collection()
    briefs = briefs_collection()
    if sessions is None or briefs is None:
        raise DatabaseError("Clarification sessions and briefs require an active MongoDB connection")
    try:
        raw_session = find_project_session_document(sessions, session_id, actor, "owner")
    except Exception as exc:
        raise DatabaseError("Clarification session could not be retrieved") from exc
    if raw_session is None:
        raise NotFoundError("Clarification session was not found")

    try:
        session = session_response_from_document(raw_session)
    except ValidationError as exc:
        field_paths = [
            ".".join(str(part) for part in err.get("loc", ()))
            for err in exc.errors()
        ]
        logger.warning(
            "Invalid persisted clarification session %s (%s)",
            session_id,
            field_paths,
        )
        raise InvalidInputError("Clarification session data is invalid") from exc
    except Exception as exc:
        logger.warning("Invalid persisted clarification session %s (%s)", session_id, type(exc).__name__)
        raise InvalidInputError("Clarification session data is invalid") from exc

    if session.generated_brief_id:
        existing = await _existing_brief(briefs, session.generated_brief_id, session.session_id)
        if existing is not None:
            return existing

    if not allow_unresolved and (session.status != "complete" or session.progress.remaining_questions != 0):
        raise InvalidInputError("Answer or skip all required clarification questions before generating a brief")
    if allow_unresolved:
        unanswered_required = [
            q for q in session.questions
            if q.active and q.required and q.answer is None
        ]
        if unanswered_required:
            raise InvalidInputError("Answer all required clarification questions before generating a brief")

    version = len(session.generated_brief_history) + 1
    stable_brief_id = f"BR-CS-{session.session_id.replace('-', '').upper()}-V{version:03d}"
    context = _response_payload(session)
    try:
        raw_plan = await generate_clarification_project_brief(context)
        if hasattr(raw_plan, "model_dump"):
            raw_plan = raw_plan.model_dump()
        generated_user_roles = list(raw_plan.get("user_roles") or [])
        narrative_plan = {
            key: value for key, value in raw_plan.items() if key != "user_roles"
        }
        raw_plan = ClarificationProjectPlan.model_validate(narrative_plan).model_dump()
        raw_plan["user_roles"] = generated_user_roles
        generated = GeneratedBrief.model_validate(
            {
                "requirements": context["requirements"],
                "deliverables": raw_plan["deliverables"],
                "clarification_questions": [
                    {
                        "question": item["question"],
                        "related_requirement_id": item["requirement_id"],
                        "why_needed": item["why_needed"],
                        "priority": item["priority"],
                        "answer": item["answer"],
                        "skipped": item["skipped"],
                        "required": item["required"],
                    }
                    for item in context["questions"]
                ],
                "brief": {
                    "title": raw_plan["title"],
                    "overview": raw_plan["overview"],
                    "scope": raw_plan["scope"],
                    "acceptance_criteria": raw_plan["acceptance_criteria"],
                },
            }
        )
    except IntegrationUnavailable:
        raise
    except Exception as exc:
        raise AIProcessingError("Clarification brief generation returned invalid output") from exc

    source_requirements = [
        item for item in context["requirements"]
        if item.get("information_source") == "original_request"
    ]
    # Restore the private semantic assessments captured during initial
    # classification. They are intentionally absent from the public session
    # schema, but the deterministic evidence validator needs them to retain a
    # confirmed status after rechecking the exact source quote.
    evidence_support_by_id = raw_session.get("_source_evidence_support", {})
    for item in source_requirements:
        assessment = evidence_support_by_id.get(item["id"])
        if assessment is not None:
            item["evidence_support"] = assessment
    try:
        verified_source = await validate_requirements(session.original_request, source_requirements)
    except Exception as exc:
        raise EvidenceValidationError("Clarification brief evidence validation failed") from exc

    verified_by_id = {item["id"]: item for item in verified_source}
    final_requirements: list[dict[str, Any]] = []
    for item in context["requirements"]:
        final_item = deepcopy(item)
        verified = verified_by_id.get(item["id"])
        if verified is not None:
            for key in ("status", "reason", "source_quote", "evidence"):
                final_item[key] = verified.get(key)
        final_requirements.append(Requirement.model_validate(final_item).model_dump())

    active_questions = [item.model_dump() for item in session.questions if item.active]
    unresolved = _unresolved_decisions(final_requirements, active_questions)
    questions = [
        {
            "question": item.question,
            "related_requirement_id": item.requirement_id,
            "why_needed": item.why_needed,
            "priority": item.priority,
            "answer": item.answer,
            "skipped": item.skipped,
            "required": item.required,
        }
        for item in session.questions if item.active
    ]
    prior_brief_doc = None
    if session.generated_brief_history:
        last_brief_id = session.generated_brief_history[-1]
        prior_brief_doc = decrypt_brief_document(
            briefs.find_one(
                {"brief_id": last_brief_id, "clarification_session_id": session.session_id}
            )
        )
    prior_approvals = (
        dict(prior_brief_doc.get("section_approvals", {}))
        if isinstance(prior_brief_doc, dict)
        else {}
    )
    prior_history = (
        list(prior_brief_doc.get("change_history", []))
        if isinstance(prior_brief_doc, dict)
        else []
    )

    brief_narrative = {
        "title": raw_plan["title"],
        "overview": raw_plan["overview"],
        "scope": raw_plan["scope"],
        "acceptance_criteria": raw_plan["acceptance_criteria"],
    }
    deliverables_list = list(raw_plan["deliverables"])
    out_of_scope_list = list(raw_plan["out_of_scope"])
    problem_statement_val = str(raw_plan.get("problem_statement", "") or "")
    objectives_list = list(raw_plan.get("objectives", []) or [])
    target_users_list = list(raw_plan.get("target_users", []) or [])
    roles_list = list(raw_plan.get("user_roles_and_permissions", []) or [])
    structured_roles = normalize_generated_user_roles(
        list(raw_plan.get("user_roles", []) or []),
        final_requirements,
        active_questions,
    )
    if structured_roles:
        roles_list = [
            f"{role['name']}: {role['description']['text']}"
            for role in structured_roles
        ]
    features_list = list(raw_plan.get("features_and_modules", []) or [])
    nfr_list = list(raw_plan.get("non_functional_requirements", []) or [])
    tech_req_list = list(raw_plan.get("technical_requirements", []) or [])
    deps_list = list(raw_plan.get("dependencies", []) or [])
    assumptions_list = list(raw_plan.get("assumptions", []) or [])

    # Never allow AI regeneration to silently overwrite client-approved sections.
    preserved_sections: list[str] = []
    if isinstance(prior_brief_doc, dict):
        prior_brief_obj = prior_brief_doc.get("brief") or {}
        if prior_approvals.get("overview", {}).get("status") == "approved":
            brief_narrative["title"] = str(prior_brief_obj.get("title") or brief_narrative["title"])
            brief_narrative["overview"] = str(prior_brief_obj.get("overview") or brief_narrative["overview"])
            problem_statement_val = str(prior_brief_doc.get("problem_statement", problem_statement_val))
            objectives_list = list(prior_brief_doc.get("objectives", objectives_list))
            preserved_sections.append("overview")
        if prior_approvals.get("scope", {}).get("status") == "approved":
            brief_narrative["scope"] = str(prior_brief_obj.get("scope") or brief_narrative["scope"])
            out_of_scope_list = list(prior_brief_doc.get("out_of_scope", out_of_scope_list))
            structured_roles = revalidate_preserved_user_roles(
                list(prior_brief_doc.get("user_roles") or []),
                final_requirements,
                active_questions,
            )
            roles_list = list(prior_brief_doc.get("user_roles_and_permissions") or roles_list)
            preserved_sections.append("scope")
        elif prior_brief_doc.get("user_roles"):
            previous_roles = list(prior_brief_doc.get("user_roles") or [])
            has_client_edits = any(
                role.get("provenance") == "client_edited"
                or any(workflow.get("provenance") == "client_edited" for workflow in role.get("workflows", []))
                for role in previous_roles
            )
            if has_client_edits:
                structured_roles = revalidate_preserved_user_roles(
                    previous_roles,
                    final_requirements,
                    active_questions,
                )
                roles_list = list(prior_brief_doc.get("user_roles_and_permissions") or roles_list)
                preserved_sections.append("user_roles")
        if prior_approvals.get("deliverables", {}).get("status") == "approved":
            deliverables_list = list(prior_brief_doc.get("deliverables", deliverables_list))
            preserved_sections.append("deliverables")
        if prior_approvals.get("acceptance_criteria", {}).get("status") == "approved":
            brief_narrative["acceptance_criteria"] = list(
                prior_brief_obj.get("acceptance_criteria", brief_narrative["acceptance_criteria"])
            )
            preserved_sections.append("acceptance_criteria")
        if prior_approvals.get("technical_spec", {}).get("status") == "approved":
            nfr_list = list(prior_brief_doc.get("non_functional_requirements", nfr_list))
            tech_req_list = list(prior_brief_doc.get("technical_requirements", tech_req_list))
            deps_list = list(prior_brief_doc.get("dependencies", deps_list))
            preserved_sections.append("technical_spec")

    section_approvals = {
        section: (
            BriefSectionApproval.model_validate(prior_approvals[section]).model_dump()
            if section in prior_approvals
            else BriefSectionApproval(status="draft").model_dump()
        )
        for section in sorted(ALLOWED_APPROVAL_SECTIONS)
    }

    now = datetime.now(timezone.utc)
    change_summary = (
        f"Generated draft v{version} from clarification session"
        + (" (proceeded with unresolved optional items)" if allow_unresolved and session.progress.remaining_questions > 0 else "")
        + (f"; preserved approved sections: {', '.join(preserved_sections)}" if preserved_sections else "")
    )
    change_history = [
        *prior_history,
        BriefChangeEntry(
            revision=len(prior_history) + 1,
            actor_id=actor.id,
            actor_name=actor.full_name,
            actor_role=actor.role,
            action="generated",
            sections_changed=sorted(ALLOWED_APPROVAL_SECTIONS),
            summary=change_summary,
            changed_at=now,
        ).model_dump(),
    ]

    payload = generated.model_dump()
    payload.update(
        {
            "brief_id": stable_brief_id,
            "clarification_session_id": session.session_id,
            "brief_version": version,
            "original_request": session.original_request,
            "requirements": final_requirements,
            "deliverables": deliverables_list,
            "brief": brief_narrative,
            "clarification_questions": questions,
            "out_of_scope": out_of_scope_list,
            "problem_statement": problem_statement_val,
            "objectives": objectives_list,
            "target_users": target_users_list,
            "user_roles_and_permissions": roles_list,
            "user_roles": structured_roles,
            "features_and_modules": features_list,
            "non_functional_requirements": nfr_list,
            "technical_requirements": tech_req_list,
            "dependencies": deps_list,
            "assumptions": assumptions_list,
            "proceeded_with_unresolved": bool(allow_unresolved and session.progress.remaining_questions > 0),
            # Visual styling is handled during design and is not a separate
            # project requirement or clarification checklist.
            "design_parameters": [],
            "section_approvals": section_approvals,
            "change_history": change_history,
            "unresolved_decisions": [item.model_dump() for item in unresolved],
            "missing_information": [
                item.model_dump() for item in unresolved if item.status == "missing"
            ],
            "technical_suggestions": list(raw_plan.get("technical_suggestions", []) or []),
            "draft_status": "draft_awaiting_client_review",
            "created_at": now,
            "updated_at": now,
        }
    )
    try:
        result = ClarificationBriefResponse.model_validate(payload)
    except Exception as exc:
        raise AIProcessingError("Clarification brief failed response validation") from exc

    storage_id = f"clarification-session:{session.session_id}:brief:v{version}"
    brief_document = encrypt_brief_document(result.model_dump())
    brief_document["_id"] = storage_id
    brief_document["_ai_metadata"] = {"prd_prompt_version": PRD_PROMPT_VERSION}
    try:
        briefs.replace_one({"_id": storage_id}, brief_document, upsert=True)
    except Exception as exc:
        raise DatabaseError("Generated brief could not be saved") from exc

    updated_session = deepcopy(raw_session)
    updated_session["generated_brief_id"] = result.brief_id
    updated_session["revision"] = session.revision + 1
    updated_session["updated_at"] = now
    try:
        linked = sessions.replace_one(
            {
                **project_session_query(session_id, actor, "owner"),
                "revision": session.revision,
            },
            updated_session,
            upsert=False,
        )
    except Exception as exc:
        try:
            latest = sessions.find_one(project_session_query(session_id, actor, "owner"))
            if latest and latest.get("generated_brief_id") == result.brief_id:
                return result
            briefs.delete_one({"_id": storage_id})
        except Exception:
            pass
        raise DatabaseError("Generated brief was saved but could not be linked to its session") from exc
    if linked.matched_count != 1:
        latest = sessions.find_one(project_session_query(session_id, actor, "owner"))
        if latest and latest.get("generated_brief_id") == result.brief_id:
            return result
        try:
            briefs.delete_one({"_id": storage_id})
        except Exception:
            pass
        raise SessionConflictError("Clarification session changed while its brief was being generated")
    brief_link = f"/dashboard/clarification-sessions/{session.session_id}"
    brief_url = build_safe_action_url(brief_link)
    notify_project_participants(
        raw_session,
        actor_id=actor.id,
        notification_type="PROJECT_BRIEF_READY",
        title="Project brief is ready for review",
        message=f"A new brief draft for \"{result.brief.title}\" is ready for review.",
        related_session_id=session.session_id,
        link=brief_link,
        email_renderer=lambda _rid: render_requirements_or_prd_ready_email(
            kind="prd",
            project_title=result.brief.title,
            version=result.brief_version,
            action_url=brief_url,
        ),
        email_idempotency_prefix=f"brief-ready:{session.session_id}:v{result.brief_version}",
        email_event_type="prd_ready",
    )
    return result


async def generate_brief_technology_suggestions(
    session_id: SessionIdentifier,
    actor: AuthUser,
) -> ClarificationBriefResponse:
    """Generate and persist advisory technology candidates without changing approved scope."""
    sessions = clarification_sessions_collection()
    briefs = briefs_collection()
    if sessions is None or briefs is None:
        raise DatabaseError("Clarification sessions and briefs require an active MongoDB connection")

    try:
        raw_session = find_project_session_document(sessions, session_id, actor, "owner")
    except Exception as exc:
        raise DatabaseError("Clarification session could not be retrieved") from exc
    if raw_session is None:
        raise NotFoundError("Clarification session was not found")

    try:
        session = session_response_from_document(raw_session)
    except Exception as exc:
        raise InvalidInputError("Clarification session data is invalid") from exc

    brief_id = session.generated_brief_id
    if not brief_id:
        raise NotFoundError("No generated brief is linked to this clarification session")
    try:
        existing = briefs.find_one({"brief_id": brief_id, "clarification_session_id": str(session_id)})
    except EncryptionError:
        logger.warning(
            "Brief %s for session %s could not be decrypted with the current key; treating as missing.",
            brief_id,
            session_id,
        )
        return None
    except Exception as exc:
        logger.warning("Failed to retrieve generated brief %s for session %s: %s", brief_id, session_id, type(exc).__name__)
        raise DatabaseError("Generated brief could not be retrieved") from exc
    if existing is None:
        raise NotFoundError("Generated brief was not found")

    context = {
        "confirmed_requirements": [
            {"requirement": item.requirement, "source_quote": item.source_quote}
            for item in session.requirements
            if item.active and item.status == "confirmed"
        ],
        "confirmed_client_answers": [
            {"question": item.question, "answer": item.answer}
            for item in session.questions
            if item.active and not item.skipped and item.answer and item.answer.strip()
        ],
        "confirmed_technical_requirements": list(existing.get("technical_requirements") or []),
    }
    try:
        raw_result = await generate_clarification_technology_suggestions(context)
        if hasattr(raw_result, "model_dump"):
            raw_result = raw_result.model_dump()
        suggestions = TechnologySuggestionResult.model_validate(raw_result).suggestions
    except IntegrationUnavailable:
        raise
    except Exception as exc:
        raise AIProcessingError("Technology suggestions could not be generated") from exc

    normalized: list[str] = []
    seen: set[str] = set()
    for suggestion in suggestions:
        value = " ".join(suggestion.split())
        key = value.casefold()
        if value and key not in seen:
            seen.add(key)
            normalized.append(value)
        if len(normalized) == 6:
            break

    updated = _without_mongo_id(existing)
    if updated.get("technical_suggestions", []) == normalized:
        return ClarificationBriefResponse.model_validate(updated)

    now = datetime.now(timezone.utc)
    history = list(updated.get("change_history") or [])
    history.append(
        BriefChangeEntry(
            revision=len(history) + 1,
            actor_id=actor.id,
            actor_name=actor.full_name,
            actor_role=actor.role,
            action="updated",
            sections_changed=["technical_suggestions"],
            summary="Generated optional implementation technology suggestions; confirmed scope unchanged",
            changed_at=now,
        ).model_dump()
    )
    current_revision = int(updated.get("revision", 0))
    updated["technical_suggestions"] = normalized
    updated["change_history"] = history
    updated["revision"] = current_revision + 1
    updated["updated_at"] = now
    try:
        result = ClarificationBriefResponse.model_validate(updated)
        stored = encrypt_brief_document(result.model_dump())
        stored["_id"] = existing["_id"]
        saved = briefs.replace_one(
            {
                "_id": existing["_id"],
                "brief_id": brief_id,
                "clarification_session_id": str(session_id),
                "revision": current_revision,
            },
            stored,
            upsert=False,
        )
        if saved.matched_count != 1:
            raise SessionConflictError("Brief changed while technology suggestions were being generated")
        return result
    except (SessionConflictError, NotFoundError, DatabaseError):
        raise
    except Exception as exc:
        raise DatabaseError("Technology suggestions could not be saved") from exc


async def update_generated_clarification_brief(
    session_id: UUID,
    changes: UpdateClarificationBriefRequest,
    actor: AuthUser,
) -> ClarificationBriefResponse:
    sessions = clarification_sessions_collection()
    briefs = briefs_collection()
    if sessions is None or briefs is None:
        raise DatabaseError("Clarification sessions and briefs require an active MongoDB connection")
    try:
        session = sessions.find_one(project_session_query(session_id, actor, "owner"))
    except Exception as exc:
        raise DatabaseError("Clarification session could not be retrieved") from exc
    if session is None:
        raise NotFoundError("Clarification session was not found")
    brief_id = session.get("generated_brief_id")
    if not brief_id:
        raise NotFoundError("No generated brief is linked to this clarification session")
    try:
        existing = briefs.find_one({"brief_id": brief_id, "clarification_session_id": str(session_id)})
        if existing is None:
            raise NotFoundError("Generated brief was not found")
        updated = _without_mongo_id(existing)
        prev_brief = updated.get("brief") or {}
        sections_changed: list[str] = []
        if prev_brief.get("title") != changes.title:
            sections_changed.append("title")
        if prev_brief.get("overview") != changes.overview:
            sections_changed.append("overview")
        if prev_brief.get("scope") != changes.scope:
            sections_changed.append("scope")
        if list(updated.get("deliverables", [])) != changes.deliverables:
            sections_changed.append("deliverables")
        if list(prev_brief.get("acceptance_criteria", [])) != changes.acceptance_criteria:
            sections_changed.append("acceptance_criteria")
        if list(updated.get("out_of_scope", [])) != changes.out_of_scope:
            sections_changed.append("out_of_scope")

        updated["brief"] = {
            **prev_brief,
            "title": changes.title,
            "overview": changes.overview,
            "scope": changes.scope,
            "acceptance_criteria": changes.acceptance_criteria,
        }
        updated["deliverables"] = changes.deliverables
        updated["out_of_scope"] = changes.out_of_scope

        optional_spec_fields = (
            "problem_statement",
            "objectives",
            "target_users",
            "user_roles_and_permissions",
            "features_and_modules",
            "non_functional_requirements",
            "technical_requirements",
            "dependencies",
            "assumptions",
        )
        for spec_field in optional_spec_fields:
            if spec_field == "user_roles_and_permissions" and changes.user_roles is not None:
                # Section 08 is now edited as structured roles and workflows.
                continue
            new_val = getattr(changes, spec_field, None)
            if new_val is not None:
                if updated.get(spec_field) != new_val:
                    sections_changed.append(spec_field)
                updated[spec_field] = new_val

        if changes.user_roles is not None:
            normalized_existing_roles = [
                BriefUserRole.model_validate(role).model_dump()
                for role in updated.get("user_roles", [])
            ]
            reconciled_roles = reconcile_client_user_roles(
                changes.user_roles,
                normalized_existing_roles,
            )
            reconciled_roles = validate_open_question_links(
                reconciled_roles,
                list(session.get("requirements") or []),
                list(session.get("questions") or []),
            )
            if normalized_existing_roles != reconciled_roles:
                sections_changed.append("user_roles")
            updated["user_roles"] = reconciled_roles
            updated["user_roles_and_permissions"] = [
                f"{role['name']}: {role['description']['text']}"
                for role in reconciled_roles
            ]

        now = datetime.now(timezone.utc)
        approvals = dict(updated.get("section_approvals") or {})
        approval_reset_map = {
            "overview": {"title", "overview", "problem_statement", "objectives"},
            "scope": {"scope", "out_of_scope", "target_users", "user_roles_and_permissions", "user_roles", "features_and_modules"},
            "deliverables": {"deliverables"},
            "acceptance_criteria": {"acceptance_criteria"},
            "technical_spec": {"non_functional_requirements", "technical_requirements", "dependencies", "assumptions"},
        }
        changed_set = set(sections_changed)
        for approval_key, triggers in approval_reset_map.items():
            if changed_set & triggers and approvals.get(approval_key, {}).get("status") == "approved":
                approvals[approval_key] = BriefSectionApproval(
                    status="draft",
                    updated_by_id=actor.id,
                    updated_by_name=actor.full_name,
                    updated_by_role=actor.role,
                    note="Reset to draft after section content edit",
                    updated_at=now,
                ).model_dump()
        if approvals:
            updated["section_approvals"] = approvals
            if any(entry.get("status") != "approved" for entry in approvals.values()):
                updated["draft_status"] = "draft_awaiting_client_review"

        history = list(updated.get("change_history") or [])
        summary = (
            f"Edited sections: {', '.join(sections_changed)}"
            if sections_changed
            else "Saved brief without section diffs"
        )
        history.append(
            BriefChangeEntry(
                revision=len(history) + 1,
                actor_id=actor.id,
                actor_name=actor.full_name,
                actor_role=actor.role,
                action="updated",
                sections_changed=sections_changed or ["brief"],
                summary=summary,
                changed_at=now,
            ).model_dump()
        )
        updated["change_history"] = history
        updated["updated_at"] = now
        result = ClarificationBriefResponse.model_validate(updated)
        stored = encrypt_brief_document(result.model_dump())
        stored["_id"] = existing.get("_id", f"clarification-session:{session_id}")
        saved = briefs.replace_one(
            {"_id": stored["_id"], "brief_id": brief_id, "clarification_session_id": str(session_id)},
            stored,
            upsert=False,
        )
        if saved.matched_count != 1:
            raise DatabaseError("Generated brief could not be updated")
        if sections_changed:
            notify_project_participants(
                session,
                actor_id=actor.id,
                notification_type="PROJECT_BRIEF_UPDATED",
                title="Project brief was updated",
                message=f"The brief for \"{str((updated.get('brief') or {}).get('title') or 'your project')}\" was updated and may need review.",
                related_session_id=str(session_id),
                link=f"/dashboard/clarification-sessions/{session_id}",
                send_email=False,
            )
        return result
    except (NotFoundError, DatabaseError):
        raise
    except Exception as exc:
        raise DatabaseError("Generated brief could not be updated") from exc


async def update_clarification_brief_approvals(
    session_id: UUID,
    request: UpdateBriefSectionApprovalsRequest,
    actor: AuthUser,
) -> ClarificationBriefResponse:
    """Update client/admin section-level approval statuses and record change history."""
    invalid_keys = [k for k in request.section_approvals if k not in ALLOWED_APPROVAL_SECTIONS]
    if invalid_keys:
        raise InvalidInputError(f"Unsupported approval sections: {', '.join(sorted(invalid_keys))}")

    sessions = clarification_sessions_collection()
    briefs = briefs_collection()
    if sessions is None or briefs is None:
        raise DatabaseError("Clarification sessions and briefs require an active MongoDB connection")
    session = sessions.find_one(project_session_query(session_id, actor, "owner"))
    if session is None:
        raise NotFoundError("Clarification session was not found")
    brief_id = session.get("generated_brief_id")
    if not brief_id:
        raise NotFoundError("No generated brief is linked to this clarification session")

    existing = briefs.find_one({"brief_id": brief_id, "clarification_session_id": str(session_id)})
    if existing is None:
        raise NotFoundError("Generated brief was not found")

    now = datetime.now(timezone.utc)
    updated = _without_mongo_id(existing)
    approvals = {
        section: (
            BriefSectionApproval.model_validate(updated.get("section_approvals", {})[section]).model_dump()
            if section in updated.get("section_approvals", {})
            else BriefSectionApproval(status="draft").model_dump()
        )
        for section in sorted(ALLOWED_APPROVAL_SECTIONS)
    }
    changed_sections: list[str] = []
    for section, next_state in request.section_approvals.items():
        changed_sections.append(f"{section}:{next_state}")
        approvals[section] = BriefSectionApproval(
            status=next_state,
            updated_by_id=actor.id,
            updated_by_name=actor.full_name,
            updated_by_role=actor.role,
            note=request.note,
            updated_at=now,
        ).model_dump()

    updated["section_approvals"] = approvals
    was_approved = existing.get("draft_status") == "approved"
    all_approved = all(entry.get("status") == "approved" for entry in approvals.values())
    updated["draft_status"] = "approved" if all_approved else "draft_awaiting_client_review"

    history = list(updated.get("change_history") or [])
    history.append(
        BriefChangeEntry(
            revision=len(history) + 1,
            actor_id=actor.id,
            actor_name=actor.full_name,
            actor_role=actor.role,
            action="section_approval_updated",
            sections_changed=sorted(request.section_approvals.keys()),
            summary=f"Section approvals updated ({', '.join(changed_sections)})",
            changed_at=now,
        ).model_dump()
    )
    updated["change_history"] = history
    updated["updated_at"] = now

    result = ClarificationBriefResponse.model_validate(updated)
    stored = encrypt_brief_document(result.model_dump())
    stored["_id"] = existing.get("_id", f"clarification-session:{session_id}")
    saved = briefs.replace_one(
        {"_id": stored["_id"], "brief_id": brief_id, "clarification_session_id": str(session_id)},
        stored,
        upsert=False,
    )
    if saved.matched_count != 1:
        raise DatabaseError("Generated brief approvals could not be saved")
    if all_approved and not was_approved:
        project_title = str((updated.get("brief") or {}).get("title") or "your project")
        brief_link = f"/dashboard/clarification-sessions/{session_id}"
        brief_url = build_safe_action_url(brief_link)
        notify_project_participants(
            session,
            actor_id=actor.id,
            notification_type="PROJECT_BRIEF_APPROVED",
            title="Project brief approved",
            message=f"The brief for \"{project_title}\" is approved and ready for delivery planning.",
            related_session_id=str(session_id),
            link=brief_link,
            email_renderer=lambda _rid: render_approval_or_revision_email(
                subject=f"Project brief approved: {project_title}",
                heading="Project brief sections approved",
                summary=f"The brief draft for \"{project_title}\" was approved and is ready for feasibility & delivery planning.",
                project_title=project_title,
                who_needs_to_act="Assigned collaborators & project owner",
                approval_state="Brief approved by client",
                version_label=f"v{result.brief_version}",
                action_url=brief_url,
                cta_label="Open approved brief",
            ),
            email_idempotency_prefix=f"brief-approved:{session_id}:v{result.brief_version}",
            email_event_type="brief_approved",
        )
    return result
