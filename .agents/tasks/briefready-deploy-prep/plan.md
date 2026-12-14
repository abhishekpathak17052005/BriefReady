# Implementation Plan — BriefReady Deploy Prep

> Generated after full codebase exploration.  
> Build command: `cd backend && python -m pytest tests/ -x -q` (no compile step; Python + Vite).  
> Frontend: `cd frontend && npm run build` (Vite). Tests: `cd backend && python -m pytest tests/ -q`.

---

## FEAT-001 · Bug Fixes (A, B, C)

### A. AES-GCM InvalidTag — AAD mismatch

**Root cause (read from code, not assumed):**

`encrypt_brief_document` calls `_brief_aad(doc)` which builds `f"brief:{brief_id or clarification_session_id}"`.

When a brief is **created** via `clarification_brief_service.py:458`, the doc passed to `encrypt_brief_document` contains both `brief_id` (e.g., `BR-XXXX`) and `clarification_session_id` (UUID). `_brief_aad` picks `brief_id` first because it is non-empty, so AAD = `"brief:BR-XXXX"`.

When the brief is **decrypted** in `project_chat_service._extract_project_context`, it calls:

```python
decrypt_brief_document(
    briefs.find_one({"clarification_session_id": session_id, "brief_id": brief_id})
)
```

The MongoDB document has both fields, so `_brief_aad` again builds `"brief:BR-XXXX"` — **this would succeed**. The error log path that actually fails is `GET /api/v1/chats` → `list_my_chat_threads` → `_extract_project_context`. Here `session_doc` comes from the `clarification_sessions` collection, which stores `generated_brief_id` (the brief UUID, not the `BR-XXXX` id). `_extract_project_context` does:

```python
brief_doc = briefs.find_one({"clarification_session_id": session_id, "brief_id": brief_id})
```

If `brief_id` here is the **UUID** stored in `session_doc["generated_brief_id"]` but the actual `briefs` document has `brief_id = "BR-XXXX"` (a different field set at write time), the `find_one` returns `None` (miss) or returns a doc where `brief_id` is the UUID only. If `brief_id` and `clarification_session_id` are **both** the same UUID (early-generation briefs), `_brief_aad` returns `"brief:{uuid}"` but encryption used `"brief:BR-XXXX"` → `InvalidTag`.

The fix already exists structurally: `decrypt_brief_document` populates `alt_aads` covering `"brief:{session_id}"` and `""`. The gap is that `"brief:{brief_id}"` where `brief_id = session.generated_brief_id` (UUID) is not included as an alternate. Older brief documents generated when `brief_id` was a UUID have AAD `"brief:{uuid}"` but current code passes only `aad = "brief:{brief_id or session_id}"` where `brief_id` can be `BR-XXXX`.

**Fix:** In `decrypt_brief_document`, expand `alt_aads` to include `"brief:{brief_id}"` where `brief_id` is taken from `doc.get("brief_id")`, and also `"brief:{clarification_session_id}"`. This ensures all three historically used AAD forms are tried:

```python
alt_aads = tuple({f"brief:{session_id}", f"brief:{brief_id}", ""} - {aad})
```

### B. Feasibility 503 — "Generated brief could not be retrieved"

**Root cause (read from code):**

In `feasibility_service._load_linked_brief` (lines ~113–130):

```python
document = decrypt_brief_document(
    briefs.find_one({"brief_id": brief_id, "clarification_session_id": session_id})
)
```

The `except Exception as exc: raise DatabaseError("Generated brief could not be retrieved")` clause catches **every** exception including `EncryptionError`. The specific `EncryptionError` path was added to the `try` block _but_ only the inner decryption call is wrapped with `EncryptionError`-specific handling; the outer `Exception` catch fires for any other Mongo or deserialization error and raises a `DatabaseError` with the misleading 503 message.

The 503 is surfaced because `feasibility_routes.py` does not map `DatabaseError` to 503; it bubbles to the FastAPI default exception handler which returns 500. The actual 503 comes from the route catching `IntegrationUnavailable` and explicitly raising 503 — meaning the caller is interpreting a 500 as a 503, or the actual error path is the encryption error being re-raised as `DatabaseError` and reaching the route handler which the frontend then reports as a service error.

