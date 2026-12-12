"""Agent 2 Project Intelligence engine: status classification, configurable cost estimation,
and dynamic scope-driven milestone & timeline planning from Agent 1's RequirementsOutputContract.
"""

from __future__ import annotations

from copy import deepcopy
import math
import re
from typing import Iterable

from app.schemas.clarification_session_schema import RequirementsOutputContract
from app.schemas.feasibility_schema import (
    CostEstimateSummary,
    CostLineItem,
    EstimationRatesConfig,
    FeasibilityAssessment,
    FeasibilityRequest,
    IntelligenceStatus,
    ProjectMilestone,
    RecurringCostItem,
    TimelinePlan,
)

COMPLEXITY_MULTIPLIERS: dict[str, float] = {
    "low": 0.9,
    "medium": 1.0,
    "high": 1.25,
    "very_high": 1.55,
    "insufficient_information": 1.15,
}

# Bump when deterministic scope classification changes so persisted reports
# become stale and must be regenerated before freelancers price them.
COST_ESTIMATE_LOGIC_VERSION = "confirmed-storage-signals-v2"


def suppress_unverified_legacy_prices(report: dict) -> dict:
    """Hide monetary values from historical reports that used implicit default rates."""
    cleaned = deepcopy(report)
    estimate = cleaned.get("cost_estimate")
    if not isinstance(estimate, dict):
        return cleaned
    if estimate.get("pricing_status") == "rate_configuration_missing":
        return cleaned
    rate_card = estimate.get("rate_card_used")
    source = rate_card.get("rate_source") if isinstance(rate_card, dict) else None
    if isinstance(source, str) and source.strip() and source != "legacy_unverified":
        return cleaned

    estimate.update({
        "pricing_status": "rate_configuration_missing",
        "currency": None,
        "build_cost_min": None,
        "build_cost_max": None,
        "optional_maintenance_monthly_min": None,
        "optional_maintenance_monthly_max": None,
        "recurring_monthly_min": None,
        "recurring_monthly_max": None,
        "rate_card_used": None,
        "disclaimer": (
            "Legacy rates did not have a verified client-provided source. Monetary values are hidden; "
            "reassess with an explicit rate to create a priced estimate."
        ),
    })
    for item in estimate.get("line_items", []):
        if isinstance(item, dict):
            item.update({"hourly_rate": None, "cost_min": None, "cost_max": None, "currency": None})
    for item in estimate.get("recurring_expenses", []):
        if isinstance(item, dict):
            item.update({
                "monthly_cost_min": None,
                "monthly_cost_max": None,
                "currency": None,
                "pricing_status": "quote_required",
            })
    return cleaned


def _dedupe_strings(values: Iterable[str]) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for raw in values:
        cleaned = str(raw or "").strip()
        if not cleaned:
            continue
        key = cleaned.casefold()
        if key in seen:
            continue
        seen.add(key)
        result.append(cleaned)
    return result


def collect_items_to_clarify(
    contract: RequirementsOutputContract,
    assessment: FeasibilityAssessment,
) -> tuple[list[str], bool]:
    """Return deduplicated items needing clarification and whether estimates are provisional."""
    items: list[str] = []
    for req in contract.unclear_requirements:
        items.append(f"Unclear requirement ({req.id}): {req.requirement}")
    for req in contract.missing_requirements:
        items.append(f"Missing decision ({req.id}): {req.requirement}")
    for q in contract.unresolved_questions:
        if q.active and not q.skipped and not (q.answer or "").strip():
            items.append(f"Unanswered question ({q.id}): {q.question}")
    for gap in assessment.information_gaps:
        items.append(gap)

    deduped = _dedupe_strings(items)
    has_missing_constraints = (
        assessment.budget_feasibility.status == "insufficient_information"
        or assessment.timeline_feasibility.status == "insufficient_information"
        or assessment.technical_feasibility.status == "insufficient_information"
    )
    has_unresolved_scope = bool(
        contract.unclear_requirements
        or contract.missing_requirements
        or any(q.active and not q.skipped and not (q.answer or "").strip() for q in contract.unresolved_questions)
    )
    provisional = has_missing_constraints or has_unresolved_scope or bool(assessment.information_gaps)
    return deduped, provisional


def map_intelligence_status(
    assessment: FeasibilityAssessment,
    contract: RequirementsOutputContract,
) -> tuple[IntelligenceStatus, bool, list[str]]:
    """Map legacy 6-dimension FeasibilityAssessment + Agent 1 contract to IntelligenceStatus."""
    items_to_clarify, provisional = collect_items_to_clarify(contract, assessment)

    dimension_statuses = {
        assessment.technical_feasibility.status,
        assessment.budget_feasibility.status,
        assessment.timeline_feasibility.status,
        assessment.dependency_analysis.status,
        assessment.conflict_detection.status,
    }
    if assessment.overall_verdict == "infeasible" or "infeasible" in dimension_statuses:
        return "NOT_FEASIBLE", provisional, items_to_clarify

    unresolved_questions_open = any(
        q.active and not q.skipped and not (q.answer or "").strip()
        for q in contract.unresolved_questions
    )
    missing_core_call = (
        assessment.overall_verdict == "insufficient_information"
        or assessment.technical_feasibility.status == "insufficient_information"
        or (
            assessment.budget_feasibility.status == "insufficient_information"
            and assessment.timeline_feasibility.status == "insufficient_information"
        )
        or (bool(contract.missing_requirements or unresolved_questions_open) and assessment.overall_verdict != "feasible")
    )
    if missing_core_call:
        return "REQUIRES_CLARIFICATION", True, items_to_clarify

    if (
        assessment.overall_verdict in {"feasible_with_risks", "at_risk"}
        or "risk_identified" in dimension_statuses
        or bool(assessment.conflict_detection.conflicts)
        or assessment.budget_feasibility.status == "insufficient_information"
        or assessment.timeline_feasibility.status == "insufficient_information"
    ):
        return "FEASIBLE_WITH_MODIFICATIONS", provisional, items_to_clarify

    return "FEASIBLE", provisional, items_to_clarify


