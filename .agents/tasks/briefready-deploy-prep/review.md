# Three-commit production-readiness pass: AES-GCM AAD expansion, string coercion, async timeline, frontend stabilization

Three commits tighten BriefReady for production in four areas: a data-loss-class decryption bug (AES-GCM AAD mismatch that surfaced as 503s on the chat and messages endpoints), a string coercion gap in the AI plan normalizer, a broken async boundary in timeline generation, and a set of frontend lifecycle fixes that stopped extra re-fetches and exposed per-section errors. The backend changes are covered by four new regression tests added to the existing pytest suite (424 passing). The frontend build is TypeScript-clean.

**Watch for:** The AAD expansion in `decrypt_brief_document` creates a fail-open degradation path under two specific key configurations (confirmed). The `asyncio.run()` call in the synchronous `_backfill_executed_agreements_for_actor` path will raise `RuntimeError` if it is ever reached from inside an async context (confirmed). The focus-refetch debounce creates a local `lastFetchedRef` inside the effect closure, so the ref does not survive cleanup and re-creation across effect re-runs (confirmed).

**Verdict**: NEEDS_CHANGES

---

## High-level view

The AAD expansion in `decrypt_brief_document` now builds a three-candidate set from `brief_id`, `clarification_session_id`, and the empty-string legacy format. This correctly handles the documented production case where a brief was written with `brief_id` as the primary AAD but later decrypted when `clarification_session_id` was populated. The tradeoff is that the empty-string candidate (`""`) remains in the set unconditionally, so a document encrypted with `aad=""` will always decrypt regardless of which identifier is present on the document — that is correct legacy behavior, but it means authentication is effectively bypassed for any document that was encrypted with the empty-string AAD (expected for older documents, a gap to track if any new documents are written without specifying one of the identifier fields).

The `_clean_str_list` string coercion wraps a bare `str` in a list at the entry point of the function, before the `for raw in values or []` loop. Without it, iterating a string yields individual characters, all of which fail the `min_len=3` check and fall through to the fallback, silently replacing a valid one-item deliverable with a generic placeholder. The `GeminiImplementationPhaseDraft` schema-level `@field_validator` provides a second layer before Pydantic list parsing; both layers are needed because `_normalize_plan_output` can receive either a Pydantic model (via `.model_dump()`) or a raw dict.

The timeline generation function was previously `def` with a `try: loop = asyncio.get_running_loop()` block that was always entered from inside FastAPI's event loop, causing it to silently fall through to a mock-or-fallback path instead of invoking Gemini. Converting it to `async def` and replacing the `loop` probe with direct `await asyncio.wait_for(...)` fixes the production failure. All FastAPI route handlers and direct service callers that were `def` are updated to `async def`. The two synchronous callers — `_backfill_executed_agreements_for_actor` and the test helper in `test_freelancer_timeline_and_encryption.py` — wrap the call with `asyncio.run()`. The test usage is correct. The backfill usage carries a nesting risk.

The frontend dep-array fix correctly removes `session?.revision` from the brief/feasibility `useEffect`. The ref-based dedup (`hasFetchedRef` + `lastFetchedBriefIdRef`) is component-scoped and survives dep re-evaluations — but the focus-debounce ref (`lastFetchedRef`) is declared inside the focus effect body, so it reinitializes on every effect teardown/re-run, defeating the 60-second debounce after a navigation that changes `session_id`. The `AbortController` wired to `getClarificationSession` in the first effect is not extended to the parallel `getClarificationBrief` and `getSessionFeasibility` calls in the second effect, leaving those in-flight requests uncancellable on unmount.

---

<details>
<summary>Issues (4)</summary>

1. **AAD empty-string candidate stays in alternate set** — Any document encrypted with `aad=""` will always authenticate regardless of `brief_id` or `session_id` on the document. New documents should not be written with empty-string AADs; a log-on-empty-aad-decrypt warning would surface if that invariant is ever broken. No code change required unless the team wants a strict mode, but it should be tracked.

2. **`asyncio.run()` in `_backfill_executed_agreements_for_actor`** — This synchronous function calls `asyncio.run(activate_executed_agreement_resilient(...))`. If the FastAPI event loop adds a synchronous codepath that reaches `list_project_progress` (which calls `_backfill_executed_agreements_for_actor`) from inside an async context in the future, Python will raise `RuntimeError: This event loop is already running`. The function is currently called from `list_project_progress`, which is itself `def` (synchronous), so this is not broken today — but the entire call chain must stay synchronous or the `asyncio.run()` must be replaced with a background task. Add a comment documenting this invariant to prevent a future async refactor from silently breaking it.

