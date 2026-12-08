# BriefReady — Agent 1 to Agent 2 Requirements Output Contract (`v1.0`)

## Endpoint
`GET /api/v1/clarification-sessions/{session_id}/requirements-contract`

Authorization: Uses `require_project_read_access` (project-owning `CLIENT`, assigned `FREELANCER`, or `ADMIN`). Never returns internal MongoDB fields (`owner_id`, `_source_evidence_support`, `assigned_freelancer_ids`, `authorization_revision`).

## Schema (`RequirementsOutputContract`)
Located in `backend/app/schemas/clarification_session_schema.py`:

- `contract_version`: `"1.0"`
- `session_id`: Project / clarification session UUID string.
- `original_request`: Verbatim, immutable client project description.
- `session_status`: `"in_progress"` or `"complete"`.
- `session_revision`: Monotonically incremented integer whenever clarification answers mutate.
- `confirmed_requirements`: All active requirements currently classified as `"confirmed"` (whether sourced from verified `original_request` quotes or explicit `client_answer` decisions).
- `unclear_requirements`: Active requirements classified as `"unclear"` with ambiguity reasons and original quotations (if present).
- `missing_requirements`: Active requirements/decisions classified as `"missing"` (not confirmed).
- `client_approved_decisions`: Subset of `confirmed_requirements` where `information_source == "client_answer"`.
- `explicit_constraints`: Active confirmed items backed by verifiable evidence (`source_quote` + verified evidence, or explicit `client_answer`).
- `unresolved_questions`: Active `SessionQuestion` objects that remain unanswered (`answer is None`), distinguishing required vs optional (`skipped`) open questions.
- `project_scope_and_deliverables` (`RequirementsContractScope`):
  - Populated from the linked generated brief (`generated_brief_id`) when present: `brief_id`, `brief_version`, `draft_status`, `title`, `overview`, `scope`, `deliverables`, `out_of_scope`, `acceptance_criteria`, `non_functional_requirements`, `technical_requirements`, `dependencies`, and `assumptions` (kept explicitly distinct from `confirmed_requirements`).

## Guarantees for Agent 2 (Feasibility, Cost Estimation, Milestone Planning)
1. **No AI fabrication**: `confirmed_requirements` and `client_approved_decisions` never contain unapproved AI suggestions or assumptions.
2. **Staleness comparison**: Agent 2 can compare `session_revision` and `brief_version` to determine whether downstream feasibility, pricing, or milestone plans are stale.
3. **Clear boundary**: Non-confirmed context stays strictly separated inside `unclear_requirements`, `missing_requirements`, `unresolved_questions`, and `project_scope_and_deliverables.assumptions`.
