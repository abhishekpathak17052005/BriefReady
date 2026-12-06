from copy import deepcopy
from datetime import datetime, timezone
from typing import Any
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict

from ai_engine.app.nodes.analysis import validate_classification_identity
from ai_engine.app.schemas import (
    ClassifiedRequirement,
    ClarificationDecisionDraft,
)
from app.database.mongodb import clarification_sessions_collection
from app.integrations.ai_integration import (
    IntegrationUnavailable,
    analyze_clarification_session,
    generate_clarification_followups,
)
from app.integrations.evidence_integration import validate_requirements
from app.schemas.brief_schema import Requirement
from app.schemas.clarification_session_schema import (
    AnswerRevision,
    ClarificationSessionResponse,
    SessionProgress,
    SessionQuestion,
    SessionRequirement,
    SubmitClarificationAnswerRequest,
)
from app.utils.exceptions import AIProcessingError, DatabaseError, InvalidInputError, NotFoundError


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
    active = [item for item in questions if item.get("active", True)]
    answered = sum(item.get("answer") is not None and not item.get("skipped", False) for item in active)
    skipped = sum(bool(item.get("skipped")) for item in active)
    total = len(active)
    remaining = total - answered - skipped
    return SessionProgress(
        total_questions=total,
        answered_questions=answered,
        skipped_questions=skipped,
        remaining_questions=remaining,
        completion_status="complete" if remaining == 0 else "in_progress",
    )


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


def _response(document: dict[str, Any]) -> ClarificationSessionResponse:
    response_data = {key: value for key, value in document.items() if key != "_id"}
    response_data["current_question"] = _current_question(response_data.get("questions", []))
    response_data["progress"] = _progress(response_data.get("questions", []))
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
) -> None:
    requirements = document["requirements"]
    questions = document["questions"]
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

    for index, proposal in enumerate(proposals):
        normalized_decision = _normalize(proposal.decision)
        normalized_question = _normalize(proposal.question)
        if normalized_decision in seen_decisions:
            raise ValueError(f"Duplicate clarification decision at proposal index {index}")
        if normalized_question in seen_questions:
            raise ValueError(f"Duplicate clarification question at proposal index {index}")
        if proposal.related_requirement_id and proposal.related_requirement_id not in known_ids:
            raise ValueError(f"Clarification decision references an unknown requirement at index {index}")

        decision_id = _next_identifier(requirements, "DEC")
        question_id = _next_identifier(questions, "Q")
        if proposal.related_requirement_id and proposal.related_requirement_id.startswith("DEC-"):
            parent_decision_id = proposal.related_requirement_id
            based_on_requirement_id = None
        else:
            parent_decision_id = None
            based_on_requirement_id = proposal.related_requirement_id

        requirements.append(
            SessionRequirement(
                id=decision_id,
                requirement=proposal.decision,
                status="missing",
                reason=proposal.reason,
                source_quote=None,
                evidence=None,
                information_source="none",
                based_on_requirement_id=based_on_requirement_id,
                parent_decision_id=parent_decision_id,
            ).model_dump()
        )
        options = list(proposal.suggested_options)
        if not any(_normalize(option) == "other" for option in options):
            options.append("Other")
        questions.append(
            SessionQuestion(
                id=question_id,
                requirement_id=decision_id,
                question=proposal.question,
                why_needed=proposal.why_needed,
                suggested_options=options,
                required=proposal.required,
                parent_question_id=parent_question_id,
            ).model_dump()
        )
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