def resolve_estimation_rates(
    request: FeasibilityRequest | None,
    complexity_level: str,
) -> tuple[EstimationRatesConfig | None, float]:
    """Resolve explicitly supplied client rates; do not invent a default price."""
    config: EstimationRatesConfig | None = None
    if request and request.rate_config is not None:
        config = request.rate_config.model_copy()
    elif request and request.hourly_rate_override is not None:
        rate = float(request.hourly_rate_override)
        config = EstimationRatesConfig(
            currency=request.hourly_rate_currency,
            rate_source="Client-entered planning hourly rate",
            ui_ux_hourly_rate=rate,
            frontend_hourly_rate=rate,
            backend_hourly_rate=rate,
            database_hourly_rate=rate,
            security_hourly_rate=rate,
            ai_hourly_rate=rate,
            integration_hourly_rate=rate,
            infra_hourly_rate=rate,
            qa_devops_hourly_rate=rate,
            maintenance_monthly_rate=None,
        )
    multiplier = (
        float(config.complexity_multiplier)
        if config is not None and config.complexity_multiplier is not None
        else COMPLEXITY_MULTIPLIERS.get(complexity_level, 1.0)
    )
    return config, multiplier


def _scope_corpus(
    contract: RequirementsOutputContract,
    assessment: FeasibilityAssessment,
) -> tuple[str, list[tuple[str, str]], list[str]]:
    """Collect confirmed-only scope corpus (never treating unclear/missing scope as confirmed)."""
    confirmed_entries: list[tuple[str, str]] = []
    seen_requirement_ids: set[str] = set()
    for item in (*contract.confirmed_requirements, *contract.client_approved_decisions):
        # Client-approved decisions are also in confirmed_requirements. Keep a
        # single scope entry so one answer cannot count twice in an estimate.
        if item.id in seen_requirement_ids:
            continue
        seen_requirement_ids.add(item.id)
        confirmed_entries.append((item.id, item.requirement))

    brief = contract.project_scope_and_deliverables
    approved_brief = brief.draft_status == "approved"
    text_parts: list[str] = [requirement for _, requirement in confirmed_entries]
    for item in contract.explicit_constraints:
        text_parts.append(item.requirement)
    if approved_brief:
        for field in (brief.title, brief.overview, brief.scope):
            if field:
                text_parts.append(field)
        text_parts.extend(brief.deliverables)
        text_parts.extend(brief.technical_requirements)
        text_parts.extend(brief.non_functional_requirements)
        text_parts.extend(brief.dependencies)

    confirmed_ids = {
        item.id for item in (*contract.confirmed_requirements, *contract.client_approved_decisions)
    }
    dep_names = [
        dep.name
        for dep in assessment.dependency_analysis.dependencies
        if dep.necessity == "required_by_scope"
        and dep.category in {"external_api", "third_party_service", "integration"}
        and any(ref.verified and ref.requirement_id in confirmed_ids for ref in dep.evidence_refs)
    ]
    if approved_brief:
        dep_names.extend(brief.dependencies)
    text_parts.extend(dep_names)
    corpus = " . ".join(_dedupe_strings(text_parts)).casefold()
    return corpus, confirmed_entries, dep_names


_SCOPE_CLAUSE_BREAKS = re.compile(r"(?<=[.!?;])|\b(?:but|however|except)\b", re.IGNORECASE)
_NEGATION_BEFORE_SCOPE = re.compile(
    r"\b(?:no|not|never|without|exclude\w*|avoid|do\s+not|don't|does\s+not|doesn't|"
    r"is\s+not|isn't|are\s+not|aren't|need\s+not)\b(?:[\W]+\w+){0,20}[\W]*$",
    re.IGNORECASE,
)
_NEGATION_AFTER_SCOPE = re.compile(
    r"^\W*(?:(?:is|are|was|were|should|must|will|does|do)\W+){0,2}"
    r"(?:not\W+(?:needed|required|requested|included|in\s+scope|necessary|wanted|desired|supported|used|implemented)|"
    r"never\W+(?:needed|required|requested|included|used|implemented)|excluded|unnecessary|unneeded|out\s+of\s+scope)\b",
    re.IGNORECASE,
)


def _contains_positive_scope_signal(corpus: str, pattern: str) -> bool:
    """Match a confirmed-scope signal only when the nearby clause does not exclude it."""
    matcher = re.compile(pattern, re.IGNORECASE)
    for clause in _SCOPE_CLAUSE_BREAKS.split(corpus):
        for match in matcher.finditer(clause):
            # Negation can scope over a comma-separated exclusion list ("no AI,
            # CRM, or hosting"), so inspect the complete punctuation-delimited
            # clause. Clauses are split at contrast words and sentence breaks.
            prefix = clause[:match.start()]
            suffix = clause[match.end():match.end() + 64]
            if prefix.rstrip().casefold().endswith("not only"):
                continue
            if _NEGATION_BEFORE_SCOPE.search(prefix) or _NEGATION_AFTER_SCOPE.search(suffix):
                continue
            return True
    return False


def _contains_any(corpus: str, pattern: str) -> bool:
    return _contains_positive_scope_signal(corpus, pattern)


def _hours_range(base_min: float, base_max: float, multiplier: float) -> tuple[int, int]:
    low = max(0, int(round(base_min * multiplier)))
    high = max(low, int(math.ceil(base_max * multiplier)))
    return low, high


