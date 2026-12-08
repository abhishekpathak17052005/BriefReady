# Agent 2 Project Intelligence contract

The current Agent 2 workflow is integrated into the feasibility report. It consumes the Agent 1-to-Agent 2 contract documented in `requirements-contract-agent2.md`; it does not create a separate project-plan resource.

## Endpoints

- `POST /api/v1/clarification-sessions/{session_id}/feasibility` creates a new report version containing the feasibility assessment, cost estimate, dynamic milestone plan, and default pending approvals.
- `GET /api/v1/clarification-sessions/{session_id}/feasibility` returns the latest report and computes staleness from the session/brief context.
- `GET /api/v1/clarification-sessions/{session_id}/feasibility/history` returns preserved report versions.
- `PATCH /api/v1/clarification-sessions/{session_id}/feasibility/approvals` records owner/admin recommendation decisions or client/freelancer plan approvals on the selected report version.

All endpoints use the existing parent-session access rules. Report history is versioned under the clarification session. Recommendation decisions do not alter confirmed requirements. Scope changes still require clarification and client approval.

## Pricing inputs and behavior

Pricing is optional. A request can provide either a detailed `rate_config` (currency, source, role-specific hourly rates, and optional monthly maintenance rate) or `hourly_rate_override` plus `hourly_rate_currency`. The hourly override is a client-entered planning rate applied to labor categories. The API does not use a default market rate.

When no rate is supplied, the report includes effort and milestone estimates but monetary labor totals are null and marked `rate_configuration_missing`. Historic reports created with implicit legacy rates have those monetary values hidden when returned; stored records are not migrated on read.

Hosting, AI usage, and third-party provider fees are vendor and usage dependent. They are returned as recurring cost lines with `pricing_status: quote_required` and no amount. A client-provided hourly card can price optional maintenance only when its monthly maintenance rate is explicitly set.

## Scope and milestones

Cost sizing and milestones derive from confirmed requirements, explicit constraints, and client-approved decisions in Agent 1's structured contract. Open requirements/questions are surfaced as clarification items and make the estimate provisional; they are not treated as confirmed scope. Milestones are scope-driven and include dependencies, deliverables, acceptance criteria, duration, and suggested payment allocations. Payment percentages remain suggestions and require agreement from both parties; no payment processing is implemented.
