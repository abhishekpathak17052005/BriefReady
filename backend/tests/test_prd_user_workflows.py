"""Grounded user-role and workflow schema/service tests."""

import os
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.schemas.clarification_brief_schema import BriefUserRole
from app.services.prd_workflow_service import _supports_statement, normalize_generated_user_roles, reconcile_client_user_roles
from ai_engine.app.schemas import ClarificationUserRolesDraft


REQUEST_QUOTE = "Residents can report maintenance issues and the society committee can manage them."


def source_requirements():
    return [
        {
            "id": "REQ-001",
            "requirement": "Residents report maintenance issues and the society committee manages them.",
            "status": "confirmed",
            "information_source": "original_request",
            "source_quote": REQUEST_QUOTE,
            "evidence": {"verified": True, "method": "exact_substring"},
        },
        {
            "id": "DEC-001",
            "requirement": "How a resident attaches a photo to a maintenance report.",
            "status": "unclear",
            "information_source": "none",
            "source_quote": None,
            "evidence": None,
        },
    ]


def society_roles():
    quote_ref = [{"requirement_id": "REQ-001", "excerpt": REQUEST_QUOTE}]
    return [
        {
            "name": "Resident",
            "description": {"text": "A resident reports a maintenance issue.", "evidence": quote_ref},
            "responsibilities": [],
            "permissions": [],
            "actions": [{"text": "Report a maintenance issue.", "evidence": quote_ref}],
            "relevant_features": [],
            "evidence": quote_ref,
            "workflows": [
                {
                    "title": "Report a maintenance issue",
                    "goal": {"text": "Report a maintenance issue.", "evidence": quote_ref},
                    "steps": [
                        {"action": {"text": "The resident reports a maintenance issue.", "evidence": quote_ref}},
                        {"action": {"text": "Attach a photo to the report.", "evidence": []}},
                    ],
                    "expected_outcome": {"text": "The maintenance issue is reported.", "evidence": quote_ref},
                    "open_questions": [
                        {
                            "decision": "Photo attachment",
                            "question": "Should residents attach photos to an issue report?",
                            "related_requirement_id": "DEC-001",
                        }
                    ],
                }
            ],
        },
        {
            "name": "Society Committee",
            "description": {"text": "The society committee manages reported maintenance issues.", "evidence": quote_ref},
            "evidence": quote_ref,
            "workflows": [],
        },
    ]