def _workflow_count(corpus: str) -> int:
    """Count distinct confirmed workflow types, not the number of extracted sentences."""
    groups = (
        r"\b(browse|view|search|filter|gallery|catalog|directory)\b",
        r"\b(create|edit|publish|manage|upload|update|maintain content)\b",
        r"\b(book|booking|appointment|order|checkout|payment|submit|request)\b",
        r"\b(login|sign in|register|account|role|permission|authorization)\b",
        r"\b(notif\w*|email|sms|message|alert|reminder)\b",
        r"\b(report|dashboard|approval|review|track|workflow|inventory)\b",
    )
    return sum(_contains_positive_scope_signal(corpus, pattern) for pattern in groups)


def _supported_scope_signals(
    corpus: str,
    dependencies: list[str],
    *,
    has_confirmed_scope: bool,
) -> dict[str, bool]:
    has_scope = has_confirmed_scope
    user_interface = has_scope and _contains_any(
        corpus,
        r"\b(website|web site|web app|application|mobile app|ios|android|portal|dashboard|"
        r"landing page|page|screen|gallery|catalog|directory|user interface|frontend|front end)\b",
    )
    backend = has_scope and _contains_any(
        corpus,
        r"\b(form|submit|booking|appointment|order|checkout|payment|login|account|"
        r"cms|content management|admin|upload|sav(?:e|es|ed|ing)|stor(?:e|es|ed|ing|age)|"
        r"persist(?:s|ed|ing|ence)?|file storage|document storage|file management|personal files|"
        r"notification|webhook|api|"
        r"workflow|inventory|track|integration|crm)\b",
    )
    database = has_scope and _contains_any(
        corpus,
        r"\b(database|cms|content management|sav(?:e|es|ed|ing)|stor(?:e|es|ed|ing|age)|"
        r"persist(?:s|ed|ing|ence)?|file storage|document storage|file management|"
        r"personal files|inventory|account|booking|appointment|order history|"
        r"user-generated|customer records)\b",
    )
    security = has_scope and _contains_any(
        corpus,
        r"\b(auth\w*|login|signup|sign[- ]?up|password|oauth|sso|rbac|role|permission|"
        r"security|hipaa|gdpr|admin|encryption|personal data|private data)\b",
    )
    ai = has_scope and _contains_any(
        corpus,
        r"\b(ai|llm|gemini|gpt|openai|chatbot|nlp|machine learning|recommendation engine|"
        r"vector|rag|semantic search|embedding|generative)\b",
    )
    integration = has_scope and (
        bool(dependencies) or _contains_any(
            corpus,
            r"\b(crm|stripe|paypal|payment gateway|twilio|sms provider|sendgrid|email provider|"
            r"calendar sync|google calendar|ehr|webhook|zapier|third[- ]?party|external api|"
            r"integrat(?:e|ion|ions))\b",
        )
    )
    infrastructure = has_scope and _contains_any(
        corpus,
        r"\b(deploy(?:ment)?|hosting|hosted|domain setup|production environment|go live|"
        r"production launch)\b",
    )
    return {
        "has_scope": has_scope,
        "user_interface": user_interface,
        "backend": backend,
        "database": database,
        "security": security,
        "ai": ai,
        "integration": integration,
        "infrastructure": infrastructure,
    }


def _round_money(value: float) -> float:
    return round(float(value), 2)