async def create_clarification_session(project_description: str) -> ClarificationSessionResponse:
    collection = clarification_sessions_collection()
    if collection is None:
        raise DatabaseError("Clarification sessions are unavailable because MongoDB is disconnected")

    try:
        raw_analysis = await analyze_clarification_session(project_description)
        analysis = _InitialClarificationAnalysis.model_validate(raw_analysis)
        if analysis.project_description != project_description.strip():
            raise ValueError("Clarification analysis changed the original project description")
        extracted = [item.model_dump() for item in analysis.extracted_requirements]
        validate_classification_identity(extracted, analysis.requirements)
        evidence_checked = await validate_requirements(
            analysis.project_description,
            [item.model_dump() for item in analysis.requirements],
        )
        original_requirements = [
            SessionRequirement(
                id=item.id,
                requirement=item.requirement,
                status=item.status,
                reason=item.reason,
                source_quote=item.source_quote,
                evidence=item.evidence,
                information_source="original_request",
            ).model_dump()
            for item in (Requirement.model_validate(value) for value in evidence_checked)
        ]
    except IntegrationUnavailable:
        raise
    except Exception as exc:
        raise AIProcessingError("Clarification analysis returned invalid output") from exc

    now = datetime.now(timezone.utc)
    session_id = str(uuid4())
    document: dict[str, Any] = {
        "_id": session_id,
        "session_id": session_id,
        "original_request": analysis.project_description,
        "requirements": original_requirements,
        "questions": [],
        "created_at": now,
        "updated_at": now,
        "revision": 0,
    }
    try:
        _append_decisions(document, analysis.decisions)
        _refresh_progress(document)
        collection.insert_one(document)
    except (ValueError, TypeError) as exc:
        raise AIProcessingError("Clarification analysis returned invalid decisions") from exc
    except Exception as exc:
        raise DatabaseError("Clarification session could not be saved") from exc
    return _response(document)


def _get_session(collection, session_id: UUID) -> dict[str, Any]:
    try:
        document = collection.find_one({"_id": str(session_id)})
    except Exception as exc:
        raise DatabaseError("Clarification session could not be retrieved") from exc
    if document is None:
        raise NotFoundError("Clarification session was not found")
    return document


async def get_clarification_session(session_id: UUID) -> ClarificationSessionResponse:
    collection = clarification_sessions_collection()
    if collection is None:
        raise DatabaseError("Clarification sessions are unavailable because MongoDB is disconnected")
    document = _get_session(collection, session_id)
    return _response(document)


async def submit_clarification_answer(
    session_id: UUID,
    question_id: str,
    submission: SubmitClarificationAnswerRequest,
) -> ClarificationSessionResponse:
    collection = clarification_sessions_collection()
    if collection is None:
        raise DatabaseError("Clarification sessions are unavailable because MongoDB is disconnected")
    original_document = _get_session(collection, session_id)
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
    skipped = submission.skipped
    if question.get("answer") == answer and question.get("skipped", False) == skipped:
        return _response(document)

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
    question["skipped"] = skipped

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
                }
                for item in active_questions
            ],
            "answered_question": {
                "id": question["id"],
                "requirement_id": question["requirement_id"],
                "question": question["question"],
                "required": question["required"],
            },
            "answer": answer,
        }
        try:
            raw_proposals = await generate_clarification_followups(context)
            proposals = [ClarificationDecisionDraft.model_validate(item) for item in raw_proposals]
            if len(proposals) > 12:
                raise ValueError("At most 12 follow-up decisions may be generated at once")
            _append_decisions(
                document,
                proposals,
                parent_question_id=question_id,
            )
        except IntegrationUnavailable:
            raise
        except Exception as exc:
            raise AIProcessingError("Clarification follow-up returned invalid output") from exc

    now = datetime.now(timezone.utc)
    document["revision"] = int(original_document.get("revision", 0)) + 1
    document["updated_at"] = now
    _refresh_progress(document)
    try:
        result = collection.replace_one(
            {"_id": str(session_id), "revision": original_document.get("revision", 0)},
            document,
            upsert=False,
        )
    except Exception as exc:
        raise DatabaseError("Clarification session could not be updated") from exc
    if result.matched_count != 1:
        raise SessionConflictError("Clarification session changed; retrieve it and retry")
    return _response(document)
