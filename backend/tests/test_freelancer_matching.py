import os
import sys
import asyncio
from copy import deepcopy
from datetime import datetime, timezone
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.main import app
from app.schemas.auth_schema import FreelancerDiscoveryProfile
from app.schemas.profile_schema import ProjectRequirementExtraction
from app.security.authentication import current_user
from tests.auth_test_helpers import TEST_FREELANCER


class MemoryCollection:
    def __init__(self, docs):
        self.docs = [deepcopy(doc) for doc in docs]

    def find(self, query, projection=None):
        def matches(doc):
            for key, value in query.items():
                if isinstance(value, dict) and "$ne" in value:
                    if doc.get(key) == value["$ne"]:
                        return False
                elif doc.get(key) != value:
                    return False
            return True
        return [deepcopy(doc) for doc in self.docs if matches(doc)]


def _candidate(user_id="f1", name="Asha Dev", **fields):
    data = {
        "id": user_id,
        "full_name": name,
        "primary_domains": ["Healthcare"],
        "skills": ["React", "API design"],
        "technologies_and_tools": ["TypeScript", "PostgreSQL"],
        "years_of_experience": 6,
        "portfolio_preview": [{
            "title": "Clinic portal", "description": "Patient and appointment portal", "domain": "Healthcare",
            "technologies": ["React", "PostgreSQL"], "project_url": None,
            "role_and_contribution": "Frontend and API implementation",
        }],
    }
    data.update(fields)
    return FreelancerDiscoveryProfile(**data)


def test_directory_filters_profile_fields_paginates_and_omits_private_data(monkeypatch):
    users = MemoryCollection([
        {"_id": "f1", "full_name": "Asha Dev", "role": "FREELANCER", "status": "ACTIVE", "created_at": datetime(2024, 5, 1, tzinfo=timezone.utc), "email": "private@example.com", "password_hash": "secret"},
        {"_id": "f2", "full_name": "Inactive Dev", "role": "FREELANCER", "status": "ACTIVE"},
        {"_id": "c1", "full_name": "Client", "role": "CLIENT", "status": "ACTIVE"},
    ])
    profiles = MemoryCollection([
        {"user_id": "f1", "availability_status": "ACTIVE", "primary_domains": ["Healthcare"],
         "skills": ["React", "API design"], "technologies_and_tools": ["TypeScript", "PostgreSQL"],
         "years_of_experience": 6, "portfolio": [{"title": "Clinic portal", "description": "Patient clinic app",
         "domain": "Healthcare", "technologies": ["React"], "project_url": "https://example.test",
         "role_and_contribution": "Built UI"}], "preferred_budget_range": "private field"},
        {"user_id": "f2", "availability_status": "INACTIVE", "skills": ["React"]},
    ])
    monkeypatch.setattr("app.services.freelancer_directory_service.users_collection", lambda: users)
    monkeypatch.setattr("app.services.freelancer_directory_service.freelancer_profiles_collection", lambda: profiles)
    from app.services.freelancer_directory_service import list_active_freelancers

    result = list_active_freelancers(domain="healthcare", skills="React,API design", technologies="TypeScript", min_experience=5, offset=0, limit=1)
    assert result.total == 1
    assert result.items[0].id == "f1"
    assert result.items[0].portfolio_preview[0].title == "Clinic portal"
    assert result.items[0].joined_at == datetime(2024, 5, 1, tzinfo=timezone.utc)
    assert "email" not in result.items[0].model_dump()
    assert "password_hash" not in result.items[0].model_dump()
    assert "preferred_budget_range" not in result.items[0].model_dump()
    assert list_active_freelancers(domain="E-commerce").total == 0
    assert list_active_freelancers(max_experience=3).total == 0
    assert list_active_freelancers(offset=1, limit=1, domain="Healthcare").items == []


def test_recommendation_candidate_source_excludes_inactive_freelancers(monkeypatch):
    users = MemoryCollection([
        {"_id": "active", "full_name": "Active", "role": "FREELANCER", "status": "ACTIVE"},
        {"_id": "inactive", "full_name": "Inactive", "role": "FREELANCER", "status": "ACTIVE"},
    ])
    profiles = MemoryCollection([
        {"user_id": "active", "availability_status": "ACTIVE", "skills": ["React"]},
        {"user_id": "inactive", "availability_status": "INACTIVE", "skills": ["React"]},
    ])
    monkeypatch.setattr("app.services.freelancer_directory_service.users_collection", lambda: users)
    monkeypatch.setattr("app.services.freelancer_directory_service.freelancer_profiles_collection", lambda: profiles)
    from app.services.freelancer_directory_service import active_freelancer_candidates

    assert [candidate.id for candidate in active_freelancer_candidates()] == ["active"]