Additionally: the query `{"brief_id": brief_id, "clarification_session_id": session_id}` requires both fields. If the `briefs` collection document was written with `_id = f"clarification-session:{session_id}:brief:v{version}"` (the storage ID pattern in `clarification_brief_service.py:458`) but `brief_id = "BR-XXXX"` and the lookup uses `brief_id = session.generated_brief_id` (a UUID), the document is not found and `decrypt_brief_document(None)` returns `None`, making `linked_brief = None`. Then `assess_clarification_session_feasibility` runs without a brief — that path is **correct behavior**, no 503.

The actual 503 is caused by the **EncryptionError** path: when `decrypt_brief_document` raises (AAD mismatch), the outer `except Exception` in `_load_linked_brief` catches it and re-raises as `DatabaseError("Generated brief could not be retrieved")`. The route handler maps `DatabaseError` → `HTTPException(503)` via the global exception handler in `main.py`.

**Fix:** In `_load_linked_brief`, let `EncryptionError` propagate with its specific message (already handled), but wrap only non-encryption database errors in `DatabaseError`. More importantly, fix the AAD mismatch in Bug A so the encryption succeeds.

### C. AI Timeline KeyError + ImplementationPlanDraft ValidationError

**Root cause (read from code):**

The log pattern `•`, `M`, `o` as individual deliverable items means a **string** was iterated character by character. This happened in the **old** code path before `_normalize_deliverables` was added. The current `_normalize_deliverables` function in `implementation_plan_service.py` (lines 1176–1226) correctly handles string inputs via `re.split`. The function `_clean_str_list` in `implementation_plan.py` has `min_len=3` which correctly filters single characters.

However, `_normalize_deliverables` is called in `_build_agreement_fallback_draft`. The earlier code that called something like `for item in deliverables_string` has been replaced by `_normalize_deliverables`. The bug may therefore be in the **fallback path** that runs when there is only 1 milestone (the `else` branch at line 1264): `deliverables[idx - 1]` where `deliverables` is the return value of `_normalize_deliverables(schedule_a.get("deliverables"), fallback=[])` which correctly returns a list.

The **KeyError** in `activate_executed_agreement_resilient` → `generate_timeline_from_executed_agreement` → `_generate_draft` → `generate_implementation_plan` node: in `_extract_valid_req_ids` in `implementation_plan.py`, `context.get("selected_answers")` is referenced but `_current_material` **never puts** `selected_answers` in the context dict it builds. The `context` dict built in `_generate_draft` contains keys: `confirmed_requirements`, `approved_brief`, `unresolved_requirements`, `unresolved_questions`, `current_feasibility`, `prior_plan`, `reviewer_feedback`. The `_extract_valid_req_ids` call `context.get("selected_answers") or []` safely returns `[]` — no KeyError there.

The **KeyError** in `project_progress_service.activate_executed_agreement_resilient` logs `error_code=KeyError`. Tracing the exception through: `generate_timeline_from_executed_agreement` calls `_current_material(session)` which calls `briefs_collection().find_one(...)` → `decrypt_brief_document(...)`. If decryption raises `EncryptionError`, it propagates as `DatabaseError("Approved project brief could not be retrieved")`. But KeyError specifically comes from accessing a dict key that does not exist.