class TestPrdUserWorkflowGrounding(unittest.TestCase):
    def test_negation_and_permission_polarity_changes_are_not_supported(self):
        self.assertFalse(_supports_statement("Residents must delete requests.", "Residents must not delete requests."))
        self.assertFalse(_supports_statement("Residents can approve requests.", "Residents cannot approve requests."))

    def test_permission_cannot_be_transferred_between_roles(self):
        evidence = "Administrators can delete requests. Residents can view requests."
        self.assertFalse(_supports_statement("Residents can delete requests.", evidence))

    def test_compound_statement_requires_each_action(self):
        self.assertFalse(_supports_statement("Residents can view and delete requests.", "Residents can view requests."))

    def test_changed_numeric_limit_is_not_supported(self):
        self.assertFalse(_supports_statement("Upload files up to 10 MB.", "Upload files up to 5 MB."))

    def test_unconditional_statement_cannot_drop_condition(self):
        self.assertFalse(_supports_statement("Residents can pay fees.", "Residents can pay fees only after approval."))

    def test_exact_meaning_preserving_statement_remains_supported(self):
        self.assertTrue(_supports_statement("Residents can view requests.", "Residents can view requests."))

    def test_ai_prd_schema_keeps_nested_workflow_arrays_unbounded_for_gemini(self):
        schema = ClarificationUserRolesDraft.model_json_schema()
        definitions = schema["$defs"]
        self.assertNotIn("maxItems", schema["properties"]["user_roles"])
        bounded_nested_arrays = (
            ("UserRoleDraft", "workflows"),
            ("UserWorkflowDraft", "steps"),
            ("UserWorkflowDraft", "open_questions"),
            ("WorkflowContentDraft", "evidence"),
        )

        for definition_name, field_name in bounded_nested_arrays:
            with self.subTest(definition=definition_name, field=field_name):
                field_schema = definitions[definition_name]["properties"][field_name]
                self.assertNotIn("maxItems", field_schema)

    def test_society_roles_and_workflow_are_grounded_and_open_details_stay_unresolved(self):
        roles = normalize_generated_user_roles(
            society_roles(),
            source_requirements(),
            [{"id": "Q-001", "requirement_id": "DEC-001"}],
        )

        self.assertEqual([role["name"] for role in roles], ["Resident", "Society Committee"])
        self.assertEqual(roles[0]["source_status"], "confirmed")
        self.assertEqual(roles[0]["workflows"][0]["grounding_status"], "partially_supported")
        workflow = roles[0]["workflows"][0]
        self.assertEqual(workflow["steps"][0]["action"]["support_status"], "supported")
        self.assertEqual(workflow["steps"][1]["action"]["support_status"], "suggested")
        self.assertEqual(workflow["open_questions"][0]["status"], "unresolved")
        self.assertEqual(workflow["open_questions"][0]["related_requirement_id"], "DEC-001")
        self.assertEqual(workflow["open_questions"][0]["question_id"], "Q-001")
        self.assertEqual(workflow["steps"][0]["action"]["evidence"][0]["excerpt"], REQUEST_QUOTE)

    def test_unconfirmed_or_unverified_requirement_cannot_support_role_content(self):
        roles = society_roles()
        roles[0]["workflows"][0]["steps"][0]["action"]["evidence"] = [
            {"requirement_id": "DEC-001", "excerpt": "Residents can report maintenance issues."},
            {"requirement_id": "REQ-999", "excerpt": "Residents can report maintenance issues."},
        ]
        requirements = source_requirements()
        requirements[0]["evidence"]["verified"] = False
        normalized = normalize_generated_user_roles(roles, requirements, [])
        self.assertEqual(normalized[0]["source_status"], "suggested")
        statement = normalized[0]["workflows"][0]["steps"][0]["action"]
        self.assertEqual(statement["support_status"], "suggested")
        self.assertEqual(statement["evidence"], [])

    def test_compound_workflow_step_needs_evidence_for_each_specific_detail(self):
        role = society_roles()[:1]
        role[0]["workflows"][0]["steps"] = [
            {
                "action": {
                    "text": "Report maintenance issue with title and description",
                    "evidence": [
                        {"requirement_id": "REQ-001", "excerpt": REQUEST_QUOTE},
                        {"requirement_id": "DEC-002", "excerpt": "Title and description only"},
                    ],
                }
            }
        ]
        requirements = source_requirements() + [
            {
                "id": "DEC-002",
                "requirement": "Reporting details",
                "status": "confirmed",
                "information_source": "client_answer",
                "client_answer": "Title and description only",
            }
        ]

        supported = normalize_generated_user_roles(role, requirements, [])[0]["workflows"][0]["steps"][0]["action"]
        self.assertEqual(supported["support_status"], "supported")
        self.assertEqual(len(supported["evidence"]), 2)

        role[0]["workflows"][0]["steps"][0]["action"]["evidence"] = [
            {"requirement_id": "DEC-002", "excerpt": "Title and description only"},
        ]
        partially_cited = normalize_generated_user_roles(role, requirements, [])[0]["workflows"][0]["steps"][0]["action"]
        self.assertEqual(partially_cited["support_status"], "suggested")

    def test_duplicate_roles_and_workflows_are_removed_deterministically(self):
        roles = society_roles()
        roles.append(dict(roles[0]))
        roles[0]["workflows"].append(dict(roles[0]["workflows"][0]))
        normalized = normalize_generated_user_roles(roles, source_requirements(), [])
        self.assertEqual(len(normalized), 2)
        self.assertEqual(len(normalized[0]["workflows"]), 1)

    def test_insufficient_workflow_information_keeps_only_the_supported_role(self):
        draft = society_roles()[:1]
        draft[0]["workflows"] = []
        normalized = normalize_generated_user_roles(draft, source_requirements(), [])
        self.assertEqual(len(normalized), 1)
        self.assertEqual(normalized[0]["source_status"], "confirmed")
        self.assertEqual(normalized[0]["workflows"], [])

    def test_client_edits_clear_old_evidence_but_unchanged_statements_keep_it(self):
        original = normalize_generated_user_roles(society_roles()[:1], source_requirements(), [])
        role = BriefUserRole.model_validate(original[0])
        workflow = role.workflows[0]
        edited_workflow = workflow.model_copy(update={
            "steps": [
                workflow.steps[0].model_copy(update={
                    "action": workflow.steps[0].action.model_copy(update={"text": "Resident uploads a photo."}),
                }),
                workflow.steps[1],
            ]
        })
        edited_role = role.model_copy(update={"workflows": [edited_workflow]})
        saved = reconcile_client_user_roles([edited_role], original)[0]
        first_action = saved["workflows"][0]["steps"][0]["action"]
        unchanged_action = saved["workflows"][0]["steps"][1]["action"]
        self.assertEqual(first_action["provenance"], "client_edited")
        self.assertEqual(first_action["evidence"], [])
        self.assertEqual(first_action["support_status"], "client_edited")
        self.assertEqual(unchanged_action["evidence"], [])
        self.assertEqual(saved["provenance"], "client_edited")

    def test_schema_rejects_mismatched_workflow_actor(self):
        role = normalize_generated_user_roles(society_roles()[:1], source_requirements(), [])[0]
        role["workflows"][0]["actor_role_id"] = "different-role"
        with self.assertRaises(ValueError):
            BriefUserRole.model_validate(role)

    def test_structured_output_uses_the_existing_typed_gemini_fallback(self):
        from ai_engine.app.llm import gemini

        class FakeChain:
            def __init__(self):
                self.retry_options = None
                self.fallbacks = None

            def with_retry(self, **kwargs):
                self.retry_options = kwargs
                return self

            def with_fallbacks(self, fallbacks):
                self.fallbacks = fallbacks
                return self

        class FakeModel:
            def __init__(self):
                self.schemas = []
                self.chain = FakeChain()

            def with_structured_output(self, schema):
                self.schemas.append(schema)
                return self.chain

        primary_model, fallback_model = FakeModel(), FakeModel()
        settings = type("Settings", (), {"gemini_model": "primary-model"})()
        with (
            patch.object(gemini, "get_gemini_model", return_value=primary_model),
            patch.object(gemini, "_build_gemini_model", return_value=fallback_model),
            patch.object(gemini, "get_ai_settings", return_value=settings),
        ):
            runnable = gemini.structured_model(BriefUserRole)

        self.assertIs(runnable, primary_model.chain)
        self.assertEqual(primary_model.schemas, [BriefUserRole])
        self.assertEqual(fallback_model.schemas, [BriefUserRole])
        self.assertEqual(len(runnable.fallbacks), 1)
        self.assertIs(runnable.fallbacks[0], fallback_model.chain)
        self.assertEqual(runnable.retry_options["stop_after_attempt"], 2)


if __name__ == "__main__":
    unittest.main()
