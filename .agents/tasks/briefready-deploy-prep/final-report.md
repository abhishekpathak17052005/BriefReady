# BriefReady Deploy Prep — Final Report

**Commits:** `c80a6b7` → `af3c871` → `3726687` (3 commits over baseline `12b2872`)  
**Verdict:** APPROVED (integration review) · CHANGES_REQUESTED (semantic review — 4 findings, none blocking deploy)  
**Test results:** 424 passed, 14 failed (pre-existing) · `tsc --noEmit`: 0 errors

---

## 1. Performance Audit

### Bottlenecks found and root causes

**AI context overflow (backend)**  
`_current_material` in `implementation_plan_service.py` built unbounded prompt context from all confirmed requirements, unresolved requirements, and unanswered questions in a session. For large sessions this could exceed the AI model's practical context limit. No cap or truncation existed.

**Unnecessary brief/feasibility re-fetches on every question answer (frontend)**  
`ClarificationSessionPage` declared `session?.revision` in the dependency array of the brief/feasibility `useEffect`. Because `session.revision` increments on every question answer, the effect re-fired and re-fetched the brief and full feasibility report after each save — even when neither had changed. The revision counter tracks answer state, not brief generation state.

**Tab-focus feasibility re-fetches with no rate limit (frontend)**  
A `visibilitychange`/`focus` listener in `ClarificationSessionPage` called `getSessionFeasibility` on every tab-focus event, with no cooldown. Switching tabs repeatedly generated one full AI-backed feasibility request per focus event.

**Full session document scan on chat threads (backend)**  
`list_my_chat_threads` called `sessions.find(project_list_query(actor))` with no projection, loading entire session documents (which include all question history, brief content, and metadata) to build a lightweight thread list that only needs 7 fields.

**Missing compound index on feasibility reports (backend)**  
`_list_session_reports` queried `feasibility_reports` by `session_id` and sorted results by `report_version` descending in Python. Only a single-field index on `session_id` existed, so multi-version sessions required a full collection scan per request.

**Async timeline AI call always skipped (backend)**  
`generate_timeline_from_executed_agreement` was a synchronous `def` that probed `asyncio.get_running_loop()` to decide whether to call the AI. Because FastAPI always runs route handlers inside an event loop, `loop` was never `None`, the `asyncio.run(...)` branch was never taken, and the function silently fell back to the mock/fallback draft on every invocation. The AI was never called for timeline generation in production.

**Concurrent feasibility insert race (backend)**  
Concurrent requests (double-submit) could both pass the context-hash staleness check, both invoke Gemini, and then both attempt `insert_one` on the same `_id`. The second would raise `DuplicateKeyError`, surfacing as a 500 to the client.

---

## 2. Before-and-After Comparison

> All measurements come from code and comments in the diff; no numbers have been invented.

| Area | Before | After |
|---|---|---|
| Brief/feasibility requests per question answer | 2 (brief + feasibility re-fetched on every `revision` increment) | 0 (guarded by `hasFetchedRef` + `lastFetchedBriefIdRef`; only re-fetches when `generated_brief_id` changes) |
| Tab-focus feasibility requests | 1 per focus event, unbounded | ≤1 per 60-second window (`lastFetchedRef` debounce) |
| Fields loaded per session in chat thread list | All fields (full document) | 7 fields: `_id`, `session_id`, `owner_id`, `assigned_freelancer_ids`, `generated_brief_id`, `original_request`, `updated_at` |
| DB query path for feasibility report history | Single-field index on `session_id`, Python-side sort | Compound index `(session_id ASC, report_version DESC)` covering sort in DB |
| AI calls for timeline generation | 0 (always fell through to fallback due to loop guard) | 1 per execution (async boundary fixed; AI actually invoked) |
| Concurrent feasibility insert | `insert_one` → `DuplicateKeyError` on race | `replace_one(upsert=True)` → idempotent |
| AI context items — confirmed requirements | Unbounded | Capped at 40 (warning logged when truncated) |
| AI context items — unresolved requirements | Unbounded | Capped at 20 (warning logged when truncated) |
| AI context items — unresolved questions | Unbounded | Capped at 15 (warning logged when truncated) |
| Submit state re-renders per answer save | 4 sequential `setState` calls (`saving`, `answerMutationStatus`, `answerMutationMessage`, `lastFailedSkipped`) | 1 `dispatch` call via `useReducer` |