def build_cost_estimate(
    contract: RequirementsOutputContract,
    assessment: FeasibilityAssessment,
    request: FeasibilityRequest | None,
    *,
    provisional: bool,
) -> CostEstimateSummary:
    """Compute a transparent, configurable cost breakdown across all 10 delivery categories."""
    complexity_level = assessment.technical_feasibility.complexity_level
    rates, multiplier = resolve_estimation_rates(request, complexity_level)
    corpus, confirmed_entries, dep_names = _scope_corpus(contract, assessment)
    brief = contract.project_scope_and_deliverables

    approved_brief = brief.draft_status == "approved"
    approved_brief_scope = approved_brief and bool(brief.scope or brief.deliverables)
    has_confirmed_scope = bool(confirmed_entries or approved_brief_scope)
    signals = _supported_scope_signals(
        corpus,
        dep_names,
        has_confirmed_scope=has_confirmed_scope,
    )
    workflow_count = _workflow_count(corpus)
    req_scale = min(2.2, 0.85 + 0.15 * max(1, workflow_count)) if has_confirmed_scope else 0.0

    has_auth_security = signals["security"]
    has_ai = signals["ai"]
    third_party_deps = dep_names
    has_integrations = signals["integration"]
    has_infrastructure = signals["infrastructure"]
    has_mobile_or_realtime = _contains_any(
        corpus,
        r"\b(mobile app|ios|android|real[- ]?time|websocket|streaming|push notification|multi[- ]?tenant)\b",
    )
    effective_multiplier = round(multiplier * (1.15 if has_mobile_or_realtime else 1.0), 3)

    line_items: list[CostLineItem] = []

    def add_build_item(
        *,
        category: str,
        label: str,
        description: str,
        necessity: str,
        base_min: float,
        base_max: float,
        hourly_rate: float | None,
        basis: str,
        dependencies: list[str] | None = None,
    ) -> None:
        h_min, h_max = _hours_range(base_min, base_max, effective_multiplier)
        line_items.append(
            CostLineItem(
                category=category,  # type: ignore[arg-type]
                label=label,
                description=description,
                necessity=necessity,  # type: ignore[arg-type]
                is_recurring=False,
                effort_hours_min=h_min,
                effort_hours_max=h_max,
                hourly_rate=_round_money(hourly_rate) if hourly_rate is not None else None,
                cost_min=_round_money(h_min * hourly_rate) if hourly_rate is not None else None,
                cost_max=_round_money(h_max * hourly_rate) if hourly_rate is not None else None,
                currency=rates.currency if rates is not None else None,
                calculation_basis=basis,
                dependencies=dependencies or [],
            )
        )

    # 1. UI/UX design
    add_build_item(
        category="ui_ux_design",
        label="UI/UX Design",
        description="Design the screens and user flows that are explicitly part of the confirmed product.",
        necessity="required" if signals["user_interface"] else "optional",
        base_min=10 * req_scale if signals["user_interface"] else 0,
        base_max=18 * req_scale if signals["user_interface"] else 0,
        hourly_rate=rates.ui_ux_hourly_rate if rates is not None else None,
        basis=(
            f"Derived from {workflow_count} distinct confirmed workflow type(s) "
            f"and complexity '{complexity_level}'."
            if signals["user_interface"]
            else "Excluded because no user-facing interface is confirmed."
        ),
    )

    # 2. Frontend development
    add_build_item(
        category="frontend_development",
        label="Frontend Development",
        description="Implement the confirmed website or application views and interactions.",
        necessity="required" if signals["user_interface"] else "optional",
        base_min=18 * req_scale if signals["user_interface"] else 0,
        base_max=30 * req_scale if signals["user_interface"] else 0,
        hourly_rate=rates.frontend_hourly_rate if rates is not None else None,
        basis=(
            f"Scaled to {workflow_count} distinct confirmed workflow type(s); "
            f"the estimate does not increase for every extracted sentence."
            if signals["user_interface"]
            else "Excluded because no user-facing interface is confirmed."
        ),
        dependencies=["UI/UX Design"] if signals["user_interface"] else [],
    )

    # 3. Backend development
    add_build_item(
        category="backend_development",
        label="Backend Development",
        description="Implement server-side workflows explicitly needed by confirmed functionality.",
        necessity="required" if signals["backend"] else "optional",
        base_min=(18 + 4 * workflow_count) * req_scale if signals["backend"] else 0,
        base_max=(28 + 6 * workflow_count) * req_scale if signals["backend"] else 0,
        hourly_rate=rates.backend_hourly_rate if rates is not None else None,
        basis=(
            f"Scaled to {workflow_count} distinct confirmed workflow type(s) and "
            f"complexity multiplier {effective_multiplier}x."
            if signals["backend"]
            else "Excluded because no server-side workflow is confirmed."
        ),
        dependencies=["Database Implementation"] if signals["database"] else [],
    )

    # 4. Database implementation
    add_build_item(
        category="database_implementation",
        label="Database Implementation",
        description="Store confirmed project data that must persist across sessions.",
        necessity="required" if signals["database"] else "optional",
        base_min=(8 + 2 * workflow_count) * req_scale if signals["database"] else 0,
        base_max=(14 + 3 * workflow_count) * req_scale if signals["database"] else 0,
        hourly_rate=rates.database_hourly_rate if rates is not None else None,
        basis=(
            "Covers only data persistence required by confirmed workflows."
            if signals["database"]
            else "Excluded because persistent data storage is not confirmed."
        ),
    )

    # 5. Authentication and security
    if has_auth_security:
        add_build_item(
            category="authentication_and_security",
            label="Authentication & Security",
            description="User authentication, role-based access control, CSRF protection, and data validation.",
            necessity="required",
            base_min=8 + 2 * workflow_count,
            base_max=14 + 3 * workflow_count,
            hourly_rate=rates.security_hourly_rate if rates is not None else None,
            basis="Required by confirmed user accounts, role permissions, or compliance criteria.",
            dependencies=["Backend Development", "Database Implementation"],
        )
    else:
        add_build_item(
            category="authentication_and_security",
            label="Authentication & Security",
            description="Optional account-security work not included in the confirmed scope.",
            necessity="optional",
            base_min=0,
            base_max=0,
            hourly_rate=rates.security_hourly_rate if rates is not None else None,
            basis="Excluded because accounts, permissions, and special security controls were not confirmed.",
        )

    # 6. AI integration
    if has_ai:
        add_build_item(
            category="ai_integration",
            label="AI Integration",
            description="Prompt engineering, structured output validation, guardrails, and fallback handling.",
            necessity="required",
            base_min=12 + 3 * workflow_count,
            base_max=22 + 5 * workflow_count,
            hourly_rate=rates.ai_hourly_rate if rates is not None else None,
            basis="Required by AI/LLM or intelligent automation capabilities in confirmed scope.",
            dependencies=["Backend Development"],
        )
    else:
        line_items.append(
            CostLineItem(
                category="ai_integration",
                label="AI Integration",
                description="No AI capabilities requested in confirmed scope.",
                necessity="optional",
                is_recurring=False,
                effort_hours_min=0,
                effort_hours_max=0,
                hourly_rate=_round_money(rates.ai_hourly_rate) if rates is not None else None,
                cost_min=0.0,
                cost_max=0.0,
                currency=rates.currency if rates is not None else None,
                calculation_basis="Excluded ($0) because confirmed requirements do not specify AI features.",
                dependencies=[],
            )
        )

    # 7. Third-party integrations
    if has_integrations:
        dep_count = max(1, len(third_party_deps))
        add_build_item(
            category="third_party_integrations",
            label="Third-Party Integrations",
            description="External API adapters, webhook handlers, retries, and sandbox verification.",
            necessity="required",
            base_min=10 + 5 * dep_count,
            base_max=18 + 8 * dep_count,
            hourly_rate=rates.integration_hourly_rate if rates is not None else None,
            basis=(
                f"Covers {dep_count} external dependency/integration stream(s): "
                + (", ".join(third_party_deps[:4]) if third_party_deps else "external services in scope")
                + "."
            ),
            dependencies=third_party_deps,
        )
    else:
        line_items.append(
            CostLineItem(
                category="third_party_integrations",
                label="Third-Party Integrations",
                description="No required external API or third-party service integrations in confirmed scope.",
                necessity="optional",
                is_recurring=False,
                effort_hours_min=0,
                effort_hours_max=0,
                hourly_rate=_round_money(rates.integration_hourly_rate) if rates is not None else None,
                cost_min=0.0,
                cost_max=0.0,
                currency=rates.currency if rates is not None else None,
                calculation_basis="Excluded ($0) until specific third-party APIs or providers are confirmed.",
                dependencies=[],
            )
        )

    # 8. Cloud infrastructure (initial setup)
    add_build_item(
        category="cloud_infrastructure",
        label="Cloud Infrastructure Setup",
        description="Set up hosting and production deployment when explicitly included in scope.",
        necessity="required" if has_infrastructure else "optional",
        base_min=(6 + (2 if has_ai or has_integrations else 0)) if has_infrastructure else 0,
        base_max=(12 + (4 if has_ai or has_integrations else 0)) if has_infrastructure else 0,
        hourly_rate=rates.infra_hourly_rate if rates is not None else None,
        basis=(
            "One-time deployment setup; monthly provider charges are separated below."
            if has_infrastructure
            else "Excluded because production hosting or deployment was not confirmed."
        ),
        dependencies=[
            name for name, included in (
                ("Backend Development", signals["backend"]),
                ("Database Implementation", signals["database"]),
            ) if included
        ],
    )

    # 9. Testing and deployment
    eng_hours_min = sum(item.effort_hours_min for item in line_items)
    eng_hours_max = sum(item.effort_hours_max for item in line_items)
    qa_min = max(4, int(round(eng_hours_min * 0.16))) if has_confirmed_scope else 0
    qa_max = max(qa_min + 2, int(math.ceil(eng_hours_max * 0.2))) if has_confirmed_scope else 0
    line_items.append(
        CostLineItem(
            category="testing_and_deployment",
            label="Quality Verification & Handoff",
            description="Verify confirmed requirements and review the completed deliverables.",
            necessity="required" if has_confirmed_scope else "optional",
            is_recurring=False,
            effort_hours_min=qa_min,
            effort_hours_max=qa_max,
            hourly_rate=_round_money(rates.qa_devops_hourly_rate) if rates is not None else None,
            cost_min=_round_money(qa_min * rates.qa_devops_hourly_rate) if rates is not None else None,
            cost_max=_round_money(qa_max * rates.qa_devops_hourly_rate) if rates is not None else None,
            currency=rates.currency if rates is not None else None,
            calculation_basis="Allocated at 20–24% of total engineering effort for quality & launch checks.",
            dependencies=[
                name for name, included in (
                    ("Frontend Development", signals["user_interface"]),
                    ("Backend Development", signals["backend"]),
                    ("Cloud Infrastructure Setup", has_infrastructure),
                ) if included
            ],
        )
    )

    # Compute one-time build totals BEFORE appending recurring optional maintenance line item
    total_hours_min = sum(item.effort_hours_min for item in line_items)
    total_hours_max = sum(item.effort_hours_max for item in line_items)
    build_cost_min = (
        _round_money(sum(item.cost_min or 0 for item in line_items))
        if rates is not None and has_confirmed_scope else None
    )
    build_cost_max = (
        _round_money(sum(item.cost_max or 0 for item in line_items))
        if rates is not None and has_confirmed_scope else None
    )

    # 10. Optional maintenance (kept strictly out of one-time build cost totals)
    maintenance_configured = (
        has_confirmed_scope
        and rates is not None
        and rates.maintenance_monthly_rate is not None
    )
    maint_min = _round_money(rates.maintenance_monthly_rate) if maintenance_configured else None
    maint_max = _round_money(rates.maintenance_monthly_rate * 1.5) if maintenance_configured else None
    line_items.append(
        CostLineItem(
            category="optional_maintenance",
            label="Optional Post-Launch Maintenance (Monthly)",
            description="Ongoing dependency updates, uptime monitoring, bug fixes, and minor enhancements.",
            necessity="optional",
            is_recurring=True,
            effort_hours_min=4 if has_confirmed_scope else 0,
            effort_hours_max=8 if has_confirmed_scope else 0,
            hourly_rate=_round_money(rates.qa_devops_hourly_rate) if rates is not None else None,
            cost_min=maint_min,
            cost_max=maint_max,
            currency=rates.currency if rates is not None else None,
            calculation_basis=(
                f"Client-configured optional monthly retainer; excluded from one-time build total."
                if maintenance_configured
                else "Optional maintenance effort is shown, but no monthly retainer rate was configured."
            ),
            dependencies=["Testing & Deployment"],
        )
    )

    # Provider fees depend on vendor, plan, usage, and region, so no generic monthly price is fabricated.
    recurring_expenses: list[RecurringCostItem] = []
    if has_infrastructure:
        recurring_expenses.append(RecurringCostItem(
            id="REC-CLOUD",
            name="Cloud application and database hosting",
            category="cloud_infrastructure",
            monthly_cost_min=None,
            monthly_cost_max=None,
            currency=None,
            pricing_status="quote_required",
            reason="Hosting provider, plan, region, storage, and traffic are not configured; obtain a provider quote.",
            is_optional=False,
        ))
    if has_integrations:
        recurring_expenses.append(
            RecurringCostItem(
                id="REC-3P",
                name="Third-Party API & Service Subscriptions",
                category="third_party_service",
                monthly_cost_min=None,
                monthly_cost_max=None,
                currency=None,
                pricing_status="quote_required",
                reason="Provider and usage terms are not configured; obtain applicable vendor pricing.",
                is_optional=False,
            )
        )
    if has_ai:
        recurring_expenses.append(
            RecurringCostItem(
                id="REC-AI",
                name="AI Model & Vector Store Usage",
                category="ai_usage",
                monthly_cost_min=None,
                monthly_cost_max=None,
                currency=None,
                pricing_status="quote_required",
                reason="AI model, token volume, and vector-service plan are not configured; obtain provider pricing.",
                is_optional=False,
            )
        )
    if maintenance_configured:
        recurring_expenses.append(
            RecurringCostItem(
                id="REC-MAINT",
                name="Optional Post-Launch Support & Monitoring Retainer",
                category="maintenance",
                monthly_cost_min=maint_min,
                monthly_cost_max=maint_max,
                currency=rates.currency,
                pricing_status="configured",
                reason="Optional monthly engineering retainer after handoff and launch.",
                is_optional=True,
            )
        )

    # Required vendor charges remain unknown until their providers and plans are selected.
    recurring_required_min = None
    recurring_required_max = None

    assumptions = _dedupe_strings(
        [
            (
                f"Client-provided {rates.currency} rate card ({rates.rate_source}) and {effective_multiplier}x complexity factor were used."
                if rates is not None
                else "No hourly rate card was provided; estimated effort is shown without monetary build prices."
            ),
            "Confirmed requirements and approved client decisions drive scope sizing; unclear or missing items are not priced as confirmed build scope.",
            *(
                ["A useful effort range is unavailable until at least one project requirement or client decision is confirmed."]
                if not has_confirmed_scope
                else []
            ),
            *(
                ["Estimate is PROVISIONAL because open clarification questions or constraints remain unresolved."]
                if provisional
                else []
            ),
            *(brief.assumptions[:5] if approved_brief else []),
        ]
    )
    exclusions = _dedupe_strings(
        [
            *(
                ["Hosting, AI usage, and external provider fees are not estimated because those workstreams are not confirmed."]
                if not (has_infrastructure or has_ai or has_integrations)
                else ["Confirmed provider fees require provider-specific quotes and are not priced here."]
            ),
            "Optional post-launch maintenance is excluded from the initial build cost range.",
            "Merchant processing percentages, legal review, and custom content copywriting are excluded unless specified.",
            *(brief.out_of_scope[:6] if approved_brief else []),
        ]
    )

    return CostEstimateSummary(
        effort_estimate_available=has_confirmed_scope,
        provisional=provisional,
        pricing_status="configured" if rates is not None else "rate_configuration_missing",
        currency=rates.currency if rates is not None else None,
        total_effort_hours_min=total_hours_min,
        total_effort_hours_max=total_hours_max,
        build_cost_min=build_cost_min,
        build_cost_max=build_cost_max,
        optional_maintenance_monthly_min=maint_min,
        optional_maintenance_monthly_max=maint_max,
        recurring_monthly_min=recurring_required_min,
        recurring_monthly_max=recurring_required_max,
        line_items=line_items,
        recurring_expenses=recurring_expenses,
        assumptions=assumptions,
        exclusions=exclusions,
        rate_card_used=rates,
        disclaimer=(
            "A useful effort range is unavailable until project scope is confirmed."
            if not has_confirmed_scope
            else
            "Labor prices use the explicitly supplied client rate configuration. This is a planning estimate, not a guaranteed quote."
            if rates is not None
            else "No pricing rate was configured. Effort is estimated without guessed monetary values; provider charges require quotes."
        ),
    )


