"""Service tests for composing the final brief response."""

import os
import sys
import unittest
from copy import deepcopy
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.services.brief_service import create_brief
from tests.auth_test_helpers import TEST_CLIENT


class TestCreateBrief(unittest.IsolatedAsyncioTestCase):
    async def test_ai_original_request_extra_is_overridden_without_duplicate_keyword(self) -> None:
        project_description = "The authoritative client project description."
        generated = {
            "original_request": "A model-supplied original request field.",
            "requirements": [],
            "deliverables": [],
            "clarification_questions": [],
            "brief": {
                "title": "Draft project brief",
                "overview": "A concise overview.",
                "scope": "The agreed scope.",
                "acceptance_criteria": [],
            },
        }

        with (
            patch(
                "app.services.brief_service.generate_brief",
                new=AsyncMock(return_value=generated),
            ),
            patch(
                "app.services.brief_service.validate_requirements",
                new=AsyncMock(return_value=[]),
            ),
            patch("app.services.brief_service.briefs_collection", return_value=None),
        ):
            response = await create_brief(project_description, TEST_CLIENT)

        self.assertEqual(response.original_request, project_description)
        self.assertTrue(response.brief_id.startswith("BR-"))
        self.assertEqual(response.requirements, [])
        self.assertEqual(response.brief.title, "Draft project brief")

    async def test_standalone_generated_brief_is_owned_in_storage_only(self) -> None:
        generated = {
            "requirements": [], "deliverables": [], "clarification_questions": [],
            "brief": {"title": "Draft", "overview": "Overview", "scope": "Scope", "acceptance_criteria": []},
        }
        stored = []
        collection = SimpleNamespace(insert_one=lambda doc: stored.append(deepcopy(doc)))
        with (
            patch("app.services.brief_service.generate_brief", new=AsyncMock(return_value=generated)),
            patch("app.services.brief_service.validate_requirements", new=AsyncMock(return_value=[])),
            patch("app.services.brief_service.briefs_collection", return_value=collection),
        ):
            response = await create_brief("A sufficiently detailed client request.", TEST_CLIENT)
        self.assertEqual(stored[0]["owner_id"], TEST_CLIENT.id)
        self.assertNotIn("owner_id", response.model_dump())


if __name__ == "__main__":
    unittest.main()