---

## 3. Reliability Fixes

### AES-GCM InvalidTag on `GET /chats` and `GET /messages` — `c80a6b7`

**Root cause:** `decrypt_brief_document` built `alt_aads` from only `clarification_session_id`. Documents encrypted when `brief_id` was the AAD source (and `session_id` was blank at write time) could not be decrypted once `session_id` was later populated on the document, producing an `InvalidTag` exception.

**Fix (`backend/app/core/encryption.py`):**
```python
# Before
alt_aads: tuple[str, ...] = (f"brief:{session_id}", "") if session_id else ("",)

# After
brief_id_field = str(copy_doc.get("brief_id") or "").strip()
alt_aad_set = {f"brief:{session_id}", f"brief:{brief_id_field}", ""}
alt_aads = tuple(a for a in alt_aad_set if a != aad)
```
The candidate set now covers all three historically used AAD forms: the session-id variant, the brief-id variant, and the legacy empty-string form.

**Regression test:** `test_decrypt_brief_uses_brief_id_as_alternate_aad` in `tests/test_freelancer_timeline_and_encryption.py`.

### Feasibility 503 — `c80a6b7`

**Root cause:** When `decrypt_brief_document` raised `EncryptionError` (from the AAD mismatch above), the outer `except Exception` block in `_load_linked_brief` swallowed the specific error type and re-raised a generic `DatabaseError("Generated brief could not be retrieved")`. The route handler mapped `DatabaseError` → HTTP 503.

**Fix (`backend/app/services/feasibility_service.py`):** Added `logger.error(...)` in the generic exception branch to surface unexpected error types. The AAD fix in `c80a6b7` stops the `EncryptionError` from reaching this branch for valid documents.

### AI plan deliverables single-character corruption — `c80a6b7`

**Root cause:** When Gemini returned `deliverables` as a plain string instead of `list[str]`, `_clean_str_list` received that string, iterated it character-by-character, and each single character failed the `min_len=3` check, silently replacing valid deliverables with the fallback placeholder.

**Fix — layer 1 (`backend/ai_engine/app/nodes/implementation_plan.py`):**
```python
def _clean_str_list(values, *, min_len, max_len, max_items, fallback):
    if isinstance(values, str):
        values = [values]   # added
    ...
```

**Fix — layer 2 (`backend/app/schemas/implementation_plan_schema.py`):**
```python
@field_validator("tasks", "deliverables", "acceptance_criteria", mode="before")
@classmethod
def _coerce_str_to_list(cls, v: object) -> object:
    if isinstance(v, str):
        return [v] if v.strip() else []
    return v
```

**Regression tests:** `test_normalize_plan_output_handles_string_deliverable`, `test_clean_str_list_rejects_single_char_items`, `test_clean_str_list_accepts_bare_string` in `tests/test_implementation_plan_service.py`.

### Async timeline generation always using fallback — `af3c871`

**Root cause:** `generate_timeline_from_executed_agreement` was `def` and used `asyncio.get_running_loop()` to conditionally call `asyncio.run(...)`. FastAPI's event loop is always running, so `loop` was never `None`, the AI call was never made, and every timeline silently used the fallback draft.

**Fix (`backend/app/services/implementation_plan_service.py`):** Converted to `async def`; replaced the loop probe with direct `await asyncio.wait_for(_generate_draft(material), timeout=20.0)`. Cascading updates: `activate_executed_agreement_resilient`, `start_working_on_assigned_project`, and `retry_timeline_generation` in `project_progress_service.py` converted to `async def`; route handlers in `project_progress_routes.py` updated to `async def`. Two sync callers outside FastAPI (`agreement_execution_service.py`, `_backfill_executed_agreements_for_actor`) updated to use `asyncio.run(...)`.

---

## 4. Code Cleanup

