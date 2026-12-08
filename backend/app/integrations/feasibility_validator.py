from copy import deepcopy
import re
from typing import Any

from pydantic import ValidationError

from ai_engine.app.schemas import FeasibilityDraft
from app.integrations.evidence_integration import _find_source_quote, _normalize_with_spans
from app.schemas.feasibility_schema import (
    AdvisoryRecommendation,
    BudgetFeasibility,
    ConflictDetection,
    ConstraintExtraction,
    DependencyAnalysis,
    DependencyItem,
    FeasibilityAssessment,
    FeasibilityEvidenceRef,
    FeasibilityVerdict,
    KnowledgeSourceRef,
    RequirementConflict,
    TechnicalFeasibility,
    TimelineFeasibility,
)

# Measurable budget patterns require a numeric amount with currency or explicit budget framing.
_CURRENCY_BEFORE = re.compile(
    r"(?:[$₹€£]\s*\d[\d,]*(?:\.\d+)?(?:\s*[kKmMlL])?(?:\s*[-–to]+\s*(?:[$₹€£]\s*)?\d[\d,]*(?:\.\d+)?(?:\s*[kKmMlL])?)?"
    r"|\b(?:USD|EUR|GBP|INR|CAD|AUD|Rs\.?)\s*\d[\d,]*(?:\.\d+)?(?:\s*[kKmMlL])?)",
    re.IGNORECASE,
)
_CURRENCY_AFTER = re.compile(
    r"\b\d[\d,]*(?:\.\d+)?(?:\s*[kKmMlL])?(?:\s*[-–to]+\s*\d[\d,]*(?:\.\d+)?(?:\s*[kKmMlL])?)?\s*"
    r"(?:USD|EUR|GBP|INR|CAD|AUD|dollars?|rupees?|euros?|pounds?|inr|rs\.?)\b",
    re.IGNORECASE,
)
_BUDGET_LABELED_AMOUNT = re.compile(
    r"\b(?:budget|spend|spending\s+limit|price\s+range|cap)\s*(?:is|of|:|=|around|about|roughly|under|below|up\s+to|max(?:imum)?(?:\s+of)?)\s*"
    r"(?:[$₹€£]\s*)?\d[\d,]*(?:\.\d+)?(?:\s*[kKmMlL])?\b",
    re.IGNORECASE,
)
_STANDALONE_AMOUNT = re.compile(r"^\s*(?:[$₹€£]\s*)?\d[\d,]*(?:\.\d+)?(?:\s*[kKmMlL])?\s*$")
_VAGUE_BUDGET_PREFERENCE = re.compile(
    r"\b(?:affordable|cheap|cheaper|inexpensive|low[- ]cost|budget[- ]friendly|keep\s+(?:it\s+)?affordable|"
    r"keep\s+costs?\s+low|reasonable\s+(?:price|cost|budget)|small\s+budget|tight\s+budget|"
    r"minimal\s+cost|as\s+low\s+as\s+possible)\b",
    re.IGNORECASE,
)

_BUDGET_NEGATION = re.compile(
    r"(?:\b(?:don't|do\s+not|doesn't|does\s+not|didn't|did\s+not|won't|will\s+not|wouldn't|would\s+not|"
    r"cannot|can't|cant|couldn't|could\s+not|refuse\s+to|never|avoid)\b"
    r"(?:\s+\w+){0,5}?\s+(?:want\s+to\s+|plan\s+to\s+|expect\s+to\s+)?"
    r"(?:spend(?:ing)?|pay(?:ing)?|afford|budget(?:ing)?|invest(?:ing)?|cost(?:ing)?)\b"
    r"|\b(?:not|no)\s+(?:willing\s+to|able\s+to|going\s+to|ready\s+to)\s+(?:spend|pay|afford)\b"
    r"|\b(?:not|never|without|excluding)\s*$)",
    re.IGNORECASE,
)
_PRODUCT_PRICE_UNIT_SUFFIX = re.compile(
    r"^\s*(?:/\s*(?:mo(?:nth)?|yr|year|wk|week|day|hr|hour|user|seat|visit|booking|session|consultation|order|ticket|item)"
    r"|per\s+(?:consultation|appointment|visit|session|booking|order|transaction|user|seat|ticket|item|month|year|week|day|hour)"
    r"|a\s+(?:month|year|week|visit|session|consultation|booking))\b",
    re.IGNORECASE,
)
_PRODUCT_PRICE_CONTEXT = re.compile(
    r"(?:\b(?:patients?|customers?|users?|clients?|visitors?|members?|subscribers?|buyers?|students?)\s+"
    r"(?:will\s+|can\s+|should\s+|must\s+)?(?:pay|be\s+charged|billed)\b"
    r"|\b(?:subscription|membership|consultation|booking|appointment|ticket|listing|service|monthly)\s+"
    r"(?:fee|plan|price|pricing|charge|tier)\b"
    r"|\b(?:charge|bill|pricing\s+at)\b)",
    re.IGNORECASE,
)
_PROJECT_BUDGET_CONTEXT = re.compile(
    r"\b(?:project\s+budget|our\s+(?:project\s+)?budget|my\s+budget|total\s+budget|budget\s+is|"
    r"for\s+(?:this|the)\s+(?:project|website|site|app|build|platform)|on\s+development|to\s+build)\b",
    re.IGNORECASE,
)

