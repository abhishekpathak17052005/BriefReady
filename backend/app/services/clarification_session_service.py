from copy import deepcopy
import asyncio
from datetime import datetime, timezone
import logging
from time import perf_counter
from typing import Any
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict
from pydantic import ValidationError

from ai_engine.app.nodes.analysis import (
    CLARIFICATION_PROMPT_VERSION,
    validate_classification_identity,
)
from ai_engine.app.schemas import (
    ClassifiedRequirement,
    ClarificationDecisionDraft,
    MAX_DISCOVERY_QUESTIONS,
)
from app.database.mongodb import (
    assignment_audit_logs_collection,
    briefs_collection,
    clarification_sessions_collection,
    freelancer_profiles_collection,
    users_collection,
)
from app.core.encryption import decrypt_brief_document
from app.core.stage_timing import trace_stage
from app.core.request_context import current_request_id
from app.core.config import get_settings
from app.integrations.ai_integration import (
    IntegrationUnavailable,
    analyze_clarification_session,
    generate_clarification_followups,
    recommend_clarification_decision,
)
from app.integrations.evidence_integration import validate_requirements
from app.integrations.email_integration import build_safe_action_url
from app.integrations.email_templates import (
    render_project_assignment_email,
    render_requirements_or_prd_ready_email,
)
from app.services.knowledge_retrieval_service import retrieve_knowledge
from app.services.notification_service import (
    create_notification,
    notify_project_participants,
    send_templated_notification_email,
)
from app.schemas.brief_schema import Requirement
from app.schemas.auth_schema import (
    AuthUser,
    ProjectAssignedFreelancer,
    ProjectAssignmentsResponse,
)
from app.security.resource_access import (
    SessionIdentifier,
    find_project_session_document,
    project_list_query,
    project_session_query,
)
from app.schemas.clarification_session_schema import (
    AnswerRevision,
    ClarificationSessionResponse,
    CoverageDimensionItem,
    DiscoveryRecommendationResponse,
    DiscoverySummaryResponse,
    RequirementsContractScope,
    RequirementsOutputContract,
    SessionProgress,
    SessionQuestion,
    SessionRequirement,
    ProjectListItem,
    ProjectListResponse,
    SubmitClarificationAnswerRequest,
    _expected_progress,
)
from app.utils.exceptions import (
    AIProcessingError, AIProviderError, DatabaseError, InvalidInputError,
    EvidenceValidationError, NotFoundError, StructuredOutputError,
)


logger = logging.getLogger("briefready")
MAX_ACTIVE_CLARIFICATION_QUESTIONS = MAX_DISCOVERY_QUESTIONS
MAX_INITIAL_CLARIFICATION_QUESTIONS = MAX_ACTIVE_CLARIFICATION_QUESTIONS
CLARIFICATION_FOLLOWUP_TIMEOUT_SECONDS = 8.0
INITIAL_CLARIFICATION_RETRIEVAL_TIMEOUT_SECONDS = 1.5


def _retrieve_reference_context(query: str) -> list[dict[str, Any]]:
    try:
        result = retrieve_knowledge(query)
    except Exception as exc:
        logger.warning("Knowledge retrieval skipped due to unexpected error: %s", type(exc).__name__)
        return []
    if result.status != "ok" or not result.hits:
        logger.info("Clarification knowledge context unavailable: %s", result.status)
        return []
    return [
        {
            "doc_id": hit.doc_id,
            "title": hit.title,
            "source": hit.source,
            "source_type": hit.source_type,
            "category": hit.category,
            "score": hit.score,
            "excerpt": hit.text,
        }
        for hit in result.hits
    ]


