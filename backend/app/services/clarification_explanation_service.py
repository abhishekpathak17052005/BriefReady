import json
from collections import OrderedDict
from uuid import UUID

from app.database.mongodb import clarification_sessions_collection
from app.integrations.ai_integration import (
    IntegrationUnavailable,
    explain_clarification_term as request_ai_explanation,
)
from app.schemas.clarification_session_schema import (
    ExplainClarificationRequest,
    PlainLanguageExplanation,
)
from app.schemas.auth_schema import AuthUser
from app.security.resource_access import SessionIdentifier, find_project_session_document
from app.services.clarification_session_service import session_response_from_document
from app.utils.exceptions import AIProcessingError, DatabaseError, InvalidInputError, NotFoundError

_EXPLANATION_CACHE: OrderedDict[str, dict[str, str]] = OrderedDict()
_EXPLANATION_CACHE_LIMIT = 256


def clear_explanation_cache() -> None:
    """Clear cached explanations; primarily useful when session data changes in tests."""
    _EXPLANATION_CACHE.clear()


async def explain_session_term(
    session_id: UUID,
    request: ExplainClarificationRequest,
    actor: AuthUser,
) -> PlainLanguageExplanation:
    collection = clarification_sessions_collection()
    if collection is None:
        raise DatabaseError("Clarification sessions are unavailable because MongoDB is disconnected")
    try:
        raw_session = find_project_session_document(collection, session_id, actor)
    except Exception as exc:
        raise DatabaseError("Clarification session could not be retrieved") from exc
    if raw_session is None:
        raise NotFoundError("Clarification session was not found")

    try:
        session = session_response_from_document(raw_session)
    except Exception as exc:
        raise InvalidInputError("Clarification session data is invalid") from exc

    question = None
    if request.question_id is not None:
        question = next(
            (
                item for item in session.questions
                if item.id == request.question_id and item.active
            ),
            None,
        )
        if question is None:
            raise NotFoundError("Clarification question was not found in this session")

    requirement_id = request.requirement_id or (question.requirement_id if question else None)
    requirement = next(
        (
            item for item in session.requirements
            if item.id == requirement_id and item.active
        ),
        None,
    ) if requirement_id else None
    if request.requirement_id is not None and requirement is None:
        raise NotFoundError("Requirement was not found in this session")
    if question is not None and requirement is not None and question.requirement_id != requirement.id:
        raise InvalidInputError("Question and requirement context do not match")

    context = {
        "term": request.term,
        "requirement": requirement.requirement if requirement else None,
        "requirement_status": requirement.status if requirement else None,
        "client_answer": requirement.client_answer if requirement else None,
        "question": question.question if question else None,
        "why_needed": question.why_needed if question else None,
    }
    cache_context = {
        **context,
        "term": " ".join(request.term.split()).casefold(),
    }
    cache_key = json.dumps(
        cache_context,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )
    cached = _EXPLANATION_CACHE.get(cache_key)
    if cached is not None:
        _EXPLANATION_CACHE.move_to_end(cache_key)
        return PlainLanguageExplanation.model_validate(cached)

    try:
        raw_explanation = await request_ai_explanation(context)
        explanation = PlainLanguageExplanation.model_validate(raw_explanation)
    except IntegrationUnavailable:
        raise
    except Exception as exc:
        raise AIProcessingError("AI explanation returned invalid output") from exc

    _EXPLANATION_CACHE[cache_key] = explanation.model_dump()
    _EXPLANATION_CACHE.move_to_end(cache_key)
    while len(_EXPLANATION_CACHE) > _EXPLANATION_CACHE_LIMIT:
        _EXPLANATION_CACHE.popitem(last=False)
    return explanation
