import asyncio
import logging
import re

from ai_engine.app.llm.gemini import structured_model
from app.schemas.auth_schema import FreelancerDiscoveryProfile
from app.schemas.profile_schema import (
    FreelancerRecommendation,
    FreelancerRecommendationRequest,
    FreelancerRecommendationResponse,
    ProjectRequirementExtraction,
)
from app.services.freelancer_directory_service import active_freelancer_candidates, freelancer_rating_summaries

logger = logging.getLogger("briefready")


def _as_key_set(values: list[str]) -> set[str]:
    return {value.strip().casefold() for value in values if value.strip()}


def _deterministic_extraction(description: str, candidates: list[FreelancerDiscoveryProfile]) -> ProjectRequirementExtraction:
    """Fallback recognizes literal profile terms in user text; it does not infer confirmed requirements."""
    text = description.casefold()
    all_domains: set[str] = set()
    all_skills: set[str] = set()
    all_technologies: set[str] = set()
    all_types: set[str] = set()
    for candidate in candidates:
        all_domains.update(candidate.primary_domains + candidate.secondary_domains)
        all_skills.update(candidate.skills)
        all_technologies.update(candidate.technologies_and_tools)
        all_technologies.update(
            technology
            for project in candidate.portfolio_preview
            for technology in project.technologies
        )
        all_types.update(candidate.preferred_project_types)
    mentioned = lambda value: bool(re.search(r"(?<!\w)" + re.escape(value.casefold()) + r"(?!\w)", text))
    domains = sorted((item for item in all_domains if mentioned(item)), key=str.casefold)
    technologies = sorted((item for item in all_technologies if mentioned(item)), key=str.casefold)
    technology_keys = _as_key_set(technologies)
    skills = sorted((item for item in all_skills if mentioned(item) and item.casefold() not in technology_keys), key=str.casefold)
    project_types = sorted((item for item in all_types if mentioned(item)), key=str.casefold)
    return ProjectRequirementExtraction(
        project_domain=domains[0] if domains else None,
        explicit_skills=skills[:20],
        explicit_technologies=technologies[:20],
        project_type=project_types[0] if project_types else None,
    )


async def _extract_requirements(description: str):
    prompt = f"""Extract project discovery hints from the client description below.
Only put a skill or technology in explicit_* when the client directly names it. Do not turn a suggestion, assumption, or common implementation choice into an explicit requirement.
Put plausible but unstated skills/technologies only in suggested_*; these are advisory matching hints and are not confirmed requirements.
Use null when domain, type, or minimum years of experience is not clearly stated. Complexity indicators must be grounded in words from the description.
Return only the requested schema.

Client description:
{description}"""
    result = await structured_model(ProjectRequirementExtraction).ainvoke(prompt)
    if isinstance(result, ProjectRequirementExtraction):
        return result
    return ProjectRequirementExtraction.model_validate(result)