class _ExtractedRequirement(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str
    requirement: str
    source_quote: str


class _InitialClarificationAnalysis(BaseModel):
    model_config = ConfigDict(extra="forbid")
    project_description: str
    extracted_requirements: list[_ExtractedRequirement]
    requirements: list[ClassifiedRequirement]
    decisions: list[ClarificationDecisionDraft]


class SessionConflictError(RuntimeError):
    """The session changed since it was read for an answer update."""


def _normalize(value: str) -> str:
    return " ".join(value.split()).casefold()


def _progress(questions: list[dict[str, Any]]) -> SessionProgress:
    validated = [SessionQuestion.model_validate(item) for item in questions]
    return SessionProgress.model_validate(_expected_progress(validated))


def _refresh_progress(document: dict[str, Any]) -> None:
    progress = _progress(document.get("questions", []))
    document["progress"] = progress.model_dump()
    document["status"] = progress.completion_status


def _current_question(questions: list[dict[str, Any]]) -> dict[str, Any] | None:
    return next(
        (
            item for item in questions
            if item.get("active", True) and item.get("answer") is None and not item.get("skipped", False)
        ),
        None,
    )


def session_response_from_document(document: dict[str, Any]) -> ClarificationSessionResponse:
    """Normalize a persisted session into its public shape, deriving response-only fields."""
    # Semantic source assessments are needed when the original requirements are
    # revalidated during brief generation, but are internal workflow metadata.
    now = datetime.now(timezone.utc)
    response_data = {
        key: value for key, value in document.items()
        if key not in {
            "_id", "_source_evidence_support", "owner_id",
            "assigned_freelancer_ids", "authorization_revision", "_ai_metadata",
            "created_by", "prd_title", "prd_original_input",
        }
    }
    response_data["session_id"] = str(document.get("session_id") or document["_id"])
    response_data["original_request"] = str(
        document.get("original_request")
        or document.get("prd_original_input")
        or document.get("prd_title")
        or "Untitled project"
    )
    response_data["requirements"] = list(document.get("requirements") or [])
    response_data["questions"] = list(document.get("questions") or [])
    created_at = document.get("created_at") or document.get("updated_at") or now
    response_data["created_at"] = created_at
    response_data["updated_at"] = document.get("updated_at") or created_at
    response_data["revision"] = int(document.get("revision") or 0)
    response_data["current_question"] = _current_question(response_data["questions"])
    response_data["progress"] = _progress(response_data["questions"])
    response_data["status"] = response_data["progress"].completion_status
    return ClarificationSessionResponse.model_validate(response_data)


def _next_identifier(items: list[dict[str, Any]], prefix: str, field: str = "id") -> str:
    largest = 0
    for item in items:
        value = item.get(field, "")
        if isinstance(value, str) and value.startswith(f"{prefix}-"):
            suffix = value[len(prefix) + 1 :]
            if suffix.isdigit():
                largest = max(largest, int(suffix))
    return f"{prefix}-{largest + 1:03d}"


def _append_decisions(
    document: dict[str, Any],
    proposals: list[ClarificationDecisionDraft],
    *,
    parent_question_id: str | None = None,
    max_questions: int = MAX_ACTIVE_CLARIFICATION_QUESTIONS,
) -> None:
    requirements = document["requirements"]
    questions = document["questions"]
    active_question_count = sum(1 for item in questions if item.get("active", True))
    if active_question_count + len(proposals) > max_questions:
        raise ValueError("Clarification session cannot exceed active question capacity")
    known_ids = {item["id"] for item in requirements}
    seen_decisions = {
        _normalize(item["requirement"])
        for item in requirements
        if item.get("active", True)
    }
    seen_questions = {
        _normalize(item["question"])
        for item in questions
        if item.get("active", True)
    }

    for proposal in proposals:
        if active_question_count >= max_questions:
            break
        normalized_decision = _normalize(proposal.decision)
        normalized_question = _normalize(proposal.question)
        if not normalized_decision or not normalized_question:
            continue
        if normalized_decision in seen_decisions or normalized_question in seen_questions:
            continue
        related_req_id = (
            proposal.related_requirement_id
            if proposal.related_requirement_id in known_ids
            else None
        )

        decision_id = _next_identifier(requirements, "DEC")
        question_id = _next_identifier(questions, "Q")
        if related_req_id and related_req_id.startswith("DEC-"):
            parent_decision_id = related_req_id
            based_on_requirement_id = None
        else:
            parent_decision_id = None
            based_on_requirement_id = related_req_id

        requirements.append(
            SessionRequirement(
                id=decision_id,
                requirement=proposal.decision,
                status="missing",
                reason=proposal.reason,
                priority=proposal.priority,
                source_quote=None,
                evidence=None,
                information_source="none",
                based_on_requirement_id=based_on_requirement_id,
                parent_decision_id=parent_decision_id,
            ).model_dump()
        )
        input_type = getattr(proposal, "input_type", "single_choice")
        allow_custom = getattr(proposal, "allow_custom_answer", True)
        options = list(proposal.suggested_options or [])
        if input_type in {"single_choice", "multiple_choice"} and allow_custom:
            if not any(_normalize(option) == "other" for option in options):
                options.append("Other")
        questions.append(
            SessionQuestion(
                id=question_id,
                requirement_id=decision_id,
                category=getattr(proposal, "category", "Core Functionality"),
                input_type=input_type,
                question=proposal.question,
                why_needed=proposal.why_needed,
                helper_text=getattr(proposal, "helper_text", None),
                placeholder=getattr(proposal, "placeholder", None),
                suggested_options=options,
                allow_multiple=getattr(proposal, "allow_multiple", False) or input_type == "multiple_choice",
                allow_custom_answer=allow_custom,
                structured_fields=[
                    f.model_dump() if hasattr(f, "model_dump") else dict(f)
                    for f in (getattr(proposal, "structured_fields", None) or [])
                ],
                validation_rules=dict(getattr(proposal, "validation_rules", None) or {}),
                priority=proposal.priority,
                required=proposal.priority == "required",
                parent_question_id=parent_question_id,
            ).model_dump()
        )
        active_question_count += 1
        known_ids.add(decision_id)
        seen_decisions.add(normalized_decision)
        seen_questions.add(normalized_question)


def _deactivate_followups(document: dict[str, Any], parent_question_id: str) -> None:
    questions = document["questions"]
    requirements_by_id = {item["id"]: item for item in document["requirements"]}
    parents = {parent_question_id}
    changed = True
    while changed:
        changed = False
        for question in questions:
            if question.get("active", True) and question.get("parent_question_id") in parents:
                question["active"] = False
                requirement = requirements_by_id.get(question["requirement_id"])
                if requirement is not None:
                    requirement["active"] = False
                parents.add(question["id"])
                changed = True


async def create_clarification_session(project_description: str, actor: AuthUser) -> ClarificationSessionResponse:
    request_started = perf_counter()
    collection = clarification_sessions_collection()
    if collection is None:
        raise DatabaseError("Clarification sessions are unavailable because MongoDB is disconnected")

    async with trace_stage("reference_knowledge_retrieval"):
        try:
            reference_knowledge = await asyncio.wait_for(
                asyncio.to_thread(_retrieve_reference_context, project_description),
                timeout=min(
                    INITIAL_CLARIFICATION_RETRIEVAL_TIMEOUT_SECONDS,
                    get_settings().knowledge_retrieval_timeout_seconds,
                ),
            )
        except asyncio.TimeoutError:
            logger.warning("Optional reference retrieval timed out; continuing without context",
                           extra={"request_id": current_request_id(), "stage": "reference_knowledge_retrieval"})
            reference_knowledge = []
    try:
        async with trace_stage("clarification_ai_workflow"):
            raw_analysis = (
                await analyze_clarification_session(
                    project_description,
                    reference_knowledge=reference_knowledge,
                )
                if reference_knowledge
                else await analyze_clarification_session(project_description)
            )
    except IntegrationUnavailable:
        raise
    except ValidationError as exc:
        logger.exception("Gemini returned invalid structured clarification output", extra={"stage": "clarification_ai_workflow"})
        raise StructuredOutputError("The AI returned clarification data that could not be validated. Please retry.") from exc
    except Exception as exc:
        logger.exception("Clarification AI provider failed", extra={"stage": "clarification_ai_workflow"})
        raise AIProviderError("The AI clarification service is unavailable. Please retry.") from exc

    try:
        async with trace_stage("structured_output_validation"):
            analysis = _InitialClarificationAnalysis.model_validate(raw_analysis)
        if analysis.project_description != project_description.strip():
            raise ValueError("Clarification analysis changed the original project description")
        extracted = [item.model_dump() for item in analysis.extracted_requirements]
        validate_classification_identity(extracted, analysis.requirements)
    except Exception as exc:
        logger.exception("Clarification structured output validation failed", extra={"stage": "structured_output_validation"})
        raise StructuredOutputError("The AI returned clarification data that could not be validated. Please retry.") from exc

    try:
        async with trace_stage("evidence_validation"):
            evidence_checked = await validate_requirements(
                analysis.project_description,
                [item.model_dump() for item in analysis.requirements],
            )
    except Exception as exc:
        logger.exception("Clarification evidence validation failed", extra={"stage": "evidence_validation"})
        raise EvidenceValidationError("Project requirements could not be verified against the request.") from exc

    try:
        source_evidence_support = {
            item.id: item.evidence_support
            for item in analysis.requirements
            if item.status != "missing" and item.evidence_support is not None
        }
        original_requirements = [
            SessionRequirement(
                id=item.id,
                requirement=item.requirement,
                status=item.status,
                reason=item.reason,
                priority=item.priority,
                source_quote=item.source_quote,
                evidence=item.evidence,
                information_source="original_request",
            ).model_dump()
            for item in (Requirement.model_validate(value) for value in evidence_checked)
        ]
    except Exception as exc:
        logger.exception("Validated clarification requirements could not be prepared", extra={"stage": "requirement_mapping"})
        raise StructuredOutputError("The AI returned clarification data that could not be validated. Please retry.") from exc

    now = datetime.now(timezone.utc)
    session_id = str(uuid4())
    document: dict[str, Any] = {
        "_id": session_id,
        "session_id": session_id,
        "owner_id": actor.id,
        "assigned_freelancer_ids": [],
        "authorization_revision": 0,
        "original_request": analysis.project_description,
        "requirements": original_requirements,
        "_source_evidence_support": source_evidence_support,
        "_ai_metadata": {"clarification_prompt_version": CLARIFICATION_PROMPT_VERSION},
        "questions": [],
        "created_at": now,
        "updated_at": now,
        "revision": 0,
    }
    try:
        _append_decisions(
            document,
            analysis.decisions,
            max_questions=MAX_INITIAL_CLARIFICATION_QUESTIONS,
        )
        _refresh_progress(document)
        async with trace_stage("session_persistence"):
            collection.insert_one(document)
    except (ValueError, TypeError) as exc:
        raise AIProcessingError("Clarification analysis returned invalid decisions") from exc
    except Exception as exc:
        raise DatabaseError("Clarification session could not be saved") from exc
    logger.info("Clarification request total", extra={"request_id": current_request_id(), "stage": "clarification_total",
        "duration_ms": round((perf_counter() - request_started) * 1000, 2), "status": "success"})
    return session_response_from_document(document)


def _get_session(
    collection, session_id: SessionIdentifier, actor: AuthUser, *, access: str = "read"
) -> dict[str, Any]:
    try:
        document = find_project_session_document(collection, session_id, actor, access)
    except Exception as exc:
        raise DatabaseError("Clarification session could not be retrieved") from exc
    if document is None:
        raise NotFoundError("Clarification session was not found")
    return document


async def get_clarification_session(
    session_id: SessionIdentifier, actor: AuthUser
) -> ClarificationSessionResponse:
    collection = clarification_sessions_collection()
    if collection is None:
        raise DatabaseError("Clarification sessions are unavailable because MongoDB is disconnected")
    document = _get_session(collection, session_id, actor)
    return session_response_from_document(document)


def list_clarification_sessions(
    actor: AuthUser,
    *,
    offset: int = 0,
    limit: int = 20,
    status_filter: str | None = None,
    scope: str = "all",
) -> ProjectListResponse:
    """Return a paginated, role-scoped project list without internal access metadata."""
    collection = clarification_sessions_collection()
    if collection is None:
        raise DatabaseError("Clarification sessions are unavailable because MongoDB is disconnected")
    query = project_list_query(actor, scope)  # owner/assignment always comes from the session actor
    query["deletion_status"] = {"$ne": "DELETION_PENDING"}
    if status_filter is not None:
        query["status"] = status_filter
    try:
        total = collection.count_documents(query)
        documents = list(
            collection.find(query)
            .sort([("updated_at", -1), ("_id", 1)])
            .skip(offset)
            .limit(limit)
        )
        items = []
        now = datetime.now(timezone.utc)
        for document in documents:
            progress = _progress(document.get("questions", []) or [])
            raw_request = (
                document.get("original_request")
                or document.get("prd_original_input")
                or document.get("prd_title")
                or "Untitled project"
            )
            created_at = document.get("created_at") or document.get("updated_at") or now
            updated_at = document.get("updated_at") or created_at
            items.append(ProjectListItem(
                session_id=str(document.get("session_id") or document["_id"]),
                original_request=str(raw_request),
                status=progress.completion_status,
                created_at=created_at,
                updated_at=updated_at,
                revision=int(document.get("revision", 0)),
                has_brief=bool(document.get("generated_brief_id")),
                progress=progress,
            ))
        return ProjectListResponse(items=items, total=total, offset=offset, limit=limit)
    except Exception as exc:
        if isinstance(exc, DatabaseError):
            raise
        raise DatabaseError("Clarification sessions could not be listed") from exc


async def submit_clarification_answer(
    session_id: UUID,
    question_id: str,
    submission: SubmitClarificationAnswerRequest,
    actor: AuthUser,
) -> ClarificationSessionResponse:
    collection = clarification_sessions_collection()
    if collection is None:
        raise DatabaseError("Clarification sessions are unavailable because MongoDB is disconnected")
    original_document = _get_session(collection, session_id, actor, access="owner")
    document = deepcopy(original_document)
    question = next(
        (item for item in document["questions"] if item["id"] == question_id and item.get("active", True)),
        None,
    )
    if question is None:
        raise NotFoundError("Clarification question was not found in this session")
    if submission.skipped and question["required"]:
        raise InvalidInputError("Required clarification questions cannot be skipped")
    if question.get("answer") is None and not question.get("skipped", False):
        current = _current_question(document["questions"])
        if current is None or current["id"] != question_id:
            raise InvalidInputError("Answer the current clarification question first")

    answer = submission.answer
    selected_options = list(submission.selected_options or [])
    skipped = submission.skipped
    if (
        question.get("answer") == answer
        and question.get("skipped", False) == skipped
        and list(question.get("selected_options", [])) == selected_options
    ):
        return session_response_from_document(document)

    _deactivate_followups(document, question_id)
    prior_answer = question.get("answer")
    prior_skipped = bool(question.get("skipped", False))
    previous_brief_id = document.pop("generated_brief_id", None)
    if previous_brief_id:
        document.setdefault("generated_brief_history", []).append(previous_brief_id)
    question.setdefault("history", []).append(
        AnswerRevision(
            previous_answer=prior_answer,
            previous_skipped=prior_skipped,
            answer=answer,
            skipped=skipped,
            changed_at=datetime.now(timezone.utc),
        ).model_dump()
    )
    question["answer"] = answer
    question["selected_options"] = [] if skipped else selected_options
    question["skipped"] = skipped
    question["deferred"] = bool(skipped and question.get("priority") == "important")
    if submission.additional_context is not None:
        question["additional_context"] = submission.additional_context.strip() or None
    if submission.recommendation_accepted and not skipped:
        question["recommendation_status"] = "accepted"
    elif question.get("recommendation_status") == "pending_review" and not skipped:
        question["recommendation_status"] = "rejected"

    decision = next(
        (item for item in document["requirements"] if item["id"] == question["requirement_id"] and item.get("active", True)),
        None,
    )
    if decision is None:
        raise InvalidInputError("Clarification question is not linked to an active decision")
    if skipped:
        decision.update(
            {
                "status": "missing",
                "client_answer": None,
                "information_source": "none",
                "reason": "The client skipped this optional decision.",
            }
        )
    else:
        decision.update(
            {
                "status": "confirmed",
                "client_answer": answer,
                "information_source": "client_answer",
                "reason": "The client explicitly supplied this answer.",
            }
        )

    if answer is not None:
        active_requirements = [item for item in document["requirements"] if item.get("active", True)]
        active_questions = [item for item in document["questions"] if item.get("active", True)]
        remaining_question_capacity = max(
            0, MAX_ACTIVE_CLARIFICATION_QUESTIONS - len(active_questions)
        )
        if remaining_question_capacity > 0:
            context = {
                "original_request": document["original_request"],
                "requirements": active_requirements,
                "requirement_ids": [
                    item["id"] for item in active_requirements
                    if item["information_source"] == "original_request"
                ],
                "decision_ids": [
                    item["id"] for item in active_requirements
                    if item["information_source"] != "original_request"
                ],
                "active_questions": [
                    {
                        "id": item["id"],
                        "requirement_id": item["requirement_id"],
                        "question": item["question"],
                        "answer": item.get("answer"),
                        "skipped": item.get("skipped", False),
                        "required": item["required"],
                        "priority": item.get("priority", "required" if item.get("required") else "optional"),
                    }
                    for item in active_questions
                ],
                "remaining_question_capacity": remaining_question_capacity,
                "answered_question": {
                    "id": question["id"],
                    "requirement_id": question["requirement_id"],
                    "question": question["question"],
                    "priority": question.get("priority", "required" if question.get("required") else "optional"),
                    "required": question["required"],
                },
                "answer": answer,
            }
            prior_confirmed_snapshot = {
                item["id"]: deepcopy(item)
                for item in document["requirements"]
                if item.get("active", True) and item.get("status") == "confirmed"
            }
            try:
                # A clarification answer is already useful on its own. Keep optional
                # follow-up discovery from holding the save request for Gemini retries.
                async with trace_stage("clarification_followup_ai"):
                    raw_proposals = await asyncio.wait_for(
                        generate_clarification_followups(context),
                        timeout=CLARIFICATION_FOLLOWUP_TIMEOUT_SECONDS,
                    )
                if raw_proposals is None:
                    raw_proposals = []
                elif isinstance(raw_proposals, dict) and isinstance(raw_proposals.get("decisions"), list):
                    raw_proposals = raw_proposals["decisions"]
                proposals = []
                for item in raw_proposals[:remaining_question_capacity]:
                    try:
                        proposals.append(ClarificationDecisionDraft.model_validate(item))
                    except ValidationError as item_exc:
                        logger.warning(
                            "Skipped invalid follow-up proposal",
                            extra={
                                "request_id": current_request_id(),
                                "session_id": str(session_id),
                                "question_id": question_id,
                                "stage": "followup_validation",
                                "errors": item_exc.errors(),
                            },
                        )
                if proposals:
                    candidate_doc = deepcopy(document)
                    _append_decisions(
                        candidate_doc,
                        proposals,
                        parent_question_id=question_id,
                    )
                    for confirmed_id, confirmed_item in prior_confirmed_snapshot.items():
                        current_match = next(
                            (item for item in candidate_doc["requirements"] if item["id"] == confirmed_id),
                            None,
                        )
                        if current_match != confirmed_item:
                            raise ValueError("AI follow-ups cannot mutate confirmed requirements")
                    document = candidate_doc
            except Exception as exc:
                # Follow-up AI failed or returned invalid output: preserve the client's answer anyway.
                logger.warning(
                    "Clarification follow-up generation failed or timed out; saved answer preserved",
                    extra={
                        "request_id": current_request_id(),
                        "session_id": str(session_id),
                        "question_id": question_id,
                        "stage": "followup_ai_workflow",
                        "exception_type": type(exc).__name__,
                    },
                )

    now = datetime.now(timezone.utc)
    base_revision = int(original_document.get("revision", 0))
    document["revision"] = base_revision + 1
    document["updated_at"] = now
    _refresh_progress(document)
    try:
        result = collection.replace_one(
            {
                **project_session_query(session_id, actor, "owner"),
                "revision": base_revision,
            },
            document,
            upsert=False,
        )
    except Exception as exc:
        raise DatabaseError("Clarification session could not be updated") from exc
    if result.matched_count != 1:
        raise SessionConflictError("Clarification session changed; retrieve it and retry")
    if original_document.get("status") != "complete" and document.get("status") == "complete":
        project_title = str(document.get("original_request") or "Your project")[:120]
        req_link = f"/dashboard/clarification-sessions/{session_id}"
        req_url = build_safe_action_url(req_link)
        notify_project_participants(
            document,
            actor_id=actor.id,
            notification_type="REQUIREMENTS_PHASE_COMPLETED",
            title="Project requirements are ready",
            message=f"Clarifications are complete for \"{project_title}\". Review the confirmed project scope.",
            related_session_id=str(session_id),
            link=req_link,
            email_renderer=lambda _rid: render_requirements_or_prd_ready_email(
                kind="requirements",
                project_title=project_title,
                action_url=req_url,
            ),
            email_idempotency_prefix=f"requirements-ready:{session_id}:rev{document.get('revision', 0)}",
            email_event_type="requirements_ready",
        )
    return session_response_from_document(document)


def _commit_session_assignment_change(
    *,
    sessions,
    audit_logs,
    session_id: UUID | str,
    query: dict[str, Any],
    authorization_revision: int,
    previous_ids: list[str],
    normalized_ids: list[str],
    actor: AuthUser,
    validate_fn,
    audit_event: str = "project_freelancer_assignments_updated",
    extra_audit_fields: dict[str, Any] | None = None,
) -> None:
    now = datetime.now(timezone.utc)
    extra = extra_audit_fields or {}

    # Use a Mongo transaction on replica sets and sharded clusters. Standalone
    # MongoDB uses the write-ahead/compensation protocol below instead.
    try:
        mongo_client = sessions.database.client
        topology_name = mongo_client.topology_description.topology_type_name
    except (AttributeError, RuntimeError):
        mongo_client = None
        topology_name = ""
    if mongo_client is not None and topology_name in {"ReplicaSetWithPrimary", "Sharded"}:
        audit_id = str(uuid4())

        def apply_assignment_transaction(mongo_session):
            validate_fn(session=mongo_session)
            result = sessions.update_one(
                {**query, "authorization_revision": authorization_revision},
                {
                    "$set": {"assigned_freelancer_ids": normalized_ids},
                    "$inc": {"authorization_revision": 1},
                },
                session=mongo_session,
            )
            if result.matched_count != 1:
                raise SessionConflictError("Project assignments changed; retrieve the project and retry")
            audit_logs.insert_one(
                {
                    "_id": audit_id,
                    "event": audit_event,
                    "outcome": "committed",
                    "session_id": str(session_id),
                    "actor_id": actor.id,
                    "actor_role": actor.role,
                    "previous_assigned_freelancer_ids": previous_ids,
                    "new_assigned_freelancer_ids": normalized_ids,
                    "timestamp": now,
                    "committed_at": datetime.now(timezone.utc),
                    **extra,
                },
                session=mongo_session,
            )

        try:
            with mongo_client.start_session() as mongo_session:
                mongo_session.with_transaction(apply_assignment_transaction)
        except (InvalidInputError, SessionConflictError):
            raise
        except Exception as exc:
            raise DatabaseError("Project assignments and audit record could not be saved") from exc
        logger.info(
            "Project freelancer assignments changed event=%s actor_id=%s actor_role=%s project_id=%s previous_ids=%s new_ids=%s timestamp=%s",
            audit_event,
            actor.id,
            actor.role,
            session_id,
            previous_ids,
            normalized_ids,
            now.isoformat(),
        )
        return

    validate_fn()
    # Write an intent record before changing authorization state. This works on
    # standalone MongoDB deployments that do not support multi-document transactions.
    # A pending record is never presented as a committed change; finalize it only
    # after the revision-checked project update succeeds.
    audit_id = str(uuid4())
    audit_document = {
        "_id": audit_id,
        "event": audit_event,
        "outcome": "pending",
        "session_id": str(session_id),
        "actor_id": actor.id,
        "actor_role": actor.role,
        "previous_assigned_freelancer_ids": previous_ids,
        "new_assigned_freelancer_ids": normalized_ids,
        "timestamp": now,
        **extra,
    }
    try:
        audit_logs.insert_one(audit_document)
    except Exception as exc:
        raise DatabaseError("Project assignment audit record could not be saved") from exc

    try:
        result = sessions.update_one(
            {**query, "authorization_revision": authorization_revision},
            {
                "$set": {"assigned_freelancer_ids": normalized_ids},
                "$inc": {"authorization_revision": 1},
            },
        )
    except Exception as exc:
        try:
            marked = audit_logs.update_one(
                {"_id": audit_id, "outcome": "pending"}, {"$set": {"outcome": "aborted"}}
            )
            if marked.matched_count != 1:
                raise RuntimeError("Assignment intent could not be marked aborted")
        except Exception:
            logger.exception("Could not mark failed assignment intent as aborted; audit_id=%s", audit_id)
        raise DatabaseError("Project assignments could not be saved") from exc
    if result.matched_count != 1:
        try:
            marked = audit_logs.update_one(
                {"_id": audit_id, "outcome": "pending"}, {"$set": {"outcome": "aborted"}}
            )
            if marked.matched_count != 1:
                raise RuntimeError("Assignment intent could not be marked aborted")
        except Exception as exc:
            raise DatabaseError("Project assignment conflict could not be recorded") from exc
        raise SessionConflictError("Project assignments changed; retrieve the project and retry")

    try:
        finalized = audit_logs.update_one(
            {"_id": audit_id, "outcome": "pending"},
            {"$set": {"outcome": "committed", "committed_at": datetime.now(timezone.utc)}},
        )
        if finalized.matched_count != 1:
            raise RuntimeError("Assignment audit intent was not finalized")
    except Exception as exc:
        # Compensate using the revision written above. If another update has
        # already changed this project, do not overwrite that newer assignment.
        try:
            rollback = sessions.update_one(
                {
                    **query,
                    "authorization_revision": authorization_revision + 1,
                    "assigned_freelancer_ids": normalized_ids,
                },
                {
                    "$set": {"assigned_freelancer_ids": previous_ids},
                    "$inc": {"authorization_revision": 1},
                },
            )
            if rollback.matched_count == 1:
                rolled_back = audit_logs.update_one(
                    {"_id": audit_id, "outcome": "pending"},
                    {"$set": {"outcome": "rolled_back"}},
                )
                if rolled_back.matched_count != 1:
                    raise RuntimeError("Compensated assignment audit intent could not be marked rolled back")
            else:
                logger.error(
                    "Assignment audit finalization failed and concurrent project state prevented compensation; audit_id=%s",
                    audit_id,
                )
        except Exception:
            logger.exception("Assignment audit finalization and compensation failed; audit_id=%s", audit_id)
        raise DatabaseError("Project assignment audit record could not be finalized") from exc
    logger.info(
        "Project freelancer assignments changed event=%s actor_id=%s actor_role=%s project_id=%s previous_ids=%s new_ids=%s timestamp=%s",
        audit_event,
        actor.id,
        actor.role,
        session_id,
        previous_ids,
        normalized_ids,
        now.isoformat(),
    )


def update_session_freelancer_assignments(
    session_id: UUID,
    freelancer_ids: list[str],
    actor: AuthUser,
) -> None:
    if actor.role not in {"CLIENT", "ADMIN"}:
        raise NotFoundError("Project was not found")
    sessions = clarification_sessions_collection()
    users = users_collection()
    audit_logs = assignment_audit_logs_collection()
    if sessions is None or users is None:
        raise DatabaseError("Project and user data require an active MongoDB connection")
    if audit_logs is None:
        raise DatabaseError("Project assignment audit storage is unavailable")
    query = project_session_query(session_id, actor, "owner")
    project = sessions.find_one(query)
    if project is None:
        raise NotFoundError("Project was not found")
    authorization_revision = int(project.get("authorization_revision", 0))
    previous_ids = list(project.get("assigned_freelancer_ids", []))
    normalized_ids = list(dict.fromkeys(item.strip() for item in freelancer_ids))

    if len(normalized_ids) > 1:
        raise InvalidInputError("A project can be assigned to one freelancer at a time")
    if actor.role == "CLIENT" and normalized_ids and normalized_ids != previous_ids:
        raise InvalidInputError(
            "Send a project request instead of assigning a freelancer directly; access is granted after the freelancer accepts."
        )
    if len(previous_ids) == 1 and normalized_ids and normalized_ids != previous_ids:
        raise SessionConflictError(
            "This project is locked to its assigned freelancer. Revoke and save that assignment before selecting another."
        )
    if len(previous_ids) > 1 and normalized_ids and not set(normalized_ids).issubset(previous_ids):
        raise SessionConflictError(
            "Remove the existing project assignments before selecting a freelancer."
        )

    def validate_active_freelancers(*, session=None) -> None:
        if not normalized_ids:
            return
        options = {"session": session} if session is not None else {}
        eligible = {
            str(user["_id"])
            for user in users.find({
                "_id": {"$in": normalized_ids},
                "role": "FREELANCER",
                "status": "ACTIVE",
            }, {"_id": 1}, **options)
        }
        if eligible != set(normalized_ids):
            raise InvalidInputError("Every assigned user must be an active freelancer")
        newly_added = [item for item in normalized_ids if item not in set(previous_ids)]
        if newly_added:
            profiles = freelancer_profiles_collection()
            if profiles is not None:
                inactive_profiles = {
                    str(doc["user_id"])
                    for doc in profiles.find(
                        {"user_id": {"$in": newly_added}, "availability_status": "INACTIVE"},
                        {"user_id": 1},
                        **options,
                    )
                }
                if inactive_profiles:
                    raise InvalidInputError(
                        "Inactive freelancers cannot receive new project assignments"
                    )

    _commit_session_assignment_change(
        sessions=sessions,
        audit_logs=audit_logs,
        session_id=session_id,
        query=query,
        authorization_revision=authorization_revision,
        previous_ids=previous_ids,
        normalized_ids=normalized_ids,
        actor=actor,
        validate_fn=validate_active_freelancers,
    )
    project_title = str(project.get("original_request") or "Your project")[:120]
    updated_project = {**project, "assigned_freelancer_ids": normalized_ids}
    workspace_link = f"/dashboard/clarification-sessions/{session_id}"
    workspace_url = build_safe_action_url(workspace_link)
    next_auth_rev = authorization_revision + 1
    owner_id = str(project.get("owner_id") or "")
    participant_names: dict[str, str] = {}
    lookup_ids = [uid for uid in (*normalized_ids, owner_id) if uid]
    if lookup_ids:
        for udoc in users.find({"_id": {"$in": lookup_ids}}, {"full_name": 1}):
            participant_names[str(udoc["_id"])] = str(udoc.get("full_name") or "")
    owner_name = participant_names.get(owner_id) or None

    for freelancer_id in normalized_ids:
        if freelancer_id not in previous_ids:
            freelancer_name = participant_names.get(freelancer_id) or None
            create_notification(
                recipient_id=freelancer_id,
                notification_type="PROJECT_ASSIGNED",
                title="You were assigned to a project",
                message=f"You can now access \"{project_title}\" in your assigned projects.",
                related_session_id=str(session_id),
                link=workspace_link,
                session_document=updated_project,
                rendered_email=render_project_assignment_email(
                    project_title=project_title,
                    recipient_role="FREELANCER",
                    counterpart_name=owner_name,
                    workspace_url=workspace_url,
                ),
                email_idempotency_key=f"project-assigned:{session_id}:{freelancer_id}:authrev{next_auth_rev}",
                email_event_type="project_assigned",
            )
            if owner_id and owner_id != freelancer_id:
                client_email = render_project_assignment_email(
                    project_title=project_title,
                    recipient_role="CLIENT",
                    counterpart_name=freelancer_name,
                    workspace_url=workspace_url,
                )
                if actor.id != owner_id:
                    create_notification(
                        recipient_id=owner_id,
                        notification_type="PROJECT_ASSIGNED",
                        title="Freelancer assigned to your project",
                        message=f"{freelancer_name or 'A freelancer'} now has access to \"{project_title}\".",
                        related_session_id=str(session_id),
                        link=workspace_link,
                        session_document=updated_project,
                        rendered_email=client_email,
                        email_idempotency_key=f"project-assigned-client:{session_id}:{owner_id}:{freelancer_id}:authrev{next_auth_rev}",
                        email_event_type="project_assigned_client",
                    )
                else:
                    send_templated_notification_email(
                        recipient_id=owner_id,
                        rendered_email=client_email,
                        event_type="project_assigned_client",
                        idempotency_key=f"project-assigned-client:{session_id}:{owner_id}:{freelancer_id}:authrev{next_auth_rev}",
                        session_document=updated_project,
                    )
    for freelancer_id in previous_ids:
        if freelancer_id not in normalized_ids:
            create_notification(
                recipient_id=str(freelancer_id),
                notification_type="PROJECT_ASSIGNMENT_REVOKED",
                title="Project access was removed",
                message=f"Your assignment to \"{project_title}\" has ended.",
                related_session_id=str(session_id),
                link="/dashboard/assigned",
            )


def get_session_freelancer_assignments(
    session_id: UUID,
    actor: AuthUser,
) -> ProjectAssignmentsResponse:
    if actor.role not in {"CLIENT", "ADMIN"}:
        raise NotFoundError("Project was not found")
    sessions = clarification_sessions_collection()
    users = users_collection()
    if sessions is None or users is None:
        raise DatabaseError("Project and user data require an active MongoDB connection")
    project = sessions.find_one(project_session_query(session_id, actor, "owner"))
    if project is None:
        raise NotFoundError("Project was not found")
    ids = list(project.get("assigned_freelancer_ids", []))
    if not ids:
        return ProjectAssignmentsResponse(assigned_freelancers=[])
    try:
        profiles = {
            str(user["_id"]): user
            for user in users.find(
                {"_id": {"$in": ids}, "role": "FREELANCER"},
                {"_id": 1, "full_name": 1, "status": 1},
            )
        }
        assigned = [
            ProjectAssignedFreelancer(
                id=freelancer_id,
                full_name=str(profiles[freelancer_id].get("full_name") or "Unavailable freelancer")
                if freelancer_id in profiles else "Unavailable freelancer",
                active=profiles.get(freelancer_id, {}).get("status") == "ACTIVE",
            )
            for freelancer_id in ids
        ]
        return ProjectAssignmentsResponse(assigned_freelancers=assigned)
    except Exception as exc:
        raise DatabaseError("Project assignments could not be retrieved") from exc


async def get_requirements_output_contract(
    session_id: UUID,
    actor: AuthUser,
) -> RequirementsOutputContract:
    """Return the versioned Agent 1 -> Agent 2 requirements contract without exposing internal state."""
    collection = clarification_sessions_collection()
    if collection is None:
        raise DatabaseError("Clarification sessions are unavailable because MongoDB is disconnected")
    document = _get_session(collection, session_id, actor)
    session = session_response_from_document(document)
    active_reqs = [item for item in session.requirements if item.active]

    confirmed = [item for item in active_reqs if item.status == "confirmed"]
    unclear = [item for item in active_reqs if item.status == "unclear"]
    missing = [item for item in active_reqs if item.status == "missing"]
    client_approved = [
        item for item in confirmed if item.information_source == "client_answer"
    ]
    explicit_constraints = [
        item
        for item in confirmed
        if item.information_source == "client_answer"
        or (item.information_source == "original_request" and (item.evidence or {}).get("verified", False))
    ]
    unresolved_questions = [
        question
        for question in session.questions
        if question.active and question.answer is None
    ]

    scope_data = RequirementsContractScope()
    if session.generated_brief_id:
        briefs = briefs_collection()
        if briefs is not None:
            brief_doc = decrypt_brief_document(
                briefs.find_one(
                    {"brief_id": session.generated_brief_id, "clarification_session_id": session.session_id}
                )
            )
            if isinstance(brief_doc, dict):
                narrative = brief_doc.get("brief") or {}
                scope_data = RequirementsContractScope(
                    brief_id=str(brief_doc.get("brief_id") or session.generated_brief_id),
                    brief_version=int(brief_doc.get("brief_version", 1)),
                    draft_status=str(brief_doc.get("draft_status") or "draft_awaiting_client_review"),
                    title=narrative.get("title"),
                    overview=narrative.get("overview"),
                    scope=narrative.get("scope"),
                    deliverables=list(brief_doc.get("deliverables") or []),
                    out_of_scope=list(brief_doc.get("out_of_scope") or []),
                    acceptance_criteria=list(narrative.get("acceptance_criteria") or []),
                    non_functional_requirements=list(brief_doc.get("non_functional_requirements") or []),
                    technical_requirements=list(brief_doc.get("technical_requirements") or []),
                    dependencies=list(brief_doc.get("dependencies") or []),
                    assumptions=list(brief_doc.get("assumptions") or []),
                )

    return RequirementsOutputContract(
        session_id=session.session_id,
        original_request=session.original_request,
        session_status=session.status,
        session_revision=session.revision,
        confirmed_requirements=confirmed,
        unclear_requirements=unclear,
        missing_requirements=missing,
        client_approved_decisions=client_approved,
        explicit_constraints=explicit_constraints,
        unresolved_questions=unresolved_questions,
        project_scope_and_deliverables=scope_data,
    )


async def request_ai_decision_recommendation(
    session_id: SessionIdentifier,
    question_id: str,
    actor: AuthUser,
) -> DiscoveryRecommendationResponse:
    """Generate an AI recommendation for a discovery question without auto-confirming it."""
    sessions = clarification_sessions_collection()
    if sessions is None:
        raise DatabaseError("Clarification session storage is unavailable")
    document = _get_session(sessions, session_id, actor, access="owner")
    question = next(
        (item for item in document.get("questions", []) if item["id"] == question_id and item.get("active", True)),
        None,
    )
    if question is None:
        raise NotFoundError("Clarification question was not found")

    confirmed = [
        item.get("client_answer") or item.get("requirement")
        for item in document.get("requirements", [])
        if item.get("active", True) and item.get("status") == "confirmed"
    ]
    previous_answers = [
        {
            "question": item.get("question"),
            "answer": item.get("answer"),
        }
        for item in document.get("questions", [])
        if item.get("active", True) and item.get("id") != question_id and item.get("answer")
    ]
    parent_question = None
    if question.get("parent_question_id"):
        parent_q = next(
            (item for item in document.get("questions", []) if item.get("id") == question.get("parent_question_id")),
            None,
        )
        if parent_q:
            parent_question = {
                "question": parent_q.get("question"),
                "answer": parent_q.get("answer"),
            }
    context = {
        "original_request": document.get("original_request", ""),
        "confirmed_requirements": confirmed,
        "previous_answers": previous_answers,
        "parent_question": parent_question,
        "question": question.get("question"),
        "why_needed": question.get("why_needed"),
        "category": question.get("category", "Core Functionality"),
        "suggested_options": question.get("suggested_options", []),
    }
    try:
        raw = await asyncio.wait_for(
            recommend_clarification_decision(context),
            timeout=22.0,
        )
    except IntegrationUnavailable as exc:
        logger.warning("AI decision assistant provider unavailable for session %s: %s", session_id, exc)
        raise AIProviderError(
            "AI assistance is temporarily unavailable. You can still answer the question manually or try again."
        ) from exc
    except Exception as exc:
        logger.warning(
            "AI decision recommendation failed for session %s question %s: %s",
            session_id,
            question_id,
            type(exc).__name__,
        )
        raise AIProcessingError(
            "AI assistance is temporarily unavailable. You can still answer the question manually or try again."
        ) from exc

    suggested_ans = str(raw.get("suggested_answer") or "").strip()
    rec_text = str(raw.get("recommendation") or "").strip()
    if not suggested_ans or not rec_text:
        raise AIProcessingError(
            "AI assistance is temporarily unavailable. You can still answer the question manually or try again."
        )

    rec_payload = {
        "recommended_decision": str(raw.get("recommended_decision") or suggested_ans),
        "explanation": str(raw.get("explanation") or rec_text),
        "alternative_options": list(raw.get("alternative_options") or []),
        "recommendation": rec_text,
        "advantages": list(raw.get("advantages") or []),
        "limitations": list(raw.get("limitations") or []),
        "project_impact": str(raw.get("project_impact") or ""),
        "suggested_answer": suggested_ans,
        "status": "pending_review",
    }
    question["ai_recommendation"] = rec_payload
    question["recommendation_status"] = "pending_review"
    document["updated_at"] = datetime.now(timezone.utc)
    sessions.replace_one({"_id": document["_id"]}, document)

    return DiscoveryRecommendationResponse(
        question_id=question_id,
        **rec_payload,
    )


_COVERAGE_DIMENSIONS = [
    ("Project Objective", ("goal", "objective", "purpose", "solve", "build", "website", "app", "platform")),
    ("User Roles & Access", ("user", "role", "patient", "doctor", "admin", "client", "staff", "login", "account", "guest")),
    ("Core Functionalities", ("feature", "view", "search", "manage", "book", "cart", "checkout", "dashboard", "portal")),
    ("Major User Workflows", ("workflow", "request", "approve", "cancel", "reschedule", "status", "submit", "flow")),
    ("Business Rules", ("rule", "limit", "duration", "slot", "approval", "policy", "restriction", "fee", "price")),
    ("Required Data", ("data", "store", "record", "profile", "history", "detail", "information")),
    ("Deliverables", ("deliverable", "responsive", "mobile", "admin", "panel", "report", "portal")),
    ("Integrations", ("payment", "gateway", "email", "sms", "otp", "notification", "api", "calendar", "map")),
    ("Design & UX", ("design", "ui", "ux", "responsive", "mobile", "layout", "theme", "accessibility")),
    ("Security & Privacy", ("privacy", "security", "medical", "sensitive", "permission", "access", "auth")),
    ("Dependencies", ("dependency", "third-party", "external", "hosting", "integration")),
    ("Acceptance Criteria", ("criteria", "test", "accept", "verify", "complete", "launch")),
]


def get_discovery_summary(
    session_id: SessionIdentifier,
    actor: AuthUser,
) -> DiscoverySummaryResponse:
    """Evaluate requirement coverage and organize discovery findings before brief generation."""
    sessions = clarification_sessions_collection()
    if sessions is None:
        raise DatabaseError("Clarification session storage is unavailable")
    document = _get_session(sessions, session_id, actor, access="read")
    session = session_response_from_document(document)

    confirmed: list[SessionRequirement] = []
    ai_accepted: list[SessionRequirement] = []
    accepted_req_ids = {
        q.requirement_id
        for q in session.questions
        if q.active and q.recommendation_status == "accepted"
    }
    for req in session.requirements:
        if not req.active:
            continue
        if req.status == "confirmed":
            if req.id in accepted_req_ids:
                ai_accepted.append(req)
            else:
                confirmed.append(req)

    deferred: list[SessionQuestion] = []
    missing_q: list[SessionQuestion] = []
    for q in session.questions:
        if not q.active:
            continue
        if q.skipped or q.deferred:
            deferred.append(q)
        elif q.answer is None:
            missing_q.append(q)

    risks: list[str] = []
    for req in session.requirements:
        if req.active and req.status == "unclear":
            risks.append(f"Unclear requirement ({req.id}): {req.requirement}")
    for q in missing_q:
        if q.priority == "required":
            risks.append(f"Unanswered required decision ({q.category}): {q.question}")

    corpus = " ".join(
        [session.original_request.lower()]
        + [r.requirement.lower() for r in confirmed + ai_accepted]
        + [(r.client_answer or "").lower() for r in confirmed + ai_accepted]
    )

    checklist: list[CoverageDimensionItem] = []
    for dim, keywords in _COVERAGE_DIMENSIONS:
        matches = [kw for kw in keywords if kw in corpus]
        has_open_q = any(
            q.category.lower().startswith(dim.split()[0].lower()) and q.answer is None and not q.skipped
            for q in session.questions
            if q.active
        )
        if has_open_q:
            status_val = "partially_specified"
            note = "Open discovery question(s) remain in this dimension."
        elif len(matches) >= 2:
            status_val = "sufficiently_specified"
            note = f"Supported by confirmed project details ({', '.join(matches[:3])})."
        elif len(matches) == 1:
            status_val = "partially_specified"
            note = f"Partially mentioned ({matches[0]})."
        elif dim in {"Integrations", "Design & UX", "Dependencies"}:
            status_val = "not_applicable"
            note = "No specific requirements indicated for this dimension."
        else:
            status_val = "missing"
            note = "No explicit details recorded yet."
        checklist.append(CoverageDimensionItem(dimension=dim, status=status_val, evidence_note=note))

    can_complete = session.progress.required_remaining == 0
    return DiscoverySummaryResponse(
        session_id=session.session_id,
        confirmed_requirements=confirmed,
        ai_suggestions_accepted=ai_accepted,
        important_decisions_deferred=deferred,
        missing_information=missing_q,
        potential_scope_risks=risks,
        coverage_checklist=checklist,
        can_complete_discovery=can_complete,
    )
