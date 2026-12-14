"""Service-level coverage for the freelancer-first implementation plan workflow."""

import asyncio
from copy import deepcopy
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from app.schemas.auth_schema import AuthUser
from app.schemas.implementation_plan_schema import (
    ImplementationPlanApprovalRequest,
    ImplementationPlanFeedbackRequest,
)
from app.services import implementation_plan_service as service
from app.utils.exceptions import ConflictError, ForbiddenError, NotFoundError


class _Cursor:
    def __init__(self, documents):
        self.documents = documents

    def sort(self, keys):
        for field, direction in reversed(keys):
            self.documents.sort(key=lambda item: item.get(field), reverse=direction < 0)
        return self

    def limit(self, count):
        self.documents = self.documents[:count]
        return self

    def __iter__(self):
        return iter(self.documents)


class _PlansCollection:
    def __init__(self):
        self.documents = []

    def find(self, query):
        return _Cursor(
            [deepcopy(item) for item in self.documents if item.get("session_id") == query["session_id"]]
        )

    def insert_one(self, document):
        self.documents.append(deepcopy(document))

    def find_one_and_update(self, query, update, return_document=None):
        del return_document
        for document in self.documents:
            if all(document.get(key) == value for key, value in query.items()):
                document.update(deepcopy(update["$set"]))
                return deepcopy(document)
        return None


def _draft(summary):
    return {
        "summary": summary,
        "phases": [
            {
                "id": "PHASE-01",
                "order": 1,
                "name": "Build the project foundation",
                "objective": "Prepare the confirmed project scope for implementation.",
                "tasks": ["Set up the project workspace"],
                "deliverables": ["A configured project workspace"],
                "acceptance_criteria": ["The project workspace is ready for implementation."],
                "depends_on": [],
                "related_requirement_ids": ["REQ-001"],
            },
            {
                "id": "PHASE-02",
                "order": 2,
                "name": "Implement the confirmed project",
                "objective": "Deliver and verify the requirement confirmed by the client.",
                "tasks": ["Implement the confirmed requirement"],
                "deliverables": ["The confirmed project capability"],
                "acceptance_criteria": ["The confirmed capability works as specified."],
                "depends_on": ["PHASE-01"],
                "related_requirement_ids": ["REQ-001"],
            },
        ],
        "scope_change_requests": [],
    }


import pytest

from ai_engine.app.nodes.implementation_plan import _clean_str_list, _normalize_plan_output


def test_normalize_plan_output_handles_string_deliverable():
    """Bug C regression: _normalize_plan_output must coerce a bare string deliverable into a list."""
    raw_phases = [
        {
            "id": "PHASE-01",
            "order": 1,
            "name": "Scope Definition",
            "objective": "Define and document the confirmed project scope.",
            "tasks": ["Gather confirmed requirements"],
            "deliverables": "Signed scope deliverable package",  # bare string — the malformed input
            "acceptance_criteria": ["Scope document reviewed"],
            "depends_on": [],
            "related_requirement_ids": ["REQ-001"],
        },
        {
            "id": "PHASE-02",
            "order": 2,
            "name": "Implementation",
            "objective": "Implement the confirmed project scope requirements.",
            "tasks": ["Implement core features"],
            "deliverables": ["Working implementation"],
            "acceptance_criteria": ["All requirements met"],
            "depends_on": ["PHASE-01"],
            "related_requirement_ids": ["REQ-001"],
        },
    ]
    context = {
        "confirmed_requirements": [{"id": "REQ-001", "requirement": "Confirmed scope"}],
        "selected_answers": [],
    }
    result = _normalize_plan_output(
        {"summary": "Two-phase plan for scope work and delivery.", "phases": raw_phases}, context
    )
    assert len(result.phases) == 2
    deliverables = result.phases[0].deliverables
    assert isinstance(deliverables, list), "deliverables must be a list, not a string"
    assert len(deliverables) == 1
    assert len(deliverables[0]) >= 3


def test_clean_str_list_rejects_single_char_items():
    """Bug C regression: individual bullet characters must not pass the min_len=3 filter."""
    result = _clean_str_list(["•", "M", "o"], min_len=3, max_len=400, max_items=12, fallback=[])
    assert result == [], f"Expected empty list but got {result!r}"


def test_clean_str_list_accepts_bare_string():
    """Bug C regression: a bare string passed to _clean_str_list must be treated as a single item."""
    result = _clean_str_list("Milestone deliverable package", min_len=3, max_len=400, max_items=12, fallback=[])
    assert result == ["Milestone deliverable package"]