# Measurable deadline patterns require concrete numeric durations, dates, or quarters.
_MONTH_NAMES = (
    r"jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|"
    r"jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?"
)
_DATE_TOKEN = (
    rf"(?:\d{{1,2}}(?:st|nd|rd|th)?\s+(?:{_MONTH_NAMES})(?:,?\s+\d{{4}})?|"
    rf"(?:{_MONTH_NAMES})\s+\d{{1,2}}(?:st|nd|rd|th)?(?:,?\s+\d{{4}})?|"
    rf"Q[1-4](?:\s+\d{{4}})?|\d{{4}}-\d{{2}}-\d{{2}})"
)
_DURATION_TOKEN = r"\d+\s+(?:days?|weeks?|months?|years?)"
_CONTEXTUAL_DEADLINE = re.compile(
    rf"(?:\b(?:launch\w*|deliver\w*|complete\w*|finish\w*|ready|go\s+live|ship\w*|due)\s+"
    rf"(?:(?:is|are)\s+required\s+)?(?:within|in|by|before)\s+(?:the\s+next\s+)?(?:{_DURATION_TOKEN}|{_DATE_TOKEN})"
    rf"|\b(?:within|in|by|under|before|target(?:ed)?\s+(?:for|by)|deadline(?:\s+of|\s+is)?)\s+"
    rf"(?:the\s+next\s+)?(?:{_DURATION_TOKEN}|{_DATE_TOKEN}))",
    re.IGNORECASE,
)
_ANSWER_DEADLINE = re.compile(rf"\b(?:{_DURATION_TOKEN}|{_DATE_TOKEN})\b", re.IGNORECASE)
_VAGUE_DEADLINE_PREFERENCE = re.compile(
    r"\b(?:quickly|asap|as\s+soon\s+as\s+possible|soon|fast\s+turnaround|complete(?:d)?\s+quickly|"
    r"urgent|urgently|right\s+away|early\s+launch|quickly\s+as\s+possible)\b",
    re.IGNORECASE,
)
_DEADLINE_NEGATION = re.compile(
    r"\b(?:don't|do\s+not|cannot|can't|cant|couldn't|could\s+not|won't|will\s+not|wouldn't|would\s+not|"
    r"unable\s+to|impossible\s+to|not\s+possible\s+to|never|not)\b"
    r"(?:\s+\w+){0,5}?\s*(?:launch|deliver|complete|finish|go\s+live|ready|ship|meet|be\s+done)?",
    re.IGNORECASE,
)
_FEATURE_TIMING_CONTEXT = re.compile(
    r"\b(?:reminders?|notifications?|alerts?|emails?|sms|messages?|confirmations?|"
    r"appointments?|bookings?|orders?|payments?|refunds?|invoices?|otp|sessions?|tokens?|caches?|backups?|reports?)\b",
    re.IGNORECASE,
)
_PROJECT_DELIVERY_CONTEXT = re.compile(
    r"\b(?:project|website|web\s*app|site|app|portal|platform|mvp|system|software|product|"
    r"development|delivery\s+is\s+required|go\s+live|launch)\b",
    re.IGNORECASE,
)
_SUB_DAY_UNIT = re.compile(r"\b(?:seconds?|minutes?|hours?)\b", re.IGNORECASE)

_NON_COMMITTAL = re.compile(
    r"\b(?:i\s+don'?t\s+know|not\s+sure|undecided|no\s+idea|haven'?t\s+decided|tbd|unknown|skip(?:ped)?)\b",
    re.IGNORECASE,
)

_BUDGET_QUESTION_CUE = re.compile(r"\b(?:budget|cost|spend|spending|pricing|price\s+range)\b", re.IGNORECASE)
_TIMELINE_QUESTION_CUE = re.compile(r"\b(?:timeline|deadline|launch|timeframe|target\s+date|schedule|when)\b", re.IGNORECASE)


def _dedupe_text_items(values: list[str]) -> list[str]:
    """Remove repeated findings after whitespace/case/punctuation normalization."""
    result: list[str] = []
    seen: set[str] = set()
    for value in values:
        cleaned = " ".join(value.split()).strip()
        key = re.sub(r"[^a-z0-9]+", " ", cleaned.casefold()).strip()
        if cleaned and key and key not in seen:
            seen.add(key)
            result.append(cleaned)
    return result


def _split_clauses(text: str) -> list[str]:
    return [match.group(0).strip() for match in re.finditer(r"[^.!?\n;]+", text) if match.group(0).strip()]