def _matches(candidate: FreelancerDiscoveryProfile, requirements: ProjectRequirementExtraction):
    reasons: list[str] = []
    score = 0
    candidate_domains = _as_key_set(candidate.primary_domains + candidate.secondary_domains)
    if requirements.project_domain and requirements.project_domain.casefold() in candidate_domains:
        reasons.append(f"Domain experience in {requirements.project_domain}.")
        score += 3
    elif requirements.project_domain and any(
        requirements.project_domain.casefold() in project.domain.casefold()
        for project in candidate.portfolio_preview
    ):
        reasons.append(f"Portfolio includes a {requirements.project_domain} project.")
        score += 2

    skills = _as_key_set(candidate.skills)
    explicit_skills = sorted(skills & _as_key_set(requirements.explicit_skills))
    if explicit_skills:
        reasons.append("Skills match stated needs: " + ", ".join(explicit_skills[:4]) + ".")
        score += 2 * len(explicit_skills)
    suggested_skills = sorted(skills & _as_key_set(requirements.suggested_skills))
    if suggested_skills:
        reasons.append("Additional possible fit for AI-suggested skills: " + ", ".join(suggested_skills[:3]) + ".")
        score += len(suggested_skills)

    technologies = _as_key_set(candidate.technologies_and_tools)
    portfolio_technologies = {
        str(value).casefold()
        for project in candidate.portfolio_preview
        for value in project.technologies
    }
    explicit_tech = sorted((technologies | portfolio_technologies) & _as_key_set(requirements.explicit_technologies))
    if explicit_tech:
        reasons.append("Experience with stated technologies: " + ", ".join(explicit_tech[:4]) + ".")
        score += 2 * len(explicit_tech)
    suggested_tech = sorted((technologies | portfolio_technologies) & _as_key_set(requirements.suggested_technologies))
    if suggested_tech:
        reasons.append("Potential experience with AI-suggested technologies: " + ", ".join(suggested_tech[:3]) + ".")
        score += len(suggested_tech)

    portfolio_domains = {
        project.domain.casefold() for project in candidate.portfolio_preview
    }
    if requirements.project_domain and requirements.project_domain.casefold() in portfolio_domains and not any(
        reason.startswith("Portfolio includes") for reason in reasons
    ):
        reasons.append(f"Portfolio demonstrates work in {requirements.project_domain}.")
        score += 2
    if requirements.project_type and requirements.project_type.casefold() in _as_key_set(candidate.preferred_project_types):
        reasons.append(f"Profile preferences include {requirements.project_type} projects.")
        score += 1
    if requirements.minimum_years_experience is not None and candidate.years_of_experience is not None:
        if candidate.years_of_experience >= requirements.minimum_years_experience:
            reasons.append(f"Meets the stated minimum of {requirements.minimum_years_experience} years of experience.")
            score += 1
        else:
            reasons.append(
                f"Profile reports {candidate.years_of_experience} years, below the stated minimum of {requirements.minimum_years_experience}."
            )
            score -= 2
    return score, reasons


def _relevant_portfolio(candidate: FreelancerDiscoveryProfile, requirements: ProjectRequirementExtraction):
    domain = (requirements.project_domain or "").casefold()
    technology_terms = _as_key_set(requirements.explicit_technologies + requirements.suggested_technologies)

    def relevance(project):
        score = 2 if domain and domain in project.domain.casefold() else 0
        score += sum(1 for tech in project.technologies if tech.casefold() in technology_terms)
        text = (project.title + " " + project.description + " " + project.role_and_contribution).casefold()
        score += sum(1 for skill in requirements.explicit_skills if skill.casefold() in text)
        return score

    ordered = sorted(candidate.portfolio_preview, key=lambda item: (-relevance(item), item.title.casefold()))
    return candidate.model_copy(update={"portfolio_preview": ordered[:3]})


async def recommend_freelancers(payload: FreelancerRecommendationRequest) -> FreelancerRecommendationResponse:
    candidates = active_freelancer_candidates()
    method = "gemini"
    try:
        requirements = await asyncio.wait_for(_extract_requirements(payload.project_description), timeout=15)
    except Exception as exc:
        logger.warning("Freelancer project requirement extraction fell back: %s", type(exc).__name__)
        method = "deterministic_fallback"
        requirements = _deterministic_extraction(payload.project_description, candidates)

    ranked = []
    for candidate in candidates:
        score, reasons = _matches(candidate, requirements)
        if score > 0:
            ranked.append((score, candidate, reasons))
    ratings = freelancer_rating_summaries([candidate.id for _, candidate, _ in ranked])
    ranked.sort(key=lambda item: (
        -item[0],
        -ratings.get(item[1].id, {}).get("rating_average", 0),
        -ratings.get(item[1].id, {}).get("rating_count", 0),
        item[1].full_name.casefold(),
        item[1].id,
    ))
    return FreelancerRecommendationResponse(
        requirements=requirements,
        extraction_method=method,
        recommendations=[
            FreelancerRecommendation(
                freelancer=_relevant_portfolio(candidate, requirements).model_copy(update=ratings.get(candidate.id, {})),
                reasons=reasons[:8],
            )
            for _, candidate, reasons in ranked[:20]
        ],
    )