3. **Focus-refetch `lastFetchedRef` reinitializes on effect cleanup** — In the focus/visibilitychange `useEffect`, `lastFetchedRef` is declared inside the effect body: `const lastFetchedRef = { current: 0 }`. Every time the effect is cleaned up and re-run (when `session?.session_id` or `user?.role` changes), the ref resets to 0, allowing an immediate refetch on the next focus event. For the common case this is harmless, but a user who quickly navigates away and returns to the same session would not get the 60-second debounce after the effect restarts. Move `lastFetchedRef` to component scope (alongside `hasFetchedRef`) to persist across effect cycles.

4. **`getClarificationBrief` signal not propagated to the brief/feasibility `useEffect`** — The first `useEffect` creates an `AbortController` and passes `controller.signal` to `getClarificationSession`. The second `useEffect` (brief + feasibility) uses `Promise.allSettled` with `getClarificationBrief(session.session_id)` and `getSessionFeasibility(session.session_id)` but passes no signal. If the component unmounts while the parallel fetches are in flight, the requests run to completion and the `.then()` callback is guarded by `if (!active) return`, but the in-flight requests are not cancelled. For `getClarificationBrief` and `getSessionFeasibility`, the API signatures now accept `signal?: AbortSignal`, so wiring up cancellation here follows the same pattern already applied to `getClarificationSession`.

</details>

<details>
<summary>Details</summary>

### AAD expansion: coverage and the empty-string candidate

`decrypt_brief_document` now builds:

```python
alt_aad_set = {f"brief:{session_id}", f"brief:{brief_id_field}", ""}
alt_aads = tuple(a for a in alt_aad_set if a != aad)
```

The primary AAD comes from `_brief_aad(copy_doc)`, which is `f"brief:{brief_id or clarification_session_id or ''}"`. The candidate set therefore always includes the empty string regardless of document state. The purpose of `""` is backwards compatibility with documents that were encrypted before the `brief:` prefix convention was established.

The regression test (`test_decrypt_brief_uses_brief_id_as_alternate_aad`) confirms the target scenario: a document encrypted with `brief_id="BR-TESTID"` and `clarification_session_id=""` decrypts correctly when retrieved with `clarification_session_id="sess-uuid-1"`.

The confirmed concern is that `""` in `alt_aad_set` means: if any document was written with `encrypt_text(..., aad="")` (the legacy path), it can be successfully authenticated by `decrypt_brief_document` even if the `brief_id` and `session_id` fields on the doc are both wrong. This is the intended compatibility behavior — but it means the AAD check provides no binding for legacy documents. Any document produced after the `brief:` prefix was adopted is protected, because its ciphertext would fail authentication against `aad=""`.

There is no mechanism in the current code to detect when `aad=""` succeeds and log it as a warning. Such a log would immediately surface any document written outside the expected path in production.

### `_clean_str_list` string coercion — correctness and test coverage

The fix (`if isinstance(values, str): values = [values]`) is the first line of `_clean_str_list`, running before the `for raw in values or []` loop. This is the correct place: the `or []` guard on the loop would not help because a non-empty string is truthy and would iterate as characters.

The dual-layer coercion is necessary. `_normalize_plan_output` calls `p.get("deliverables") or []` on the raw dict before passing to `_clean_str_list`. When the AI returns a string, `p.get("deliverables")` returns a truthy string, so `or []` doesn't substitute the fallback, and `_clean_str_list` receives the bare string. The fix intercepts it there. `GeminiImplementationPhaseDraft._coerce_str_to_list` runs only when the Pydantic model is constructed, covering the structured-output path where Gemini returns a conforming object; it does not cover the raw-dict path in `_normalize_plan_output`. Both layers are exercised by the regression tests.

Three tests are added: `test_normalize_plan_output_handles_string_deliverable`, `test_clean_str_list_rejects_single_char_items`, and `test_clean_str_list_accepts_bare_string`. Not tested: the structured-output path where Gemini returns a conforming `GeminiImplementationPhaseDraft` object with a string field that bypasses `_normalize_plan_output` entirely and goes straight through Pydantic validation. The `@field_validator` covers this path by design, but no test exercises it end-to-end against `generate_implementation_plan`.

### Async timeline generation — `asyncio.run()` nesting risk

Converting `generate_timeline_from_executed_agreement` to `async def` required updating every caller. The FastAPI route handlers (`start_working_on_assigned_project`, `retry_timeline_generation`) are now `async def` as confirmed by the grep output. `activate_executed_agreement_resilient` was already `async def` and correctly `await`s the call.

The two synchronous callers:

- `test_freelancer_timeline_and_encryption.py` uses `asyncio.run(...)` — correct for a synchronous test running outside an event loop.
- `_backfill_executed_agreements_for_actor` uses `asyncio.run(activate_executed_agreement_resilient(...))` inside a `for agr in executed_docs` loop.