def _match_budget_amount(
    text: str,
    *,
    from_budget_context: bool = False,
) -> str | None:
    if not text:
        return None

    for clause in _split_clauses(text):
        has_currency_or_budget = any(
            p.search(clause) for p in (_CURRENCY_BEFORE, _CURRENCY_AFTER, _BUDGET_LABELED_AMOUNT)
        )
        if _NON_COMMITTAL.search(clause) and not has_currency_or_budget:
            continue

        matched: re.Match[str] | None = None
        for pattern in (_CURRENCY_BEFORE, _CURRENCY_AFTER, _BUDGET_LABELED_AMOUNT):
            matched = pattern.search(clause)
            if matched:
                break

        if matched is None and from_budget_context and not _NON_COMMITTAL.search(clause):
            matched = _STANDALONE_AMOUNT.match(clause)

        if matched is None:
            continue

        prefix = clause[: matched.start()]
        suffix = clause[matched.end() :]

        if _BUDGET_NEGATION.search(prefix):
            continue

        if _PRODUCT_PRICE_UNIT_SUFFIX.search(suffix):
            continue

        if not from_budget_context and _PRODUCT_PRICE_CONTEXT.search(clause) and not _PROJECT_BUDGET_CONTEXT.search(clause):
            continue

        return matched.group(0).strip()

    return None


def _match_deadline_value(text: str, *, from_deadline_context: bool = False) -> str | None:
    if not text:
        return None

    for clause in _split_clauses(text):
        if _SUB_DAY_UNIT.search(clause) and not _PROJECT_DELIVERY_CONTEXT.search(clause):
            continue
        if _NON_COMMITTAL.search(clause) and not _CONTEXTUAL_DEADLINE.search(clause):
            continue

        matched = _CONTEXTUAL_DEADLINE.search(clause)
        if matched is None and from_deadline_context and not _NON_COMMITTAL.search(clause):
            matched = _ANSWER_DEADLINE.search(clause)

        if matched is None:
            continue

        prefix_and_verb = clause[: matched.end()]
        prefix_before_target = clause[: matched.start()]
        if _DEADLINE_NEGATION.search(prefix_before_target):
            continue
        # Also block negation directly governing the matched verb (e.g., "cannot launch in 3 weeks").
        if _DEADLINE_NEGATION.search(prefix_and_verb) and re.search(
            r"\b(?:cannot|can't|won't|will\s+not|unable\s+to|impossible\s+to|not)\b",
            prefix_and_verb,
            re.IGNORECASE,
        ):
            continue

        if not from_deadline_context:
            if _SUB_DAY_UNIT.search(clause):
                continue
            if _FEATURE_TIMING_CONTEXT.search(clause) and not _PROJECT_DELIVERY_CONTEXT.search(clause):
                continue

        return matched.group(0).strip()

    return None


def _passes_answer_boundaries(source: str, start: int, end: int) -> bool:
    if start >= end:
        return False
    if start > 0 and source[start - 1].isalnum() and source[start].isalnum():
        return False
    if end < len(source) and source[end - 1].isalnum() and source[end].isalnum():
        return False
    # Prevent matching partial digits inside formatted numbers like "20" or "0" inside "₹20,000".
    if start > 0 and source[start - 1] in ",." and source[start].isdigit():
        return False
    if end < len(source) and source[end] in ",." and source[end - 1].isdigit():
        return False
    if start > 0 and source[start - 1] in "$₹€£" and source[start].isdigit():
        return False
    return True


def _match_in_answer(stored_answer: str, excerpt: str | None) -> str | None:
    if not isinstance(stored_answer, str) or not stored_answer.strip():
        return None
    if not isinstance(excerpt, str) or not excerpt.strip():
        return None

    candidate = excerpt.strip()
    norm_full_answer = _normalize_with_spans(stored_answer.strip())
    norm_candidate = _normalize_with_spans(candidate).text

    # Complete matches (such as "Yes", "3w", or "₹20,000") are always valid.
    if norm_candidate and norm_candidate == norm_full_answer.text:
        return stored_answer.strip()

    # Partial excerpts must not match trivial 1-character tokens like "0".
    collapsed = " ".join(candidate.split())
    if len(collapsed) < 2 or sum(1 for ch in collapsed if ch.isalnum()) < 2:
        return None

    search_from = 0
    while True:
        exact_start = stored_answer.find(candidate, search_from)
        if exact_start < 0:
            break
        exact_end = exact_start + len(candidate)
        if _passes_answer_boundaries(stored_answer, exact_start, exact_end):
            return stored_answer[exact_start:exact_end]
        search_from = exact_start + 1

    if not norm_candidate:
        return None

    search_from = 0
    norm_len = len(norm_candidate)
    while True:
        idx = norm_full_answer.text.find(norm_candidate, search_from)
        if idx < 0:
            break
        end_idx = idx + norm_len
        aligned_start = idx == 0 or norm_full_answer.orig_starts[idx] != norm_full_answer.orig_starts[idx - 1]
        aligned_end = (
            end_idx == len(norm_full_answer.text)
            or norm_full_answer.orig_ends[end_idx - 1] != norm_full_answer.orig_ends[end_idx]
        )
        if aligned_start and aligned_end:
            orig_start = norm_full_answer.orig_starts[idx]
            orig_end = norm_full_answer.orig_ends[end_idx - 1]
            full_trimmed = stored_answer.strip()
            if _passes_answer_boundaries(full_trimmed, orig_start, orig_end):
                return full_trimmed[orig_start:orig_end]
        search_from = idx + 1

    return None


