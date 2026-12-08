# Freelancer discovery and recommendation contract

This integration uses Phase 1's `freelancer_profiles` fields and the existing active freelancer directory. It does not add or duplicate profile endpoints.

## Discovery

`GET /api/v1/freelancers` and compatibility alias `GET /api/v1/users/freelancers` require an authenticated CLIENT or ADMIN. Both return only ACTIVE user accounts whose profile availability is not INACTIVE. A missing profile availability field follows Phase 1's ACTIVE default.

Query parameters: `offset` (0–100000), `limit` (1–100), `search` (name, max 120 chars), `domain` (matches primary or secondary domain), comma-separated `skills` and `technologies` (maximum 10 terms each; all terms must match), and `min_experience` / `max_experience` (0–60 years). Minimum cannot exceed maximum. Results are sorted by full name and ID before pagination.

Each directory item includes public profile identity, photo/headline, domains, skills, technologies/tools, years of experience, preferred project types, and up to three portfolio previews. It omits email, credentials, account/session metadata, availability preferences, and private client project data. Profile details remain available through the existing public profile endpoint.

## Recommendations

`POST /api/v1/freelancers/recommendations` requires an authenticated CLIENT or ADMIN and accepts `{ "project_description": "..." }` with 20–5000 non-whitespace characters. The submitted description is processed for the request only; it is not persisted or indexed.

Gemini returns structured fields for domain, project type, explicitly stated skills/technologies, separate optional suggestions, complexity indicators, and a clearly stated minimum experience requirement. The API never writes these hints to project requirements. Gemini/provider/schema failures are logged by exception type only and trigger a deterministic fallback that recognizes literal profile terms in the submitted description. The fallback emits only explicitly matched terms and no inferred suggestions.

Recommendations use active profile records only. The internal deterministic ordering formula is: profile-domain match +3; portfolio-domain match +2; each explicitly stated matching skill or technology +2; each AI-suggested matching skill or technology +1; preferred project-type match +1; meeting the explicitly stated minimum experience +1, or a reported experience below that minimum -2. Missing experience is not treated as a match. Portfolio technology/domain overlap counts as evidence. These points are used only for ordering; the API and UI do not return percentages or scores. Reasons name the profile evidence and distinguish AI-suggested terms from stated needs. No ratings or reputation values are generated because no verified review source exists.

Qdrant is not used for this matching pass. The current collection stores approved knowledge documents, and deterministic structured-field matching plus Gemini extraction is sufficient for the initial recommendation experience. No profile data is written to Qdrant; directory and matching remain available when Qdrant is unavailable.

## Privacy and authorization

Discovery and recommendation routes use the shared CLIENT/ADMIN backend dependency. Candidate lookup is restricted to `role=FREELANCER`, `status=ACTIVE`, and non-INACTIVE availability. Response models whitelist public professional fields. Freelancer assignments and access to existing project resources are unchanged by availability or recommendation results.