def test_matching_explains_stated_skills_and_marks_suggestions_separately(monkeypatch):
    import app.services.freelancer_matching_service as matching

    candidate = _candidate()
    monkeypatch.setattr(matching, "active_freelancer_candidates", lambda: [candidate])

    class Model:
        async def ainvoke(self, prompt):
            assert "Do not turn a suggestion" in prompt
            return ProjectRequirementExtraction(
                project_domain="Healthcare",
                explicit_skills=["React"],
                explicit_technologies=["PostgreSQL"],
                suggested_technologies=["TypeScript"],
            )

    monkeypatch.setattr(matching, "structured_model", lambda _schema: Model())
    result = asyncio.run(matching.recommend_freelancers(
        matching.FreelancerRecommendationRequest(project_description="Build a clinic project with stated React skills.")
    ))
    assert result.extraction_method == "gemini"
    assert result.requirements.explicit_skills == ["React"]
    assert "Skills match stated needs: react." in result.recommendations[0].reasons
    assert "Potential experience with AI-suggested technologies: typescript." in result.recommendations[0].reasons
    assert "match_percentage" not in result.recommendations[0].model_dump()


def test_gemini_failure_uses_deterministic_profile_term_fallback(monkeypatch):
    import app.services.freelancer_matching_service as matching

    monkeypatch.setattr(matching, "active_freelancer_candidates", lambda: [_candidate()])

    class FailedModel:
        async def ainvoke(self, _prompt):
            raise RuntimeError("provider unavailable")

    monkeypatch.setattr(matching, "structured_model", lambda _schema: FailedModel())
    result = asyncio.run(matching.recommend_freelancers(
        matching.FreelancerRecommendationRequest(project_description="Build a Healthcare app using React and PostgreSQL for clinics.")
    ))
    assert result.extraction_method == "deterministic_fallback"
    assert result.requirements.project_domain == "Healthcare"
    assert result.requirements.explicit_skills == []
    assert result.requirements.explicit_technologies == ["PostgreSQL", "React"]
    assert result.requirements.suggested_skills == []
    assert result.requirements.suggested_technologies == []
    assert "provider unavailable" not in result.model_dump_json()
    assert result.recommendations
    assert result.recommendations


def test_matching_uses_documented_evidence_points_without_returning_score():
    from app.services.freelancer_matching_service import _matches

    candidate = _candidate()
    requirements = ProjectRequirementExtraction(
        project_domain="Healthcare",
        explicit_skills=["React", "API design"],
        explicit_technologies=["PostgreSQL"],
        suggested_technologies=["TypeScript"],
        project_type=None,
        minimum_years_experience=5,
    )
    score, reasons = _matches(candidate, requirements)
    # 3 domain + 2 portfolio domain + 2*2 explicit skills + 2 explicit technology + 1 suggested tech + 1 experience.
    assert score == 13
    assert any("Portfolio demonstrates" in reason for reason in reasons)


def test_recommendations_prioritize_project_relevant_portfolio_preview():
    from app.services.freelancer_matching_service import _relevant_portfolio

    candidate = _candidate(portfolio_preview=[
        {"title": "First unrelated", "description": "Other work", "domain": "Retail",
         "technologies": ["PHP"], "project_url": None, "role_and_contribution": "Maintained shop"},
        {"title": "Clinic app", "description": "Care project", "domain": "Healthcare",
         "technologies": ["React"], "project_url": None, "role_and_contribution": "Built app"},
    ])
    requirements = ProjectRequirementExtraction(project_domain="Healthcare", explicit_technologies=["React"])
    result = _relevant_portfolio(candidate, requirements)
    assert result.portfolio_preview[0].title == "Clinic app"


def test_recommendations_use_project_ratings_to_break_fit_ties(monkeypatch):
    import app.services.freelancer_matching_service as matching

    candidates = [
        _candidate("individual", "Asha"),
        _candidate("team-lead", "Zoya", team={"name": "Web Studio", "size": 4}),
        _candidate("unmatched", "Adi", primary_domains=[], skills=[], technologies_and_tools=[], portfolio_preview=[]),
    ]

    async def extract(_):
        return ProjectRequirementExtraction(explicit_skills=["React"])

    def ratings(ids):
        assert set(ids) == {"individual", "team-lead"}
        return {"team-lead": {"rating_average": 4.5, "rating_count": 2}}

    monkeypatch.setattr(matching, "active_freelancer_candidates", lambda: candidates)
    monkeypatch.setattr(matching, "_extract_requirements", extract)
    monkeypatch.setattr(matching, "freelancer_rating_summaries", ratings)
    result = asyncio.run(matching.recommend_freelancers(
        matching.FreelancerRecommendationRequest(project_description="Build a web application using React.")
    ))
    assert [item.freelancer.id for item in result.recommendations] == ["team-lead", "individual"]
    assert result.recommendations[0].freelancer.team.name == "Web Studio"
    assert result.recommendations[0].freelancer.rating_count == 2


def test_recommendation_endpoint_rejects_unauthenticated_and_freelancer(monkeypatch):
    with TestClient(app, raise_server_exceptions=False) as client:
        assert client.post("/api/v1/freelancers/recommendations", json={"project_description": "A sufficiently long project description."}).status_code == 401
        app.dependency_overrides[current_user] = lambda: TEST_FREELANCER
        try:
            response = client.post("/api/v1/freelancers/recommendations", json={"project_description": "A sufficiently long project description."})
            assert response.status_code == 403
        finally:
            app.dependency_overrides.pop(current_user, None)