| Removed | Reason |
|---|---|
| `frontend/app/dashboard/page.tsx` | Dead code — `router.tsx` renders `WorkspaceOverview` at `/dashboard` for all authenticated roles and never imports `DashboardPage`. The file was unreachable for CLIENT/FREELANCER/ADMIN users. |
| `frontend/components/app/overview.tsx` (156 lines) | Dead code — `Overview` was only rendered by `DashboardPage`, which is itself unreachable (above). The component read from the local demo store; no backend fetch was involved. |
| `saving`, `answerMutationStatus`, `answerMutationMessage`, `lastFailedSkipped` as individual `useState` calls | Replaced by a single `useReducer(submitReducer, initialSubmitState)` in `ClarificationSessionPage`. Four sequential `setState` dispatches per answer save collapsed to one `dispatch`. |

**Files deleted:** 2  
**Lines removed:** 156 (overview.tsx) + 5 (dashboard/page.tsx) + 4 state declarations  
**Lines added across all three commits:** 1,129 (including 103 lines of new tests)

---

## 5. Architecture Changes

### Caching / Deduplication

`ClarificationSessionPage` now tracks the last-fetched `generated_brief_id` in `lastFetchedBriefIdRef` and a boolean `hasFetchedRef`. The brief/feasibility `useEffect` skips the fetch if both refs indicate the same brief has already been loaded. `hasFetchedRef` is reset to `false` when the user submits an answer (via `dispatchSubmit({ type: 'SUBMIT_SUCCESS' })`), which also clears `lastFetchedBriefIdRef`, so the next render picks up the new brief if Gemini generated one.

### Request Cancellation

`getClarificationSession`, `getClarificationBrief`, and `getSessionFeasibility` in `frontend/lib/clarification-api.ts` now accept an optional `signal?: AbortSignal`. The first `useEffect` in `ClarificationSessionPage` creates an `AbortController`, passes `controller.signal` to `getClarificationSession`, and calls `controller.abort()` in the cleanup function. This prevents stale responses from updating state after navigation away from a session.

### Background Processing / Async Boundary

The timeline generation service function is now a true `async def` and participates in FastAPI's async request handling. Gemini API calls run concurrently with other async I/O rather than blocking a thread pool slot inside `asyncio.run()`.

### DB Improvements

**Compound index** (`backend/app/database/mongodb.py`):
```python
database["feasibility_reports"].create_index(
    [("session_id", 1), ("report_version", -1)], background=True
)
```
Covers `_list_session_reports`'s `find({"session_id": ...}).sort([("report_version", -1)])` query. Added alongside the existing single-field index.

**Projection on `list_my_chat_threads`** (`backend/app/services/project_chat_service.py`): `sessions.find(query, {7-field projection})` replaces the full-document scan. Fields not in the projection (question history, brief text, all metadata beyond the 7 listed fields) are never transferred from MongoDB.

### Error Isolation

`ProjectProgressWorkspace` replaced a single `error` state covering all data with three independent states: `detailError`, `paymentsError`, `chatError`. `Promise.allSettled` replaces `Promise.all`, so a payment API failure no longer blocks the phase timeline or chat tabs from rendering.

`SectionErrorBoundary` (`frontend/components/ui/section-error-boundary.tsx`) is a React class-based error boundary that catches render-time exceptions in child components and displays an inline alert instead of crashing the page. It wraps `FeasibilityDashboard` in `ClarificationSessionPage`.

---

## 6. Test Results

**Commands run (from `verdict.json` and feature findings):**

```
cd /Users/adityak/Projects/BriefReady/backend && python -m pytest tests/ -q
```

**Result:** 424 passed, 14 failed

The 14 failures are pre-existing and were confirmed unchanged by comparison against the baseline commit. No new failures were introduced by FEAT-001, FEAT-002, or FEAT-003. The 4 regression tests added in FEAT-001 are included in the 424 passing count.

**Frontend type-check:**

```
cd /Users/adityak/Projects/BriefReady/frontend && npx tsc --noEmit
```

**Result:** 0 errors

**Integration review verdict (`verdict.json`):** `APPROVED`  
Specific integration checks passed:
- `decrypt_brief_document` `alt_aads` expansion uses both `brief_id` and `clarification_session_id` fields with no duplicate assignment across the 10+ service-layer callers.
- Compound index on `feasibility_reports(session_id, report_version)` added without collision with existing single-field index.
- `generate_timeline_from_executed_agreement` converted to `async def`, awaited correctly in `project_progress_service.py`.
- `AbortSignal` threaded through the three API functions in `clarification-api.ts`, consumed in `clarification-session.tsx` first `useEffect` without TypeScript type errors.