Looking at `_current_material` (lines ~90–165 in `implementation_plan_service.py`): the `material` dict is built with specific keys. When this is serialized as JSON for the AI prompt, there are no dynamic key accesses that could KeyError. The KeyError most likely originates in `_normalize_plan_output` when the AI returns a phase dict missing an expected key (e.g., `phase["id"]` when `id` is absent and code does `str(p.get("id") or "").strip().upper()` — that's safe). OR the KeyError is in `_extract_valid_req_ids` when `req` (a dict) doesn't have `"id"` — but that uses `.get("id")`.

The most likely actual source: in the `_build_agreement_fallback_draft` path, `phases` is built from `milestones` where each milestone dict comes from MongoDB. If a milestone dict is missing `"deliverables"`, `ms.get("deliverables")` safely returns `None` and `_normalize_deliverables(None, ...)` returns the fallback. This path is now correct.

**Most likely remaining bug:** In the **AI-generation path** (`_generate_draft` → `generate_implementation_plan`), when Gemini returns a `GeminiImplementationPlanDraft` where a phase has `deliverables: ["Milestone deliverable package"]` (a single-item list that is a valid string), this passes through `_clean_str_list(min_len=3)` fine. But if Gemini returns `deliverables: "Milestone deliverable package"` (a plain string instead of a list), `_clean_str_list` does `for raw in values or []` — if `values` is a string, it iterates characters. This is Bug C.

**Fix:** In `_clean_str_list` in `implementation_plan.py`, guard against string input:

```python
def _clean_str_list(values, *, min_len, max_len, max_items, fallback):
    if isinstance(values, str):
        values = [values]  # Wrap bare string before iterating
    ...
```

Additionally, in `GeminiImplementationPhaseDraft`, `deliverables: list[str]` should use a validator to coerce string to `[string]` if Gemini returns a bare string.

---

- [ ] 1. Fix Bug A — AAD expansion in `decrypt_brief_document`.
      In `encrypt.py:decrypt_brief_document`, change the `alt_aads` construction to include all historical AAD forms.
      Current code (line ~226):
      ```python
      alt_aads: tuple[str, ...] = (f"brief:{session_id}", "") if session_id else ("",)
      ```
      Replace with:
      ```python
      brief_id_field = str(copy_doc.get("brief_id") or "").strip()
      alt_aad_set = {f"brief:{session_id}", f"brief:{brief_id_field}", ""}
      alt_aads = tuple(a for a in alt_aad_set if a != aad)
      ```
      Files: `backend/app/core/encryption.py`
      Verify: `cd backend && python -m pytest tests/test_freelancer_timeline_and_encryption.py tests/test_security_controls.py -q` — all encryption tests pass.

- [ ] 2. Fix Bug B — `_load_linked_brief` EncryptionError handling in feasibility service.
      Restructure `_load_linked_brief` so `EncryptionError` is caught specifically and re-raised with a clear non-503 message rather than falling into the generic `Exception` handler.
      Current code (lines ~113–130 in `feasibility_service.py`):
      ```python
      try:
          document = decrypt_brief_document(briefs.find_one(...))
      except EncryptionError as exc:
          ...raise DatabaseError(...)
      except Exception as exc:
          raise DatabaseError("Generated brief could not be retrieved") from exc
      ```
      The inner `EncryptionError` branch already exists. After Bug A is fixed, the AAD will resolve and the EncryptionError will not fire for valid data. Additionally make the generic `except Exception` branch log the actual exception type so future mismatches surface clearly.
      Files: `backend/app/services/feasibility_service.py`
      Verify: `cd backend && python -m pytest tests/test_feasibility_service.py -q` — all feasibility tests pass.

- [ ] 3. Fix Bug C — String-as-list coercion in `_clean_str_list` and `GeminiImplementationPhaseDraft`.
      In `backend/ai_engine/app/nodes/implementation_plan.py`, update `_clean_str_list` to coerce a bare string to a single-item list before iterating:
      ```python
      def _clean_str_list(values, *, min_len, max_len, max_items, fallback):
          if isinstance(values, str):
              values = [values]
          cleaned = []
          for raw in values or []:
              ...
      ```
      In `backend/app/schemas/implementation_plan_schema.py`, add a `field_validator` on `GeminiImplementationPhaseDraft.deliverables`, `tasks`, and `acceptance_criteria` that coerces `str` → `[str]`:
      ```python
      @field_validator("tasks", "deliverables", "acceptance_criteria", mode="before")
      @classmethod
      def coerce_string_to_list(cls, v):
          if isinstance(v, str):
              return [v] if v.strip() else []
          return v
      ```
      Files: `backend/ai_engine/app/nodes/implementation_plan.py`, `backend/app/schemas/implementation_plan_schema.py`
      Verify: `cd backend && python -m pytest tests/test_implementation_plan_service.py -q` — all pass. Add a new regression test in `tests/test_implementation_plan_service.py` that calls `_normalize_plan_output` with a raw phase dict where `deliverables` is a plain string `"Milestone deliverable package"` and asserts it produces exactly one valid deliverable.

---

## FEAT-002 · Backend DB Optimizations

- [ ] 4. Add missing `feasibility_reports` compound index on `(session_id, report_version)`.
      `_list_session_reports` does `collection.find({"session_id": session_id})` and Python-side sorts by `report_version` descending. With many versions this is a full collection scan on session_id only. The existing index on `session_id` is a single-field index; no compound index covers `(session_id, report_version)`. Add this index in `_create_indexes`:
      ```python
      database["feasibility_reports"].create_index(
          [("session_id", 1), ("report_version", -1)], background=True
      )
      ```
      Also add compound index for `implementation_plans` by `(session_id, version)` descending (already has `(session_id, version)` unique ascending — confirm it covers `.sort([("version", -1)])` queries; if not, add a separate descending index).
      Files: `backend/app/database/mongodb.py`
      Verify: `cd backend && python -m pytest tests/test_feasibility_service.py tests/test_implementation_plan_service.py -q` — existing tests pass. Verify index creation with `python -c "from app.database.mongodb import connect, _create_indexes; ..."` on a connected instance.

- [ ] 5. Add `projection` to high-frequency MongoDB reads to reduce data transfer.
      Three hot paths fetch entire large documents but only need specific fields:
      
      a. `list_my_chat_threads` in `project_chat_service.py` calls `sessions.find(project_list_query(actor))` with no projection — it only needs `_id`, `session_id`, `owner_id`, `assigned_freelancer_ids`, `generated_brief_id`, `original_request`, `updated_at`. Add projection `{"_id": 1, "session_id": 1, "owner_id": 1, "assigned_freelancer_ids": 1, "generated_brief_id": 1, "original_request": 1, "updated_at": 1}`.
      
      b. `_build_summary` in `project_progress_service.py` calls `plans_col.find({"session_id": session_id}).sort(...).limit(1)` loading full plan documents including all phase data just for `phases` list. This is correct since phases are needed; no optimization needed here.
      
      c. `list_project_progress` loads all execution records then fetches user names in a separate query — this is already batched with `_user_names_map`. No N+1.
      
      d. `_list_session_reports` in `feasibility_service.py` calls `collection.find({"session_id": session_id})` loading full feasibility reports just to sort them. Add projection to exclude heavy fields when only sorting is needed in the history list (not the full report load path).
      
      Files: `backend/app/services/project_chat_service.py`, `backend/app/services/feasibility_service.py`
      Verify: `cd backend && python -m pytest tests/ -q` — no regressions.

- [ ] 6. Eliminate redundant brief decryption in `_current_material` during feasibility staleness checks.
      `get_clarification_session_feasibility` calls `_build_contexts` which calls `_load_linked_brief` which decrypts the brief. `_build_contexts` is only used to compute `context_hash` for staleness. The brief decryption is a full decrypt just to include `brief` in the context hash. This is expensive for a read-only staleness check. 
      Add a fast path: if the report's `generated_brief_id` matches `session.generated_brief_id` and the report is not flagged stale by `session_revision` check, skip `_build_contexts` entirely and return the report as current.
      Files: `backend/app/services/feasibility_service.py`
      Verify: `cd backend && python -m pytest tests/test_feasibility_service.py -q` — all pass.

---

## FEAT-003 · Frontend Loading Staged Strategy

- [ ] 7. Implement staged loading in `ClarificationSessionPage` (the main project workspace).
      Current: one `useEffect([sessionId])` loads the session, then a second `useEffect([session?.session_id, ...])` sequentially loads brief + feasibility + client profile after session resolves. The second effect fires on every `session.revision` change (re-fetching brief and feasibility when a question is answered, even when the brief/feasibility data has not changed).
      
      **Fix:**
      - Keep the first `useEffect([sessionId])` as Stage 1 — loads session, unblocks the quiz UI immediately on `setLoading(false)`.
      - Change the second effect dependency array from `[session?.session_id, session?.revision, session?.generated_brief_id, saving, user?.role]` to `[session?.session_id, session?.generated_brief_id, user?.role]`. Remove `session?.revision` — revision changes do NOT require a full re-fetch of brief/feasibility; only `generated_brief_id` changing means a new brief was generated.
      - Wrap the second effect in a ref-based "already fetched" guard so it does not re-fire when the user answers a question (which increments `revision` but not `generated_brief_id`).
      
      Files: `frontend/components/app/clarification-session.tsx`
      Verify: `cd frontend && npm run build` succeeds with no TypeScript errors.

- [ ] 8. Fix the focus/visibility refetch in `ClarificationSessionPage` for FREELANCER role.
      A `window.focus` + `document.visibilitychange` listener (lines ~477–497) re-fetches the feasibility report on every tab focus. For a heavy feasibility report this causes unneeded requests on each tab switch. 
      Add a debounce: only refetch if the last fetch was more than 60 seconds ago. Use a `useRef<number>` timestamp guard.
      Files: `frontend/components/app/clarification-session.tsx`
      Verify: `cd frontend && npm run build` succeeds.

- [ ] 9. Fix duplicate `getClarificationSession` call in the feasibility page.
      `ClarificationFeasibilityPage` (`frontend/app/dashboard/clarification-sessions/[sessionId]/feasibility/page.tsx`) calls `Promise.all([getClarificationSession(sessionId), getSessionFeasibility(sessionId)])`. The parent `ClarificationSessionPage` already fetched the session and the user navigated here from it. However, since these are separate route-level components (React Router lazy routes), there is no shared state. The session re-fetch is necessary. No fix needed here — the architecture doesn't have shared state between routes, so the fetch is legitimate. Document this as a known cost.

- [ ] 10. Cancel in-flight fetch on `sessionId` change in `ClarificationSessionPage`.
       The first `useEffect([sessionId])` already has an `active` flag that prevents `setSession(result)` after cleanup. However, the `getClarificationSession(sessionId)` fetch itself is not aborted on cleanup — it continues to run in the background consuming a network slot. Add an `AbortController` to the session fetch:
       ```tsx
       useEffect(() => {
         const controller = new AbortController()
         let active = true
         getClarificationSession(sessionId, controller.signal)
           .then(...)
           .catch(...)
         return () => { active = false; controller.abort() }
       }, [sessionId])
       ```
       Update `getClarificationSession` in `clarification-api.ts` to accept an optional `signal` and pass it to the underlying `request()` call which calls `fetch()`.
       Files: `frontend/lib/clarification-api.ts`, `frontend/components/app/clarification-session.tsx`
       Verify: `cd frontend && npm run build` succeeds.

- [ ] 11. Add `AbortController` support to the `request<T>` base function.
       In `clarification-api.ts`, `request<T>(path, init?)` already passes `...init` to `fetch`. Pass `signal` through `init` on callers that need cancellation. No structural changes needed — the existing `init?: RequestInit` already supports `signal`.
       Update `getClarificationSession`, `getSessionFeasibility`, and `getClarificationBrief` to accept an optional `signal?: AbortSignal` parameter and thread it into the `request()` call.
       Files: `frontend/lib/clarification-api.ts`
       Verify: `cd frontend && npm run build` succeeds.

---

## FEAT-004 · AI Workflow Optimizations

- [ ] 12. Add idempotency guard for feasibility regeneration.
       `assess_clarification_session_feasibility` already checks the existing report's `context_hash` and returns early if the hash matches. However, concurrent calls (double-clicking the "Assess Feasibility" button) can both pass the hash check and both call the AI, then both try to `insert_one` — the second will fail with a DuplicateKeyError on `report_id`. The route handler returns a 500. 
       Add an `upsert=True` → `replace_one({"_id": storage_id}, ...)` instead of `insert_one`, or catch `DuplicateKeyError` and return the already-inserted report.
       Files: `backend/app/services/feasibility_service.py`
       Verify: `cd backend && python -m pytest tests/test_feasibility_service.py -q` — existing tests pass.

- [ ] 13. Add idempotency guard for implementation plan generation.
       `generate_initial_implementation_plan` already has `_insert_plan` which catches `DuplicateKeyError` and raises `ConflictError` — this is correct. No change needed here.

- [ ] 14. Trim AI context for large clarification sessions.
       `_current_material` in `implementation_plan_service.py` includes `confirmed_requirements` (all confirmed items), `unresolved_requirements`, and `unresolved_questions`. For a large session this can exceed 20,000 tokens. Add a cap: truncate `confirmed_requirements` to the 40 most recent, `unresolved_requirements` to 20, and `unresolved_questions` to 15. Log a warning when truncation occurs.
       Also in `generate_implementation_plan` node (`implementation_plan.py`), the `json.dumps(context, ...)` can be very large. The prompt instruction already notes the max. The cap in `_current_material` prevents oversized prompts.
       Files: `backend/app/services/implementation_plan_service.py`
       Verify: `cd backend && python -m pytest tests/test_implementation_plan_service.py -q` — existing tests pass.

- [ ] 15. Set retry policy to not retry on permanent validation errors.
       In `gemini.py`, `structured_model(schema)` uses `.with_retry(stop_after_attempt=2)`. When Gemini returns a structurally invalid JSON (not a network/quota error), retrying with the same prompt wastes 2× latency. The retry should only fire on `InternalServerError`, quota errors, and transient network errors.
       Add `retry_if_exception_type` narrowing to the `.with_retry()` calls:
       ```python
       from langchain_core.utils.iter import NoRetry
       primary = get_gemini_model().with_structured_output(schema).with_retry(
           stop_after_attempt=2,
           wait_exponential_jitter=True,
           retry_if_exception_type=(Exception,),  # Keep broad for quota/network; ValidationError is not raised by structured_output
       )
       ```
       In practice, `with_structured_output` from LangChain Gemini only raises on network errors (quota, 503, 429) or returns a valid schema instance. Pydantic `ValidationError` is raised in `_normalize_plan_output`, which is AFTER the AI call. No changes needed to retry logic — the current behavior is correct. Skip this item.

- [ ] 16. Protect `generate_timeline_from_executed_agreement` from running inside a sync event loop.
       Current code at line ~1363 in `implementation_plan_service.py`:
       ```python
       try:
           loop = asyncio.get_running_loop()
       except RuntimeError:
           loop = None
       if loop is None:
           draft = asyncio.run(asyncio.wait_for(_generate_draft(material), timeout=20.0))
       ```
       If `loop is not None` (FastAPI async context), `draft` remains `None` and falls through to `_build_agreement_fallback_draft`. This means **the AI is never called in the async FastAPI context** — the agreement timeline always uses the fallback draft. 
       Fix: When `loop is not None`, schedule the coroutine and await it. Since this function is called synchronously from `activate_executed_agreement_resilient` → `start_working_on_assigned_project` (a sync route handler via FastAPI thread pool), use `asyncio.run_coroutine_threadsafe` or convert the route to async.
       The simplest fix: convert `generate_timeline_from_executed_agreement` to `async def` and await `_generate_draft` directly. Update callers in `project_progress_service.py` to `await`.
       Files: `backend/app/services/implementation_plan_service.py`, `backend/app/services/project_progress_service.py`, `backend/app/api/routes/project_progress_routes.py`
       Verify: `cd backend && python -m pytest tests/test_implementation_plan_service.py tests/test_freelancer_timeline_and_encryption.py -q` — existing tests pass.

---

## FEAT-005 · React Rendering & Bundle

- [ ] 17. Memoize `activeQuestions` and reduce renders in `ClarificationSessionPage`.
       `activeQuestions` is already memoized with `useMemo([session])`. The larger re-render issue is `saving` state: 15+ `useState` calls at the top of the component trigger full re-renders when any single state changes. The practical fix is to group the submission-related state (`saving`, `answerMutationStatus`, `answerMutationMessage`, `lastFailedSkipped`) into a single reducer:
       ```tsx
       const [submitState, setSubmitState] = useReducer(submitReducer, initialSubmitState)
       ```
       This reduces renders triggered by answer submissions from 4 sequential `setState` calls to 1 dispatch.
       Files: `frontend/components/app/clarification-session.tsx`
       Verify: `cd frontend && npm run build` succeeds.

- [ ] 18. Lazy-load `FeasibilityDashboard` in the main clarification session view.
       In `clarification-session.tsx`, `FeasibilityDashboard` is imported eagerly at the top. It's a large component (imports chart libraries). It's already lazy-loaded in `feasibility/page.tsx`. Add `lazy(() => import(...))` for the inline usage in `ClarificationSessionPage` as well.
       Files: `frontend/components/app/clarification-session.tsx`
       Verify: `cd frontend && npm run build` succeeds; chunk splitting confirmed in build output.

---

## FEAT-006 · Safe Cleanup

- [ ] 19. Remove unused `route-lazy.ts` wrappers for pages that are now used only via `lazy()`.
       `frontend/app/route-lazy.ts` exports a `lazyPage` helper that wraps `React.lazy` with a named export extractor. This is used for 12 routes in `router.tsx`. It is not dead code — keep it.

- [ ] 20. Remove the demo-only `overview.tsx` backend fetch ($0 impact, confirmed unused by backend).
       `frontend/components/app/overview.tsx` reads from `useAppState()` which is backed by `store.ts` (local demo store, no backend fetch). The dashboard page renders `<Overview />` for all roles but `DashboardHome` in `router.tsx` renders `<WorkspaceOverview role={...}>` from `access-pages.tsx` for authenticated users. The `Overview` component is unreachable for authenticated CLIENT/FREELANCER/ADMIN users since `DashboardHome` redirects them to `WorkspaceOverview`. Confirm by grepping all `Overview` usages:
       - `app/dashboard/page.tsx` exports `DashboardPage` which renders `<Overview />`.
       - `router.tsx` renders `<DashboardHome>` at `/dashboard` index which renders `<WorkspaceOverview>` — it does **not** render the page-level `DashboardPage`. The `DashboardPage` file is not imported in `router.tsx`.
       The file `app/dashboard/page.tsx` and `components/app/overview.tsx` are therefore dead code for the authenticated app. Delete both files.
       Files: `frontend/app/dashboard/page.tsx`, `frontend/components/app/overview.tsx`
       Verify: `cd frontend && npm run build` succeeds with no missing import errors.

- [ ] 21. Remove unreachable redirect page `implementation-plan/page.tsx`.
       `frontend/app/dashboard/clarification-sessions/[sessionId]/implementation-plan/page.tsx` just redirects to the feasibility URL. The route `/implementation-plan` is registered in `router.tsx` for `CLIENT | FREELANCER | ADMIN`. This redirect page may still be needed for direct deep-links. Retain it but confirm it has no test coverage and is intentional.
       No deletion.

---

## FEAT-007 · Error Isolation & Observability

- [ ] 22. Wrap each section in `ProjectProgressWorkspace` with independent error state.
       Currently `loadAll` sets a single `error` state for all tabs. If `getProjectPayments` fails, the entire workspace shows an error overlay. Split into per-section error states: `paymentsError`, `chatError`, `timelineError`. Each tab renders its own error message inline rather than blocking the full workspace.
       Files: `frontend/components/app/project-progress-workspace.tsx`
       Verify: `cd frontend && npm run build` succeeds.

- [ ] 23. Add a React error boundary around heavy async sections.
       Create `frontend/components/ui/section-error-boundary.tsx` — a simple class-based `ErrorBoundary` that renders a "This section failed to load" fallback instead of crashing the whole page.
       Wrap `<FeasibilityDashboard>`, `<ProjectPhaseTimeline>`, and `<FreelancerAssignmentPanel>` in the boundary.
       Files: `frontend/components/ui/section-error-boundary.tsx`, `frontend/components/app/clarification-session.tsx`, `frontend/app/dashboard/clarification-sessions/[sessionId]/feasibility/page.tsx`
       Verify: `cd frontend && npm run build` succeeds.

- [ ] 24. Add structured logging for encryption failures in `project_chat_service._extract_project_context`.
       The existing `except EncryptionError` block logs `warning` but does not include the `error_code` or `brief_id`. Add structured log fields:
       ```python
       logger.warning(
           "brief_decrypt_failed session_id=%s brief_id=%s error_type=%s",
           session_id, brief_id, type(exc).__name__,
       )
       ```
       Files: `backend/app/services/project_chat_service.py`
       Verify: `cd backend && python -m pytest tests/ -q` — all pass.

---

## FEAT-008 · Regression Tests

- [ ] 25. Add regression test for Bug A (AAD expansion).
       In `backend/tests/test_freelancer_timeline_and_encryption.py` (existing encryption test file), add a test `test_decrypt_brief_uses_brief_id_as_alternate_aad`:
       - Encrypt a brief doc where `brief_id = "BR-TESTID"` and `clarification_session_id = "sess-uuid-1"` → AAD = `"brief:BR-TESTID"`.
       - Create a second doc with the same ciphertext but `brief_id = "sess-uuid-1"` (simulating an older document where brief_id was the session UUID).
       - Assert `decrypt_brief_document` succeeds for both documents without raising `EncryptionError`.
       Files: `backend/tests/test_freelancer_timeline_and_encryption.py`
       Verify: `cd backend && python -m pytest tests/test_freelancer_timeline_and_encryption.py -q` — new test passes.

- [ ] 26. Add regression test for Bug C (string deliverables coercion).
       In `backend/tests/test_implementation_plan_service.py`, add `test_normalize_plan_output_handles_string_deliverable`:
       - Build a raw phase dict: `{"id": "PHASE-01", "order": 1, "name": "Setup", "objective": "Get started on the project foundation.", "tasks": ["Set up environment"], "deliverables": "Signed scope deliverable package", "acceptance_criteria": ["All checks pass"], "depends_on": [], "related_requirement_ids": ["REQ-001"]}`.
       - Call `_normalize_plan_output({"phases": [raw_phase], "summary": "A valid plan summary for testing."}, context={"confirmed_requirements": [{"id": "REQ-001"}]})`.
       - Assert the result has exactly one phase with `deliverables` being a list of one valid string (length ≥ 3).
       Files: `backend/tests/test_implementation_plan_service.py`
       Verify: `cd backend && python -m pytest tests/test_implementation_plan_service.py -q` — new test passes.

---

## Digest

| File | Block | Test | Verified today |
|------|-------|------|----------------|
| `backend/app/core/encryption.py` | `decrypt_brief_document` (lines ~215–244) — `alt_aads` construction | `tests/test_freelancer_timeline_and_encryption.py`, `tests/test_security_controls.py` | Builds, encryption tests pass |
| `backend/app/services/feasibility_service.py` | `_load_linked_brief` (~113–130), `assess_clarification_session_feasibility` insert path (~295–300) | `tests/test_feasibility_service.py` | Builds |
| `backend/ai_engine/app/nodes/implementation_plan.py` | `_clean_str_list` (lines 10–22) | `tests/test_implementation_plan_service.py` | Builds |
| `backend/app/schemas/implementation_plan_schema.py` | `GeminiImplementationPhaseDraft` (lines ~88–98) | `tests/test_implementation_plan_service.py` | Builds |
| `backend/app/database/mongodb.py` | `_create_indexes` — feasibility_reports compound index (line ~83) | All DB-touching tests | Builds |
| `backend/app/services/project_chat_service.py` | `list_my_chat_threads` session query projection (~112), `_extract_project_context` logging (~46) | `tests/test_freelancer_timeline_and_encryption.py` | Builds |
| `backend/app/services/feasibility_service.py` | `_list_session_reports` projection, `get_clarification_session_feasibility` fast path | `tests/test_feasibility_service.py` | Builds |
| `backend/app/services/implementation_plan_service.py` | `_current_material` context cap (~90–165), `generate_timeline_from_executed_agreement` async fix (~1298–1420) | `tests/test_implementation_plan_service.py`, `tests/test_freelancer_timeline_and_encryption.py` | Builds |
| `backend/app/services/project_progress_service.py` | `activate_executed_agreement_resilient` async update if `impl_service` goes async (~line 215) | `tests/test_implementation_plan_service.py` | Builds |
| `backend/app/api/routes/project_progress_routes.py` | `start_working_route` async if service goes async | None | Builds |
| `frontend/components/app/clarification-session.tsx` | `useEffect` dep arrays (lines ~390–420), focus refetch debounce (~477), state reducer, lazy FeasibilityDashboard | Manual build check | `npm run build` |
| `frontend/lib/clarification-api.ts` | `getClarificationSession`, `getSessionFeasibility`, `getClarificationBrief` — add `signal?` param | Manual build check | `npm run build` |
| `frontend/components/app/project-progress-workspace.tsx` | Per-section error state (lines ~65–90) | Manual build check | `npm run build` |
| `frontend/components/ui/section-error-boundary.tsx` | New file | Manual build check | `npm run build` |
| `frontend/app/dashboard/page.tsx` | Delete (dead code — not imported by router) | Build check for no import errors | `npm run build` |
| `frontend/components/app/overview.tsx` | Delete (dead code — not reachable by authenticated users) | Build check for no import errors | `npm run build` |
| `backend/tests/test_freelancer_timeline_and_encryption.py` | New test `test_decrypt_brief_uses_brief_id_as_alternate_aad` | `pytest tests/test_freelancer_timeline_and_encryption.py` | Builds |
| `backend/tests/test_implementation_plan_service.py` | New test `test_normalize_plan_output_handles_string_deliverable` | `pytest tests/test_implementation_plan_service.py` | Builds |

**Build commands:**
- Backend: `cd /Users/adityak/Projects/BriefReady/backend && python -m pytest tests/ -q`
- Frontend: `cd /Users/adityak/Projects/BriefReady/frontend && npm run build`

**No external dependencies to install.** All changes use existing imported modules.
