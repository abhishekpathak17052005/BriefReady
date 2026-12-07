# Backend resource authorization

Clarification sessions are the project roots. Newly created sessions store the authenticated actor's ID as `owner_id` and begin with an empty `assigned_freelancer_ids` list. MongoDB indexes both fields for scoped lookups.

`GET /api/v1/clarification-sessions` lists projects with `offset` (default 0), `limit` (default 20, maximum 100), optional `status=in_progress|complete`, and an admin-only-in-effect `scope=all|owned|legacy` filter. CLIENT results are scoped to `owner_id` from the authenticated session; FREELANCER results are scoped to explicit assignment; ADMIN results include all records, including legacy ownerless sessions by default. The response contains only public project summary fields and pagination metadata. A caller-supplied `owner_id` is never used.

`GET /api/v1/freelancers` is available to authenticated CLIENT and ADMIN users and returns paginated active FREELANCER profiles with only `id` and `full_name`. `GET /api/v1/clarification-sessions/{session_id}/assignments` is limited to the project owner or ADMIN and returns safe display profiles for its assigned freelancers. `PUT /api/v1/clarification-sessions/{session_id}/assignments` replaces assignments; an empty `assigned_freelancer_ids` array revokes all. Each target must be an active freelancer. Assignment reads and writes require project owner/admin authorization; writes require CSRF validation.

| Role | Session and child-resource access |
| --- | --- |
| CLIENT | Read and work on owned sessions; only the owner can submit client answers or update freelancer assignments. |
| FREELANCER | Read and work on sessions whose `assigned_freelancer_ids` include their authenticated user ID. They cannot submit client answers or alter assignments. |
| ADMIN | Explicit global access, including ownerless legacy sessions. Assignment actions are logged with actor and session IDs. |

Project-scoped business operations return 404 when a session is missing, ownerless for a normal user, or not owned/assigned to the caller. Authorization is checked before each service operation and service queries and revision writes include the caller's ownership/assignment scope. Brief versions and feasibility reports are loaded only after access to their parent session is established and are queried with that parent session ID.

The owner and assignment fields are internal persistence data. They are stripped from session, brief, and feasibility response construction and are not included in AI contexts. The assignment endpoint is `PUT /api/v1/clarification-sessions/{session_id}/assignments`; its body replaces the full assignment set:

```json
{"assigned_freelancer_ids":["active-freelancer-user-id"]}
```

Only the client owner or an admin may call it, it requires the CSRF header, and each target must be an active FREELANCER. Admin provisioning remains server-side. There is no legacy ownership adoption endpoint in this stage; normal users cannot access ownerless legacy sessions, while admins can review a legacy session when they know its ID.

The standalone `POST /api/v1/briefs/generate` endpoint is limited to CLIENT and ADMIN users. Persisted briefs from that path receive an internal `owner_id`; the response does not include it.