`_backfill_executed_agreements_for_actor` is called from `list_project_progress`, which is a synchronous function. That function is called from a FastAPI route handler (`async def list_project_progress_endpoint`), which means FastAPI runs it in a thread executor (because it is not `async def`). A thread executor has no running event loop, so `asyncio.run()` creates a new one per backfill entry — this works correctly today. But if `list_project_progress` is ever made `async def`, `asyncio.run()` would raise. The invariant is undocumented.

### Frontend dep-array and AbortController

The brief/feasibility `useEffect` now declares `[session?.session_id, session?.generated_brief_id, user?.role]` as its deps. The ref-based dedup (`hasFetchedRef` + `lastFetchedBriefIdRef`) adds a check that skips the fetch if `hasFetchedRef.current` is true and the `generated_brief_id` has not changed. Both refs are component-scoped, so they survive across dep-array re-evaluations.

Absent from the brief/feasibility effect: an `AbortController`. All three API functions in that parallel fetch (`getClarificationBrief`, `getSessionFeasibility`, `getSessionClientProfile`) now accept `signal?: AbortSignal`, but no signal is wired. The existing `active` flag guards the state updates, so there is no state-after-unmount bug, but the HTTP requests themselves are not cancelled.

The focus-refetch `useEffect` creates `const lastFetchedRef = { current: 0 }` inside the effect body. This is a plain object, not a React ref, and reinitializes on every effect teardown/re-run.


</details>

---

<details>
<summary>File map</summary>

| File | Change |
|---|---|
| `backend/app/core/encryption.py` | `decrypt_brief_document`: build `alt_aad_set` from both `brief_id` and `clarification_session_id`; `_candidate_aes_keys` already supports key rotation |
| `backend/ai_engine/app/nodes/implementation_plan.py` | `_clean_str_list`: add `isinstance(values, str)` guard at top of function |
| `backend/app/schemas/implementation_plan_schema.py` | `GeminiImplementationPhaseDraft`: add `@field_validator` on `tasks`, `deliverables`, `acceptance_criteria` to coerce bare string to list |
| `backend/app/services/implementation_plan_service.py` | `generate_timeline_from_executed_agreement`: converted to `async def`; `_current_material`: context cap (40/20/15 truncation with log warning) |
| `backend/app/services/feasibility_service.py` | `assess_clarification_session_feasibility`: `insert_one` → `replace_one(..., upsert=True)` for idempotency |
| `backend/app/services/project_progress_service.py` | `activate_executed_agreement_resilient`, `start_working_on_assigned_project`, `retry_timeline_generation` converted to `async def`; `_backfill_executed_agreements_for_actor` uses `asyncio.run()` |
| `backend/app/services/project_chat_service.py` | `list_my_chat_threads`: field projection added to session query |
| `backend/app/database/mongodb.py` | Compound index `(session_id, report_version DESC)` on `feasibility_reports` |
| `backend/tests/test_freelancer_timeline_and_encryption.py` | Add `test_decrypt_brief_uses_brief_id_as_alternate_aad`; `asyncio.run()` usage for sync test |
| `backend/tests/test_implementation_plan_service.py` | Add `test_normalize_plan_output_handles_string_deliverable`, `test_clean_str_list_rejects_single_char_items`, `test_clean_str_list_accepts_bare_string` |
| `backend/tests/test_workflow_corrections.py` | Test functions made `async def` with `pytest-asyncio` |
| `backend/tests/test_project_progress_and_payments.py` | Test functions made `async def`; `FakeCollection.replace_one` updated |
| `backend/tests/test_deletion_and_execution_recovery.py` | Sync mock converted to async |
| `frontend/components/app/clarification-session.tsx` | Dep-array fix; `hasFetchedRef`/`lastFetchedBriefIdRef` dedup; `useReducer` for submit state; `AbortController` for session fetch; `SectionErrorBoundary` wraps `FeasibilityDashboard` |
| `frontend/components/app/project-progress-workspace.tsx` | `Promise.allSettled` for parallel section loads; per-section `detailError`, `paymentsError`, `chatError` states |
| `frontend/lib/clarification-api.ts` | `getClarificationSession`, `getClarificationBrief`, `getSessionFeasibility` accept optional `signal?: AbortSignal` |
| `frontend/components/ui/section-error-boundary.tsx` | New React class `ErrorBoundary` with `fallback` prop |
| `frontend/app/dashboard/page.tsx` | Deleted (dead code) |
| `frontend/components/app/overview.tsx` | Deleted (dead code) |

Full diff: `git -C /Users/adityak/Projects/BriefReady diff 12b2872...HEAD`

</details>