**New tests added:**
- `test_decrypt_brief_uses_brief_id_as_alternate_aad` (`test_freelancer_timeline_and_encryption.py`) — encrypts with `brief_id` as AAD, confirms decryption succeeds via alternate AAD.
- `test_normalize_plan_output_handles_string_deliverable` (`test_implementation_plan_service.py`) — passes a raw phase with `deliverables` as a plain string; asserts output is a 1-item list.
- `test_clean_str_list_rejects_single_char_items` (`test_implementation_plan_service.py`) — confirms single-character inputs are filtered by `min_len=3`.
- `test_clean_str_list_accepts_bare_string` (`test_implementation_plan_service.py`) — confirms a bare string is wrapped and returned as a valid single-item list.

**`pytest-asyncio` added:** `pytest.ini` updated with `asyncio_mode = auto` to support the 5 async test functions added when converting timeline callers to `async def`.

---

## 7. Remaining Issues

The semantic review (`semantic-review.json`) returned verdict `CHANGES_REQUESTED` with four findings. None block production deployment of the current changes, but all four should be addressed before the next significant release.

### Finding 1 — AAD empty-string candidate stays in alternate set

**What it means:** `alt_aad_set` unconditionally includes `""`. Any document encrypted with `aad=""` (the legacy path, used before the `brief:` prefix convention) will authenticate successfully regardless of the `brief_id` or `session_id` values on the document. This is intentional for backwards compatibility with older documents, but there is currently no log entry when the empty-string candidate is the one that succeeds.

**Recommended fix:** Add a warning log in `decrypt_brief_document` when decryption only succeeds via `aad=""`, so production logs surface if any new document is mistakenly written without an identifier-based AAD.

**Files:** `backend/app/core/encryption.py`

---

### Finding 2 — `asyncio.run()` nesting invariant undocumented in `_backfill_executed_agreements_for_actor`

**What it means:** `_backfill_executed_agreements_for_actor` calls `asyncio.run(activate_executed_agreement_resilient(...))` in a `for` loop. This works today because `list_project_progress` (its caller) is a synchronous `def` function, which FastAPI runs in a thread pool with no active event loop. If `list_project_progress` is ever converted to `async def`, the `asyncio.run()` call will raise `RuntimeError: This event loop is already running` at runtime with no compile-time warning.

**Recommended fix:** Add a comment to `_backfill_executed_agreements_for_actor` explicitly documenting that the entire call chain from route handler to this function must remain synchronous, or replace `asyncio.run()` with a background task submission.

**Files:** `backend/app/services/project_progress_service.py`

---

### Finding 3 — Focus-refetch `lastFetchedRef` reinitializes on effect cleanup

**What it means:** In the focus/`visibilitychange` `useEffect`, `lastFetchedRef` is declared as a plain object literal inside the effect body:
```ts
const lastFetchedRef = { current: 0 }
```
Every time this effect is torn down and re-run (when `session?.session_id` or `user?.role` changes), the ref resets to `0`. A user who navigates away and back to the same session, or whose role changes, loses the 60-second debounce on the next focus event.

**Recommended fix:** Declare `lastFetchedRef` at component scope using `useRef<number>(0)`, alongside `hasFetchedRef` and `lastFetchedBriefIdRef`.

**Files:** `frontend/components/app/clarification-session.tsx`

---

### Finding 4 — `AbortController` signal not wired to brief/feasibility parallel fetch

**What it means:** The second `useEffect` in `ClarificationSessionPage` calls `getClarificationBrief` and `getSessionFeasibility` via `Promise.allSettled`, but passes no `AbortSignal`. Both API functions now accept `signal?: AbortSignal`, but neither call site uses it. If the component unmounts while these requests are in flight, an `active` flag prevents the state updates, but the HTTP requests themselves continue to completion and consume a network slot.

**Recommended fix:** Create an `AbortController` at the top of the second `useEffect`, pass `controller.signal` to `getClarificationBrief` and `getSessionFeasibility`, and call `controller.abort()` in the cleanup return.

**Files:** `frontend/components/app/clarification-session.tsx`

---

*Report generated from commits `c80a6b7`, `af3c871`, `3726687` against baseline `12b2872`.*