def extract_measurable_constraints(
    original_request: str,
    requirements: list[dict[str, Any]],
    questions: list[dict[str, Any]] | None = None,
    *,
    stated_budget: str | None = None,
    stated_deadline: str | None = None,
) -> ConstraintExtraction:
    """Detect only measurable budget/deadline constraints with verified provenance."""
    source_text = original_request if isinstance(original_request, str) else ""
    question_list = questions or []

    budget_provided = False
    resolved_budget: str | None = None
    budget_pref: str | None = None
    budget_evidence: FeasibilityEvidenceRef | None = None

    deadline_provided = False
    resolved_deadline: str | None = None
    deadline_pref: str | None = None
    deadline_evidence: FeasibilityEvidenceRef | None = None

    # 1. Explicit constraint overrides from API request (only if measurable)
    if isinstance(stated_budget, str) and stated_budget.strip():
        explicit_b = _match_budget_amount(stated_budget.strip(), from_budget_context=True)
        if explicit_b:
            budget_provided = True
            resolved_budget = explicit_b
            budget_evidence = FeasibilityEvidenceRef(
                information_source="client_answer",
                answer_excerpt=stated_budget.strip(),
                verified=True,
            )
        else:
            pref = _VAGUE_BUDGET_PREFERENCE.search(stated_budget)
            if pref:
                budget_pref = pref.group(0).strip()

    if isinstance(stated_deadline, str) and stated_deadline.strip():
        explicit_d = _match_deadline_value(stated_deadline.strip(), from_deadline_context=True)
        if explicit_d:
            deadline_provided = True
            resolved_deadline = explicit_d
            deadline_evidence = FeasibilityEvidenceRef(
                information_source="client_answer",
                answer_excerpt=stated_deadline.strip(),
                verified=True,
            )
        else:
            pref = _VAGUE_DEADLINE_PREFERENCE.search(stated_deadline)
            if pref:
                deadline_pref = pref.group(0).strip()

    # 2. Verified client answers on confirmed requirements and active answered questions
    question_by_req_id = {
        q.get("requirement_id"): q
        for q in question_list
        if isinstance(q, dict) and q.get("active", True) and q.get("requirement_id")
    }

    for req in requirements:
        if not isinstance(req, dict) or not req.get("active", True):
            continue
        if req.get("status") != "confirmed" or req.get("information_source") != "client_answer":
            continue
        answer = req.get("client_answer")
        if not isinstance(answer, str) or not answer.strip():
            continue
        req_id = req.get("id")
        linked_q = question_by_req_id.get(req_id)
        q_text = linked_q.get("question", "") if isinstance(linked_q, dict) else ""
        q_id = linked_q.get("id") if isinstance(linked_q, dict) else None
        req_label = req.get("requirement", "")

        if not budget_provided:
            is_budget_ctx = bool(_BUDGET_QUESTION_CUE.search(f"{req_label} {q_text}"))
            found_b = _match_budget_amount(answer, from_budget_context=is_budget_ctx)
            if found_b:
                budget_provided = True
                resolved_budget = found_b
                budget_evidence = FeasibilityEvidenceRef(
                    requirement_id=req_id,
                    question_id=q_id,
                    information_source="client_answer",
                    answer_excerpt=answer.strip(),
                    verified=True,
                )
            elif budget_pref is None:
                pref = _VAGUE_BUDGET_PREFERENCE.search(answer)
                if pref:
                    budget_pref = pref.group(0).strip()

        if not deadline_provided:
            is_deadline_ctx = bool(_TIMELINE_QUESTION_CUE.search(f"{req_label} {q_text}"))
            found_d = _match_deadline_value(answer, from_deadline_context=is_deadline_ctx)
            if found_d:
                deadline_provided = True
                resolved_deadline = found_d
                deadline_evidence = FeasibilityEvidenceRef(
                    requirement_id=req_id,
                    question_id=q_id,
                    information_source="client_answer",
                    answer_excerpt=answer.strip(),
                    verified=True,
                )
            elif deadline_pref is None:
                pref = _VAGUE_DEADLINE_PREFERENCE.search(answer)
                if pref:
                    deadline_pref = pref.group(0).strip()

    for q in question_list:
        if not isinstance(q, dict) or not q.get("active", True) or q.get("skipped", False):
            continue
        answer = q.get("answer")
        if not isinstance(answer, str) or not answer.strip():
            continue
        q_text = q.get("question", "")
        q_id = q.get("id")
        req_id = q.get("requirement_id")

        if not budget_provided and _BUDGET_QUESTION_CUE.search(q_text):
            found_b = _match_budget_amount(answer, from_budget_context=True)
            if found_b:
                budget_provided = True
                resolved_budget = found_b
                budget_evidence = FeasibilityEvidenceRef(
                    requirement_id=req_id,
                    question_id=q_id,
                    information_source="client_answer",
                    answer_excerpt=answer.strip(),
                    verified=True,
                )
            elif budget_pref is None:
                pref = _VAGUE_BUDGET_PREFERENCE.search(answer)
                if pref:
                    budget_pref = pref.group(0).strip()

        if not deadline_provided and _TIMELINE_QUESTION_CUE.search(q_text):
            found_d = _match_deadline_value(answer, from_deadline_context=True)
            if found_d:
                deadline_provided = True
                resolved_deadline = found_d
                deadline_evidence = FeasibilityEvidenceRef(
                    requirement_id=req_id,
                    question_id=q_id,
                    information_source="client_answer",
                    answer_excerpt=answer.strip(),
                    verified=True,
                )
            elif deadline_pref is None:
                pref = _VAGUE_DEADLINE_PREFERENCE.search(answer)
                if pref:
                    deadline_pref = pref.group(0).strip()

    # 3. Original request text (matched clause-by-clause against original_request)
    if source_text:
        if not budget_provided:
            found_b = _match_budget_amount(source_text)
            if found_b:
                budget_provided = True
                resolved_budget = found_b
                budget_evidence = FeasibilityEvidenceRef(
                    information_source="original_request",
                    source_quote=found_b,
                    verified=True,
                )
            elif budget_pref is None:
                pref = _VAGUE_BUDGET_PREFERENCE.search(source_text)
                if pref:
                    budget_pref = pref.group(0).strip()

        if not deadline_provided:
            found_d = _match_deadline_value(source_text)
            if found_d:
                deadline_provided = True
                resolved_deadline = found_d
                deadline_evidence = FeasibilityEvidenceRef(
                    information_source="original_request",
                    source_quote=found_d,
                    verified=True,
                )
            elif deadline_pref is None:
                pref = _VAGUE_DEADLINE_PREFERENCE.search(source_text)
                if pref:
                    deadline_pref = pref.group(0).strip()

    return ConstraintExtraction(
        budget_provided=budget_provided,
        stated_budget=resolved_budget,
        budget_preference_only=None if budget_provided else budget_pref,
        budget_evidence=budget_evidence,
        deadline_provided=deadline_provided,
        stated_deadline=resolved_deadline,
        deadline_preference_only=None if deadline_provided else deadline_pref,
        deadline_evidence=deadline_evidence,
    )