def test_client_freelancer_plan_review_revision_and_dual_approval():
    async def run_workflow():
        session_id = "project-1"
        client = AuthUser(
            id="client-1", full_name="Client", email="client@example.com", role="CLIENT", status="ACTIVE"
        )
        freelancer = AuthUser(
            id="freelancer-1", full_name="Freelancer", email="freelancer@example.com", role="FREELANCER", status="ACTIVE"
        )
        project = {"owner_id": client.id, "assigned_freelancer_ids": [freelancer.id]}
        session = SimpleNamespace(
            session_id=session_id,
            original_request="Build a client-confirmed project capability.",
        )
        material = {
            "confirmed_requirements": [{"id": "REQ-001", "requirement": "Confirmed capability"}],
            "unresolved_requirements": [],
            "unresolved_questions": [],
            "approved_brief": None,
            "current_feasibility": None,
            "provisional_reasons": [],
            "requirements_contract_version": "1.0",
            "session_revision": 1,
            "source_fingerprint": "source-v1",
            "source_brief_version": None,
            "source_feasibility_report_id": None,
        }
        plans = _PlansCollection()

        with (
            patch.object(service, "_load_project", return_value=(project, session)),
            patch.object(service, "_current_material", return_value=material),
            patch.object(service, "_active_assigned_freelancers", return_value=[freelancer.id]),
            patch.object(service, "implementation_plans_collection", return_value=plans),
            patch.object(
                service,
                "generate_implementation_plan",
                new=AsyncMock(side_effect=[_draft("Initial plan for confirmed scope."), _draft("Revised plan for confirmed scope.")]),
            ) as generate,
            patch.object(service, "_notify") as notify,
        ):
            with pytest.raises(ForbiddenError):
                await service.generate_initial_implementation_plan(session_id, client)

            first = await service.generate_initial_implementation_plan(session_id, freelancer)
            assert first.status == "freelancer_review"
            assert first.visible_to_client is True
            assert len(first.phases) == 2

            client_hidden = service.get_current_implementation_plan(session_id, client)
            assert client_hidden.visible_to_client is False
            assert client_hidden.phases == []

            with pytest.raises(ConflictError):
                service.approve_implementation_plan(
                    session_id, ImplementationPlanApprovalRequest(expected_version=1), client
                )

            awaiting_client = service.approve_implementation_plan(
                session_id, ImplementationPlanApprovalRequest(expected_version=1), freelancer
            )
            assert awaiting_client.status == "client_review"
            assert awaiting_client.freelancer_approved_at is not None
            assert len(service.get_current_implementation_plan(session_id, client).phases) == 2

            with pytest.raises(ForbiddenError):
                await service.request_implementation_plan_adjustment(
                    session_id,
                    ImplementationPlanFeedbackRequest(
                        expected_version=1,
                        feedback="Please clarify which confirmed capability is delivered first.",
                    ),
                    client,
                )

            revised = await service.request_implementation_plan_adjustment(
                session_id,
                ImplementationPlanFeedbackRequest(
                    expected_version=1,
                    feedback="Please clarify which confirmed capability is delivered first.",
                ),
                freelancer,
            )
            assert revised.version == 2
            assert revised.status == "freelancer_review"
            assert len(revised.phases) == 2
            assert generate.await_count == 2

            freelancer_reapproved = service.approve_implementation_plan(
                session_id, ImplementationPlanApprovalRequest(expected_version=2), freelancer
            )
            assert freelancer_reapproved.status == "client_review"

            approved = service.approve_implementation_plan(
                session_id, ImplementationPlanApprovalRequest(expected_version=2), client
            )
            assert approved.status == "approved"
            assert approved.freelancer_approved_at is not None
            assert approved.client_approved_at is not None
            assert len(plans.documents) == 2
            assert plans.documents[0]["status"] == "client_review"
            assert plans.documents[1]["status"] == "approved"
            assert notify.call_count == 3

            unauthorized = AuthUser(
                id="freelancer-2", full_name="Other", email="other@example.com", role="FREELANCER", status="ACTIVE"
            )
            with pytest.raises(NotFoundError):
                await service.request_implementation_plan_adjustment(
                    session_id,
                    ImplementationPlanFeedbackRequest(
                        expected_version=2,
                        feedback="Try to change a project I have not been assigned to.",
                    ),
                    unauthorized,
                )

    import pytest

    asyncio.run(run_workflow())