def build_timeline_plan(
    contract: RequirementsOutputContract,
    assessment: FeasibilityAssessment,
    cost_estimate: CostEstimateSummary,
    *,
    provisional: bool,
) -> TimelinePlan:
    """Generate dynamic scope-driven milestones, tasks, deliverables, acceptance criteria, and allocations."""
    brief = contract.project_scope_and_deliverables
    approved_brief = brief.draft_status == "approved"
    brief_deliverables = brief.deliverables if approved_brief else []
    brief_acceptance_criteria = brief.acceptance_criteria if approved_brief else []
    brief_scope = brief.scope if approved_brief else None
    project_name = (brief.title or "").strip() if approved_brief else ""
    project_name = project_name or "Project Delivery"
    corpus, confirmed_entries, _ = _scope_corpus(contract, assessment)

    if not confirmed_entries and not (approved_brief and (brief_deliverables or brief_scope)):
        return TimelinePlan(
            plan_available=False,
            provisional=True,
            total_duration_weeks_min=0,
            total_duration_weeks_max=0,
            milestones=[],
            critical_path=[],
            deliverables_summary=[],
            acceptance_criteria_summary=[],
        )

    line_by_cat = {item.category: item for item in cost_estimate.line_items}

    def hours_to_weeks(hours_min: int, hours_max: int, minimum_weeks: float = 0.5) -> tuple[float, float]:
        w_min = max(minimum_weeks, round((hours_min / 30.0) * 2) / 2)
        w_max = max(w_min, round((hours_max / 25.0) * 2) / 2)
        return w_min, w_max

    req_ids_all = [req_id for req_id, _ in confirmed_entries]

    # Collect confirmed scope sentences for domain-specific milestone descriptions
    def matching_reqs(pattern: str) -> list[tuple[str, str]]:
        return [
            (rid, text)
            for rid, text in confirmed_entries
            if re.search(pattern, text.casefold())
        ]

    drafts: list[dict] = []

    # Milestone 1: confirm the baseline and design only the interface/data work in scope.
    db_item = line_by_cat["database_implementation"]
    ux_item = line_by_cat["ui_ux_design"]
    m1_hours_min = db_item.effort_hours_min + int(round(ux_item.effort_hours_min * 0.5))
    m1_hours_max = db_item.effort_hours_max + int(round(ux_item.effort_hours_max * 0.5))
    m1_w_min, m1_w_max = hours_to_weeks(m1_hours_min, m1_hours_max, 0.5)
    drafts.append(
        {
            "name": f"{project_name}: Scope & Experience Design",
            "description": f"Prepare the delivery baseline for the confirmed requirements in {project_name}.",
            "tasks": _dedupe_strings(
                [
                    "Review confirmed requirements and sequence the agreed deliverables",
                    *(
                        [f"Design the user flows and screens required by {project_name}"]
                        if ux_item.necessity == "required" else []
                    ),
                    *(
                        ["Model only the data that confirmed workflows must retain"]
                        if db_item.necessity == "required" else []
                    ),
                    *(
                        [f"Resolve before finalizing affected scope: {gap}" for gap in assessment.information_gaps[:1]]
                        if provisional and assessment.information_gaps
                        else []
                    ),
                ]
            ),
            "deliverables": _dedupe_strings(
                [
                    "Confirmed scope and delivery sequence",
                    *(["User flow and screen direction"] if ux_item.necessity == "required" else []),
                    *(["Data model for confirmed persistent workflows"] if db_item.necessity == "required" else []),
                ]
            ),
            "duration_weeks_min": m1_w_min,
            "duration_weeks_max": m1_w_max,
            "dependencies": [],
            "acceptance_criteria": _dedupe_strings(
                [
                    "The delivery sequence covers the confirmed requirements without expanding beyond the agreed scope.",
                    *(
                        ["The client reviews the proposed user flows before interface implementation."]
                        if ux_item.necessity == "required" else []
                    ),
                ]
            ),
            "effort_weight": max(1, m1_hours_min + m1_hours_max),
            "related_requirement_ids": req_ids_all[:3],
        }
    )

    # Optional Auth & Security Milestone
    auth_item = line_by_cat["authentication_and_security"]
    if auth_item.necessity == "required":
        auth_reqs = matching_reqs(r"\b(auth\w*|login|signup|role|permission|admin|account|security)\b")
        w_min, w_max = hours_to_weeks(auth_item.effort_hours_min, auth_item.effort_hours_max, 0.5)
        drafts.append(
            {
                "name": "Authentication, Role Permissions & Security Baseline",
                "description": "Implement user accounts, role authorization, and protected access controls.",
                "tasks": [
                    "Build registration, sign-in, and session/CSRF safeguards",
                    *(
                        [f"Enforce role rules for {rid}: {txt}" for rid, txt in auth_reqs[:2]]
                        or ["Implement role-based access enforcement across API routes"]
                    ),
                ],
                "deliverables": [
                    "Authenticated session flow and role-based route guards",
                    "Access-control matrix verified by automated authorization tests",
                ],
                "duration_weeks_min": w_min,
                "duration_weeks_max": w_max,
                "dependencies": ["M1"],
                "acceptance_criteria": [
                    "Unauthorized or wrong-role requests are rejected with clear status codes",
                    "Protected project data is accessible only to permitted roles",
                ],
                "effort_weight": max(1, auth_item.effort_hours_min + auth_item.effort_hours_max),
                "related_requirement_ids": [rid for rid, _ in auth_reqs] or req_ids_all[:2],
            }
        )

    # Core Product Workflows (Frontend + Backend)
    fe_item = line_by_cat["frontend_development"]
    be_item = line_by_cat["backend_development"]
    core_h_min = int(round(fe_item.effort_hours_min + be_item.effort_hours_min * 0.85))
    core_h_max = int(round(fe_item.effort_hours_max + be_item.effort_hours_max * 0.85))
    core_w_min, core_w_max = hours_to_weeks(core_h_min, core_h_max, 1.0)
    core_reqs = [
        (rid, txt)
        for rid, txt in confirmed_entries
        if not re.search(r"\b(stripe|payment|ai|llm|twilio|calendar)\b", txt.casefold())
    ] or confirmed_entries
    core_focus = "; ".join(txt for _, txt in core_reqs[:2]) if core_reqs else (brief_scope or project_name)
    drafts.append(
        {
            "name": f"Confirmed Deliverables: {project_name}",
            "description": f"Implement the confirmed project functionality: {core_focus[:180]}.",
            "tasks": _dedupe_strings(
                [
                    *[f"Implement {rid}: {txt}" for rid, txt in core_reqs],
                ]
            ),
            "deliverables": _dedupe_strings(
                [
                    *brief_deliverables,
                    *([txt for _, txt in core_reqs] if not brief_deliverables else []),
                ]
            ),
            "duration_weeks_min": core_w_min,
            "duration_weeks_max": core_w_max,
            "dependencies": [f"M{len(drafts)}"],
            "acceptance_criteria": _dedupe_strings(
                [
                    "The items listed in this milestone match the confirmed project scope.",
                ]
            ),
            "effort_weight": max(1, core_h_min + core_h_max),
            "related_requirement_ids": [rid for rid, _ in core_reqs],
        }
    )

    # Optional AI Milestone when AI capabilities are in confirmed scope
    ai_item = line_by_cat["ai_integration"]
    if ai_item.necessity == "required" and ai_item.effort_hours_max > 0:
        ai_reqs = matching_reqs(r"\b(ai|llm|gemini|chat|recommend|match|rag|vector|extract|generate)\b")
        w_min, w_max = hours_to_weeks(ai_item.effort_hours_min, ai_item.effort_hours_max, 1.0)
        drafts.append(
            {
                "name": "AI Workflows, Guardrails & Grounded Output",
                "description": "Implement structured AI pipelines, evidence validation, and deterministic fallbacks.",
                "tasks": [
                    *(
                        [f"Build AI capability for {rid}: {txt}" for rid, txt in ai_reqs[:2]]
                        or ["Configure structured AI prompt and response validation schema"]
                    ),
                    "Add deterministic validation and safe fallback handling on provider errors",
                ],
                "deliverables": [
                    "Validated AI endpoints with schema enforcement and audit logging",
                    "Fallback behavior verified against malformed or unavailable model responses",
                ],
                "duration_weeks_min": w_min,
                "duration_weeks_max": w_max,
                "dependencies": [f"M{len(drafts)}"],
                "acceptance_criteria": [
                    "AI outputs pass strict schema checks before reaching clients",
                    "Provider timeouts or invalid responses surface clean user diagnostics",
                ],
                "effort_weight": max(1, ai_item.effort_hours_min + ai_item.effort_hours_max),
                "related_requirement_ids": [rid for rid, _ in ai_reqs],
            }
        )

    # Optional Integrations Milestone when third-party integrations exist in scope
    int_item = line_by_cat["third_party_integrations"]
    if int_item.necessity == "required" and int_item.effort_hours_max > 0:
        w_min, w_max = hours_to_weeks(int_item.effort_hours_min, int_item.effort_hours_max, 0.5)
        integration_reqs = matching_reqs(r"\b(crm|integrat\w*|stripe|paypal|twilio|webhook|calendar|ehr|api)\b")
        dep_labels = int_item.dependencies[:3]
        integration_tasks = [f"Implement the confirmed integration requirement: {text}" for _, text in integration_reqs[:2]]
        if not integration_tasks:
            integration_tasks = [f"Connect and verify the named external service: {', '.join(dep_labels[:2])}"]
        if _contains_any(corpus, r"\bwebhook\b"):
            integration_tasks.append("Verify the requested webhook events and their failure handling.")
        drafts.append(
            {
                "name": f"External Integration: {', '.join(dep_labels[:2])}" if dep_labels else "Confirmed External Integration",
                "description": (
                    "Deliver the external connection explicitly included in the confirmed project scope."
                ),
                "tasks": integration_tasks,
                "deliverables": [
                    f"Verified external connection for {', '.join(dep_labels[:2])}" if dep_labels else "Verified requested external data flow",
                ],
                "duration_weeks_min": w_min,
                "duration_weeks_max": w_max,
                "dependencies": [f"M{len(drafts)}"],
                "acceptance_criteria": [
                    "The requested information reaches the named external service and returns as described in the confirmed requirement."
                ],
                "effort_weight": max(1, int_item.effort_hours_min + int_item.effort_hours_max),
                "related_requirement_ids": req_ids_all[:2],
            }
        )

    # Final milestone: verify the confirmed work; include launch only when requested.
    qa_item = line_by_cat["testing_and_deployment"]
    infra_item = line_by_cat["cloud_infrastructure"]
    final_h_min = qa_item.effort_hours_min + infra_item.effort_hours_min
    final_h_max = qa_item.effort_hours_max + infra_item.effort_hours_max
    final_w_min, final_w_max = hours_to_weeks(final_h_min, final_h_max, 0.5)
    drafts.append(
        {
            "name": "Quality Verification & Handoff" + (" & Launch" if infra_item.necessity == "required" else ""),
            "description": (
                f"Verify the confirmed deliverables for {project_name} and review them with the client."
            ),
            "tasks": [
                "Review each confirmed requirement against its acceptance criteria",
                *(
                    ["Deploy the agreed production environment and verify the live site."]
                    if infra_item.necessity == "required" else []
                ),
                "Complete client user acceptance walkthrough and final handoff",
            ],
            "deliverables": _dedupe_strings(
                [
                    "Verified confirmed deliverables and handoff notes",
                    *(
                        [f"Production deployment of {project_name}"]
                        if infra_item.necessity == "required" else []
                    ),
                ]
            ),
            "duration_weeks_min": final_w_min,
            "duration_weeks_max": final_w_max,
            "dependencies": [f"M{len(drafts)}"],
            "acceptance_criteria": _dedupe_strings(
                [
                    *brief_acceptance_criteria,
                    "The client reviews the completed work against the confirmed scope.",
                ]
            ),
            "effort_weight": max(1, final_h_min + final_h_max),
            "related_requirement_ids": req_ids_all,
        }
    )

    # Normalize suggested payment allocations to sum strictly to 100.0
    total_weight = sum(d["effort_weight"] for d in drafts) or len(drafts)
    raw_pcts = [round((d["effort_weight"] / total_weight) * 100.0, 1) for d in drafts]
    diff = round(100.0 - sum(raw_pcts), 1)
    raw_pcts[-1] = round(max(0.0, raw_pcts[-1] + diff), 1)

    milestones: list[ProjectMilestone] = []
    for idx, (draft, pct) in enumerate(zip(drafts, raw_pcts, strict=True), start=1):
        milestone_id = f"M{idx}"
        milestones.append(
            ProjectMilestone(
                id=milestone_id,
                order=idx,
                name=draft["name"],
                description=draft["description"],
                tasks=draft["tasks"],
                deliverables=draft["deliverables"],
                duration_weeks_min=draft["duration_weeks_min"],
                duration_weeks_max=draft["duration_weeks_max"],
                dependencies=draft["dependencies"],
                acceptance_criteria=draft["acceptance_criteria"],
                suggested_payment_percentage=pct,
                related_requirement_ids=draft["related_requirement_ids"],
            )
        )

    total_w_min = round(sum(m.duration_weeks_min for m in milestones), 1)
    total_w_max = round(sum(m.duration_weeks_max for m in milestones), 1)
    critical_path = [f"{m.id}: {m.name}" for m in milestones]
    deliverables_summary = _dedupe_strings(
        d for m in milestones for d in m.deliverables
    )
    acceptance_summary = _dedupe_strings(
        ac for m in milestones for ac in m.acceptance_criteria
    )

    return TimelinePlan(
        provisional=provisional,
        total_duration_weeks_min=max(0.5, total_w_min),
        total_duration_weeks_max=max(0.5, total_w_max),
        milestones=milestones,
        critical_path=critical_path,
        deliverables_summary=deliverables_summary,
        acceptance_criteria_summary=acceptance_summary,
    )