def _compute_verdict(
    *,
    draft_verdict: FeasibilityVerdict,
    technical: TechnicalFeasibility,
    budget: BudgetFeasibility,
    timeline: TimelineFeasibility,
    dependencies: DependencyAnalysis,
    conflicts: ConflictDetection,
) -> FeasibilityVerdict:
    """Apply strict deterministic verdict precedence:
    1. infeasible
    2. at_risk
    3. insufficient_information
    4. feasible_with_risks
    5. feasible
    """
    statuses = (
        technical.status,
        budget.status,
        timeline.status,
        dependencies.status,
        conflicts.status,
    )
    # 1. Infeasible: a confirmed requirement cannot reasonably be met under stated constraints.
    if any(status == "infeasible" for status in statuses):
        return "infeasible"

    # 2. At Risk: serious technical, dependency, or confirmed constraint conflict exists.
    has_serious_conflict = any(c.severity in {"high", "critical"} for c in conflicts.conflicts)
    has_serious_technical_risk = technical.status == "risk_identified" and (
        technical.risk_severity in {"high", "critical"}
        or technical.complexity_level == "very_high"
    )
    has_serious_dependency_risk = dependencies.status == "risk_identified" and (
        dependencies.risk_severity in {"high", "critical"}
        or any(
            d.category == "data_compliance" and d.necessity == "required_by_scope"
            for d in dependencies.dependencies
        )
    )
    risk_count = sum(1 for status in statuses if status == "risk_identified")
    if (
        has_serious_conflict
        or has_serious_technical_risk
        or has_serious_dependency_risk
        or (draft_verdict == "at_risk" and risk_count >= 1)
    ):
        return "at_risk"

    # 3. Insufficient Information: missing budget, deadline, or key assessment data blocks feasible verdicts.
    if any(
        status == "insufficient_information"
        for status in (technical.status, budget.status, timeline.status, dependencies.status)
    ):
        return "insufficient_information"

    # 4. Feasible with Risks: achievable with manageable risks and all required constraints known.
    if risk_count > 0 or len(conflicts.conflicts) > 0:
        return "feasible_with_risks"

    # 5. Feasible: supported by available facts with no material risks.
    return "feasible"


def validate_feasibility_report(
    context: dict[str, Any],
    raw_report: Any,
    *,
    stated_budget: str | None = None,
    stated_deadline: str | None = None,
) -> FeasibilityAssessment:
    """Deterministically validate LLM feasibility output without mutating requirements or questions."""
    if not isinstance(context, dict):
        raise ValueError("Feasibility validation context must be a dictionary")

    original_request = context.get("original_request", "")
    if not isinstance(original_request, str):
        raise ValueError("original_request must be a string")

    requirements = context.get("requirements", [])
    questions = context.get("questions", [])
    if not isinstance(requirements, list) or not isinstance(questions, list):
        raise ValueError("requirements and questions must be lists")

    # Guarantee immutability of both session collections throughout validation.
    requirements_snapshot = deepcopy(requirements)
    questions_snapshot = deepcopy(questions)

    try:
        draft = FeasibilityDraft.model_validate(raw_report)
    except ValidationError as exc:
        raise ValueError(f"AI feasibility output failed schema validation: {exc}") from exc

    req_by_id: dict[str, dict[str, Any]] = {}
    for item in requirements:
        if isinstance(item, dict) and isinstance(item.get("id"), str):
            req_by_id[item["id"]] = item

    question_by_id: dict[str, dict[str, Any]] = {}
    question_by_req_id: dict[str, dict[str, Any]] = {}
    for item in questions:
        if isinstance(item, dict) and isinstance(item.get("id"), str):
            question_by_id[item["id"]] = item
            if item.get("active", True) and isinstance(item.get("requirement_id"), str):
                question_by_req_id[item["requirement_id"]] = item

    normalized_source = _normalize_with_spans(original_request)

    def _validate_requirement_ids(ids: list[str], owner: str) -> list[str]:
        for req_id in ids:
            if req_id not in req_by_id:
                raise ValueError(f"{owner} references unknown requirement ID '{req_id}'")
        return list(ids)

    def _verify_ref(ref: Any, owner: str) -> FeasibilityEvidenceRef:
        if ref.requirement_id is not None and ref.requirement_id not in req_by_id:
            raise ValueError(f"{owner} references unknown requirement ID '{ref.requirement_id}'")
        if ref.question_id is not None and ref.question_id not in question_by_id:
            raise ValueError(f"{owner} references unknown question ID '{ref.question_id}'")

        if ref.information_source == "original_request":
            matched_quote, _, _ = _find_source_quote(
                original_request,
                ref.source_quote,
                normalized_source=normalized_source,
            )
            return FeasibilityEvidenceRef(
                requirement_id=ref.requirement_id,
                question_id=ref.question_id,
                information_source="original_request",
                source_quote=matched_quote,
                answer_excerpt=None,
                verified=matched_quote is not None,
            )

        if ref.information_source == "client_answer":
            stored_answer: str | None = None

            if ref.question_id is not None:
                # When question_id is supplied, enforce exact question->requirement pairing
                # and never fall back to a different requirement's answer.
                q_obj = question_by_id[ref.question_id]
                if ref.requirement_id is not None and q_obj.get("requirement_id") != ref.requirement_id:
                    return FeasibilityEvidenceRef(
                        requirement_id=ref.requirement_id,
                        question_id=ref.question_id,
                        information_source="client_answer",
                        source_quote=None,
                        answer_excerpt=None,
                        verified=False,
                    )
                if not q_obj.get("skipped", False) and isinstance(q_obj.get("answer"), str):
                    stored_answer = q_obj["answer"]
            elif ref.requirement_id is not None:
                req_obj = req_by_id[ref.requirement_id]
                if (
                    req_obj.get("status") == "confirmed"
                    and req_obj.get("information_source") == "client_answer"
                    and isinstance(req_obj.get("client_answer"), str)
                ):
                    stored_answer = req_obj["client_answer"]
                elif ref.requirement_id in question_by_req_id:
                    q_obj = question_by_req_id[ref.requirement_id]
                    if not q_obj.get("skipped", False) and isinstance(q_obj.get("answer"), str):
                        stored_answer = q_obj["answer"]

            matched_answer = _match_in_answer(stored_answer or "", ref.answer_excerpt)
            return FeasibilityEvidenceRef(
                requirement_id=ref.requirement_id,
                question_id=ref.question_id,
                information_source="client_answer",
                source_quote=None,
                answer_excerpt=matched_answer,
                verified=matched_answer is not None,
            )

        return FeasibilityEvidenceRef(
            requirement_id=ref.requirement_id,
            question_id=ref.question_id,
            information_source=ref.information_source,
            source_quote=None,
            answer_excerpt=None,
            verified=False,
        )

    def _verify_refs(refs: list[Any], owner: str) -> list[FeasibilityEvidenceRef]:
        return [_verify_ref(ref, owner) for ref in refs]

    # Verify technical feasibility (kept independent of missing budget/timeline).
    tech_draft = draft.technical_feasibility
    technical = TechnicalFeasibility(
        status=tech_draft.status,
        complexity_level=tech_draft.complexity_level,
        risk_severity=tech_draft.risk_severity,
        summary=tech_draft.summary.strip(),
        technical_constraints=_dedupe_text_items(tech_draft.technical_constraints),
        implementation_challenges=_dedupe_text_items(tech_draft.implementation_challenges),
        evidence_refs=_verify_refs(tech_draft.evidence_refs, "Technical feasibility"),
    )

    # Deterministically check measurable budget and deadline constraints.
    constraints = extract_measurable_constraints(
        original_request,
        requirements,
        questions,
        stated_budget=stated_budget,
        stated_deadline=stated_deadline,
    )

    budget_draft = draft.budget_feasibility
    budget_ev = (
        _verify_ref(budget_draft.budget_evidence, "Budget feasibility")
        if budget_draft.budget_evidence is not None
        else None
    )
    if not constraints.budget_provided:
        pref_note = constraints.budget_preference_only or budget_draft.vague_preference_noted
        if pref_note:
            budget_summary = (
                f'Not provided — feasibility cannot be fully assessed against this constraint. '
                f'"{pref_note}" is a preference, not a measurable spending limit.'
            )
        else:
            budget_summary = "Not provided — feasibility cannot be fully assessed against this constraint."
        budget = BudgetFeasibility(
            status="insufficient_information",
            budget_provided=False,
            stated_budget=None,
            vague_preference_noted=pref_note,
            budget_evidence=None,
            summary=budget_summary,
            cost_drivers=_dedupe_text_items(budget_draft.cost_drivers),
            risks=[],
        )
    else:
        resolved_budget_ev = budget_ev if (budget_ev and budget_ev.verified) else constraints.budget_evidence
        resolved_budget_status = (
            "feasible"
            if budget_draft.status == "insufficient_information"
            else budget_draft.status
        )
        budget = BudgetFeasibility(
            status=resolved_budget_status,
            budget_provided=True,
            stated_budget=constraints.stated_budget or budget_draft.stated_budget,
            vague_preference_noted=budget_draft.vague_preference_noted,
            budget_evidence=resolved_budget_ev,
            summary=budget_draft.summary.strip(),
            cost_drivers=_dedupe_text_items(budget_draft.cost_drivers),
            risks=_dedupe_text_items(budget_draft.risks),
        )

    timeline_draft = draft.timeline_feasibility
    timeline_ev = (
        _verify_ref(timeline_draft.deadline_evidence, "Timeline feasibility")
        if timeline_draft.deadline_evidence is not None
        else None
    )
    if not constraints.deadline_provided:
        pref_note = constraints.deadline_preference_only or timeline_draft.vague_preference_noted
        if pref_note:
            timeline_summary = (
                f'Not provided — feasibility cannot be fully assessed against this constraint. '
                f'"{pref_note}" is a preference, not a measurable target date.'
            )
        else:
            timeline_summary = "Not provided — feasibility cannot be fully assessed against this constraint."
        timeline = TimelineFeasibility(
            status="insufficient_information",
            deadline_provided=False,
            stated_deadline=None,
            vague_preference_noted=pref_note,
            deadline_evidence=None,
            summary=timeline_summary,
            critical_path_risks=[],
        )
    else:
        resolved_deadline_ev = timeline_ev if (timeline_ev and timeline_ev.verified) else constraints.deadline_evidence
        resolved_timeline_status = (
            "feasible"
            if timeline_draft.status == "insufficient_information"
            else timeline_draft.status
        )
        timeline = TimelineFeasibility(
            status=resolved_timeline_status,
            deadline_provided=True,
            stated_deadline=constraints.stated_deadline or timeline_draft.stated_deadline,
            vague_preference_noted=timeline_draft.vague_preference_noted,
            deadline_evidence=resolved_deadline_ev,
            summary=timeline_draft.summary.strip(),
            critical_path_risks=_dedupe_text_items(timeline_draft.critical_path_risks),
        )

    # Dependency analysis
    dep_items: list[DependencyItem] = []
    seen_dependencies: set[tuple[str, str, str]] = set()
    for item in draft.dependency_analysis.dependencies:
        dependency_key = (
            re.sub(r"\W+", " ", item.name.casefold()).strip(),
            item.category,
            item.necessity,
        )
        if dependency_key in seen_dependencies:
            continue
        seen_dependencies.add(dependency_key)
        dep_items.append(DependencyItem(
            name=item.name.strip(),
            category=item.category,
            necessity=item.necessity,
            reason=item.reason.strip(),
            evidence_refs=_verify_refs(item.evidence_refs, f"Dependency '{item.name}'"),
        ))
    dependencies = DependencyAnalysis(
        status=draft.dependency_analysis.status,
        assessment_completeness=draft.dependency_analysis.assessment_completeness,
        risk_severity=draft.dependency_analysis.risk_severity,
        summary=draft.dependency_analysis.summary.strip(),
        dependencies=dep_items,
    )

    # Conflict detection
    conflict_items: list[RequirementConflict] = []
    for index, item in enumerate(draft.conflict_detection.conflicts, start=1):
        related_ids = _validate_requirement_ids(
            item.related_requirement_ids, f"Conflict CONF-{index:03d}"
        )
        # Ignore budget/timeline conflicts referencing non-existent constraints when none were provided.
        if item.conflict_type == "scope_vs_budget" and not constraints.budget_provided:
            continue
        if item.conflict_type == "scope_vs_timeline" and not constraints.deadline_provided:
            continue
        conflict_items.append(
            RequirementConflict(
                id=f"CONF-{len(conflict_items) + 1:03d}",
                conflict_type=item.conflict_type,
                severity=item.severity,
                description=item.description.strip(),
                plain_language_impact=item.plain_language_impact.strip(),
                related_requirement_ids=related_ids,
                evidence_refs=_verify_refs(item.evidence_refs, f"Conflict CONF-{index:03d}"),
            )
        )

    conflict_status = draft.conflict_detection.status
    if not conflict_items and conflict_status != "feasible":
        conflict_status = "feasible"
    elif conflict_items and conflict_status == "feasible":
        conflict_status = "risk_identified"

    conflicts = ConflictDetection(
        status=conflict_status,
        summary=(
            "No confirmed conflicts detected across stated requirements."
            if not conflict_items
            else draft.conflict_detection.summary.strip()
        ),
        conflicts=conflict_items,
    )

    # Advisory recommendations (isolated, never approved client scope)
    supplied_knowledge = context.get("reference_knowledge", [])
    knowledge_by_id: dict[str, KnowledgeSourceRef] = {}
    if isinstance(supplied_knowledge, list):
        for entry in supplied_knowledge:
            if isinstance(entry, dict) and isinstance(entry.get("doc_id"), str):
                knowledge_by_id[entry["doc_id"]] = KnowledgeSourceRef(
                    doc_id=entry["doc_id"],
                    title=str(entry.get("title", entry["doc_id"])),
                    source=str(entry.get("source", "")),
                    source_type=entry.get("source_type"),
                )

    recommendations: list[AdvisoryRecommendation] = []
    seen_recommendations: set[tuple[str, str]] = set()
    for rec in draft.recommendations:
        related_ids = _validate_requirement_ids(
            rec.related_requirement_ids, f"Recommendation REC-{len(recommendations) + 1:03d}"
        )
        rec_key = (
            rec.category,
            re.sub(r"\W+", " ", rec.recommendation.casefold()).strip(),
        )
        if rec_key in seen_recommendations:
            continue
        seen_recommendations.add(rec_key)
        verified_sources: list[KnowledgeSourceRef] = []
        seen_doc_ids: set[str] = set()
        for src_ref in rec.source_references:
            matched_source = knowledge_by_id.get(src_ref.doc_id)
            if matched_source is not None and matched_source.doc_id not in seen_doc_ids:
                verified_sources.append(matched_source)
                seen_doc_ids.add(matched_source.doc_id)

        recommendations.append(
            AdvisoryRecommendation(
                id=f"REC-{len(recommendations) + 1:03d}",
                category=rec.category,
                title=rec.title.strip(),
                recommendation=rec.recommendation.strip(),
                plain_language_risk_addressed=rec.plain_language_risk_addressed.strip(),
                target_dimension=rec.target_dimension,
                related_requirement_ids=related_ids,
                source_references=verified_sources,
                origin="ai_recommendation",
                approved_by_client=False,
            )
        )

    # Information gaps: always include missing budget / timeline deterministically
    info_gaps = _dedupe_text_items(
        [gap for gap in draft.information_gaps if isinstance(gap, str) and gap.strip()]
    )
    if not constraints.budget_provided and not any("budget" in g.lower() for g in info_gaps):
        info_gaps.append("A specific project budget has not been provided yet.")
    if not constraints.deadline_provided and not any(
        token in g.lower() for g in info_gaps for token in ("deadline", "timeline", "launch date")
    ):
        info_gaps.append("A target launch date or delivery timeline has not been provided yet.")

    verdict = _compute_verdict(
        draft_verdict=draft.overall_verdict,
        technical=technical,
        budget=budget,
        timeline=timeline,
        dependencies=dependencies,
        conflicts=conflicts,
    )

    verdict_summary = draft.verdict_summary.strip()
    if verdict == "insufficient_information" and not constraints.budget_provided and not constraints.deadline_provided:
        verdict_summary = (
            "Technical assessment is available, but important budget and timeline information is still missing "
            "to confirm overall project feasibility."
        )

    if requirements != requirements_snapshot:
        raise RuntimeError("Feasibility validation mutated input requirements")
    if questions != questions_snapshot:
        raise RuntimeError("Feasibility validation mutated input questions")

    return FeasibilityAssessment(
        overall_verdict=verdict,
        verdict_summary=verdict_summary,
        information_gaps=info_gaps,
        technical_feasibility=technical,
        budget_feasibility=budget,
        timeline_feasibility=timeline,
        dependency_analysis=dependencies,
        conflict_detection=conflicts,
        recommendations=recommendations,
        knowledge_retrieval_status=context.get("knowledge_retrieval_status"),
        knowledge_references_used=list(knowledge_by_id.values()),
    )
