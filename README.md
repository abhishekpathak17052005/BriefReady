<img src="frontend/public/briefready-logo.png" alt="BriefReady logo" width="72" />

# BriefReady

Turn a client request into an evidence-backed project brief, agree on the work with a freelancer, and track delivery in one workspace.

**Round 3 hackathon submission** · [Judge demo](https://briefready-judge-demo.onrender.com/sign-in) · [Local setup](#run-locally) · [Testing and results](#testing-and-results)

## The problem

Clients often describe what they want before details such as scope, deadlines, dependencies, and acceptance criteria are settled. Freelancers need those decisions to estimate the work and deliver it. BriefReady is for clients commissioning software, independent freelancers, and leads representing small development teams.

BriefReady classifies requirements as **confirmed**, **unclear**, or **missing**. It checks source quotes using exact or normalized text matching, downgrades unsupported confirmations, and records client answers alongside the original request. The resulting brief and feasibility report give both parties a shared starting point. [Evidence validator](backend/app/integrations/evidence_integration.py) · [Clarification service](backend/app/services/clarification_session_service.py)

## Judge walkthrough and live automation

**Hosted walkthrough.** Open the [judge demo sign-in page](https://briefready-judge-demo.onrender.com/sign-in). Choose **Demo client** in one tab and **Demo freelancer** in a second tab of the same browser profile. The judge demo provisions a private sample project for that browser and issues separate sessions for the two roles. No shared password is required. The seed creates an already-assigned sample project for a quick look at the workspace. Create a new project to demonstrate the full proposal and agreement flow. [Demo provisioner](backend/app/data/public_demo.py) · [Role-specific sign-in](backend/app/api/routes/auth_routes.py) · [Demo configuration](render.demo.yaml)

| Step | What to show | What BriefReady does |
| --- | --- | --- |
| 1. Scope and brief | **Client:** Open **Create Project**, pick a sample or enter a request, answer the clarification questions, generate the brief, and run feasibility. | Tracks open and confirmed requirements and saves the brief and feasibility report. [Clarification routes](backend/app/api/routes/clarification_session_routes.py) · [Feasibility routes](backend/app/api/routes/feasibility_routes.py) |
| 2. Discovery | **Client:** Open **Freelancer Marketplace** or the project’s freelancer selection page, find **Demo Freelancer**, and open a proposal for the new project. | Filters available providers and can suggest matches based on the project. [Marketplace](frontend/components/app/freelancer-discovery.tsx) · [Matching service](backend/app/services/freelancer_matching_service.py) |
| 3. Proposal and negotiation | **Client:** Review scope, budget, timeline, and milestone terms, then send the proposal. **Freelancer:** Open **Project Requests** and respond or counter. Use proposal chat and accept the agreed offer. | Saves proposal drafts and commercial terms, records offer decisions, and gives both parties a negotiation thread. [Client proposal workspace](frontend/components/app/client-proposal-workspace.tsx) · [Project request routes](backend/app/api/routes/project_request_routes.py) |
| 4. Agreement and activation | Generate the agreement from the accepted terms. Both parties review the same version. Freeze the final version and sign first in one role, then the other. | Rejects stale-version signatures. One signature leaves the agreement partially signed. Both current-version signatures execute the agreement and trigger project activation. [Agreement workspace](frontend/components/app/agreement-workspace.tsx) · [Signing and activation test](backend/tests/test_client_freelancer_e2e_workflow.py) |
| 5. Delivery and review | Open **Project Progress**. Review and approve the timeline if it is still a draft. Use project chat, submit a phase as the freelancer, and request a revision or approve as the client. Complete the phases to leave a rating. | Tracks phase progress, records submissions and decisions, advances eligible milestone obligations after delivery conditions are met, and makes completed-project ratings available to the marketplace. [Timeline UI](frontend/components/app/project-phase-timeline.tsx) · [Delivery service](backend/app/services/project_progress_service.py) · [Review service](backend/app/services/implementation_plan_service.py) |

**Run the workflow automation live.** From `backend/`, after installing the [test dependencies](#testing-and-results), run:

```powershell
python -m pytest -vv tests/test_client_freelancer_e2e_workflow.py tests/test_public_demo.py
```

The checked-in automation creates separate cookie-backed client and freelancer sessions, submits and negotiates a proposal, checks stale and partial signing, activates the project, approves delivery, and checks messaging and access isolation. It uses FastAPI’s in-process test client, in-memory database collections, and mocked external integrations. This run needs no provider credentials and moves no money. [Workflow automation](backend/tests/test_client_freelancer_e2e_workflow.py) · [Demo session tests](backend/tests/test_public_demo.py)

For this README review, the hosted sign-in page and the [demo availability endpoint](https://briefready-judge-demo.onrender.com/api/v1/auth/public-demo) returned HTTP 200 and the endpoint reported that demo access was enabled. The full hosted browser journey and the active deployment revision remain unverified.

## Feature status

**Working** means the stated scope passed a targeted local check. **Partial** means a material part of the feature remains limited. **Implemented · unverified** means the code is present and the listed behavior was outside the verified scope.

| Feature | Status | Scope and evidence |
| --- | --- | --- |
| Client and freelancer workspaces | **Working · isolated API** | Client project creation, freelancer invitations and responses, project visibility after activation, and rejection of unrelated users. [Workflow test](backend/tests/test_client_freelancer_e2e_workflow.py) |
| Clarification, project brief, and feasibility | **Working · isolated API** | Requirement status, client answers, editable briefs, and feasibility assessments. Generated responses are mocked in the workflow test. The evidence suite exercises quote validation separately. [Brief routes](backend/app/api/routes/clarification_session_routes.py) · [Feasibility routes](backend/app/api/routes/feasibility_routes.py) · [Evidence tests](backend/tests/test_evidence_validation.py) |
| Freelancer Marketplace | **Working · isolated API** | Discovery by name, domain, skills, technologies, experience, provider type, and completed-project ratings. Team listings use a designated lead account. [Directory](backend/app/services/freelancer_directory_service.py) · [Matching tests](backend/tests/test_freelancer_matching.py) |
| Proposals and negotiation | **Working · isolated API** | Drafts, submitted work proposals, offer and counteroffer decisions, and agreed terms for the project agreement. [Request routes](backend/app/api/routes/project_request_routes.py) · [Workflow test](backend/tests/test_client_freelancer_e2e_workflow.py) |
| **Messaging** | **Working · isolated API** | Proposal chat supports negotiation. Project chat continues in the active workspace, with read state and participant access checks. [Proposal messaging routes](backend/app/api/routes/project_request_routes.py) · [Project chat routes](backend/app/api/routes/project_chat_routes.py) · [Workflow test](backend/tests/test_client_freelancer_e2e_workflow.py) |
| **Project Agreements** | **Working · isolated API** | Versioned review, final-version freeze, stale signature rejection, partial signing, and activation after both parties sign the current version. Acceptance is recorded through an authenticated session. [Agreement routes](backend/app/api/routes/project_agreement_routes.py) · [Signature adapter](backend/app/integrations/signature_provider.py) · [Workflow test](backend/tests/test_client_freelancer_e2e_workflow.py) |
| Timeline, milestones, and delivery | **Working · isolated API** | Phase tracking, submissions, revisions, approvals, milestone changes and disputes, and a rating after delivery. [Timeline routes](backend/app/api/routes/implementation_plan_routes.py) · [Milestone tests](backend/tests/test_milestone_system.py) · [Progress tests](backend/tests/test_project_progress_and_payments.py) |
| Notifications | **Working · in-app** | In-app notifications and read state passed in the workflow test. Optional Resend email delivery was disabled for that test and remains unverified in a deployed environment. [Notification service](backend/app/services/notification_service.py) · [Workflow test](backend/tests/test_client_freelancer_e2e_workflow.py) |
| Milestone payments | **Partial** | Agreement-derived amounts, a Razorpay adapter, and fake-gateway tests. Live checkout, settlement, refunds, and payouts are unverified. [Payment service](backend/app/services/payment_service.py) · [Payment tests](backend/tests/test_project_progress_and_payments.py) |
| Freelancer cost proposals | **Implemented · unverified** | Freelancers price workstreams from feasibility. Clients can review and decide on the estimate. An estimate records the proposed cost and does not collect payment. [Cost estimate UI](frontend/components/app/freelancer-cost-estimate.tsx) · [Estimate routes](backend/app/api/routes/feasibility_routes.py) |
| Additional scoping tools | **Implemented · unverified in the judge workflow** | PRD roles and user workflows, structured inputs, file and reference URL inputs, and proposal meeting coordination. Extraction depends on file type and configured services. [PRD workflow service](backend/app/services/prd_workflow_service.py) · [Project input routes](backend/app/api/routes/project_input_routes.py) · [Meeting routes](backend/app/api/routes/meeting_routes.py) |
| Accounts and administration | **Working · targeted authentication checks** | Account sessions, role checks, and separate judge demo sessions passed. Password reset and optional email OTP have API routes. The admin UI and live email were outside the judge workflow test. [Auth tests](backend/tests/test_auth.py) · [Demo tests](backend/tests/test_public_demo.py) · [Admin routes](backend/app/api/routes/admin_routes.py) |

## Round 2 commitments

### Project Timeline Dashboard

Delivered a shared progress dashboard showing phase status, progress, upcoming deadlines, and the next payment milestone. The delivery workflow supports generating or retrying a timeline, approving a draft plan, submitting phase work, requesting revisions, and approving delivery. The isolated tests exercised sequential delivery and confirmed that approvals update progress. Scheduled deadline reminders and a full hosted browser walkthrough remain unverified. [Progress dashboard](frontend/components/app/project-progress-overview.tsx) · [Progress routes](backend/app/api/routes/project_progress_routes.py) · [Delivery tests](backend/tests/test_project_progress_and_payments.py)

### Milestone-Based Payments

Delivered milestone obligations tied to agreed amounts and delivery conditions, plus Razorpay code for order creation, callback signature verification, webhook processing, refunds, and linked-account transfers. Transfers depend on Razorpay Route and an active linked freelancer payout account. Hosted checkout also depends on the Razorpay browser SDK being present. [Razorpay adapter](backend/app/integrations/payment_gateway.py) · [Payment service](backend/app/services/payment_service.py) · [Checkout UI](frontend/components/app/project-progress-workspace.tsx)

The tests use a fake gateway and cover a ₹12,000 order, rejected and accepted verification, duplicate webhook handling, and a refund. **No money moves in these tests.** The application has no documented user-facing payment simulation mode. Live checkout, settlement, refunds, and payouts are **unverified and outside the judge demo path**. [Fake-gateway test](backend/tests/test_project_progress_and_payments.py) · [Environment template](backend/.env.example)

### Freelancer Marketplace

Delivered search, filters, profile and portfolio previews, project-based recommendations, rating summaries, and proposal entry points. Matching ranks project fit using profile and portfolio evidence, falls back to matching literal profile terms when AI extraction fails, and uses completed-project ratings to break fit ties. A team listing is managed by one freelancer lead, who receives proposals, negotiates terms, signs the agreement, and holds project access. The ratings shown for a team are ratings of its lead. [Directory service](backend/app/services/freelancer_directory_service.py) · [Matching service](backend/app/services/freelancer_matching_service.py) · [Team profile editor](frontend/components/app/profile-pages.tsx)

## Architecture and data flow

```mermaid
flowchart LR
    Roles["Client and freelancer"] --> UI["React workspace"]
    UI <-->|"JSON, session cookies, CSRF"| API["FastAPI"]
    API <--> DB[("MongoDB")]
    API --> AI["Gemini and evidence validation"]
    AI -.-> Groq["Optional Groq fallback"]
    AI -.-> BERT["Optional BERT completeness analysis"]
    API -.-> Retrieval["Optional Gemini embeddings and Qdrant retrieval"]
    API -.-> Mail["Optional Resend email"]
    API -.-> Payments["Razorpay adapter when configured"]
```

| Layer | Implementation |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, React Router, Tailwind CSS, and Framer Motion. JSON API requests use cookies and send a CSRF token for mutations. [Package manifest](frontend/package.json) · [Routes](frontend/app/router.tsx) · [API client](frontend/lib/clarification-api.ts) |
| Backend and storage | FastAPI, Uvicorn, Pydantic, and PyMongo. MongoDB stores accounts and sessions, projects, briefs, feasibility, proposals, agreements, delivery records, chats, notifications, and payment records. Uploaded files are stored on the backend filesystem, with metadata in MongoDB. [API entry point](backend/app/main.py) · [Database](backend/app/database/mongodb.py) · [Uploads](backend/app/services/project_input_service.py) |
| AI and retrieval | Gemini handles structured generation. The model wrapper can fall back to a second Gemini model and, when configured, Groq. BERT completeness analysis and approved-reference retrieval using Gemini embeddings and Qdrant are optional. The evidence validator checks model-proposed citations against source text. [Model wrapper](backend/ai_engine/app/llm/gemini.py) · [Brief workflow](backend/ai_engine/app/workflows/brief_workflow.py) · [Evidence validator](backend/app/integrations/evidence_integration.py) · [Retrieval configuration](backend/README.md#environment) |
| External delivery | Resend sends configured email. The Razorpay adapter handles configured payment operations. Default agreement acceptance uses an authenticated session. [Email integration](backend/app/integrations/email_integration.py) · [Payment adapter](backend/app/integrations/payment_gateway.py) · [Signature adapter](backend/app/integrations/signature_provider.py) |

## Run locally

Use Git, **Python 3.12 or 3.13**, **Node.js 22**, and **pnpm 12.6.0**. The Docker build uses Python 3.12 and Node 22. The frontend manifest pins the pnpm version. For the live scoping workflow, use a MongoDB Atlas database for your demo and a Gemini API account with access to the configured model. [Dockerfile](Dockerfile) · [Frontend manifest](frontend/package.json) · [Backend guide](backend/README.md)

### 1. Clone and configure the backend

```powershell
git clone https://github.com/abhishekpathak17052005/BriefReady.git
cd BriefReady/backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

On macOS or Linux, activate the environment with `source .venv/bin/activate` and create the file with `test -f .env || cp .env.example .env`. Store credentials in your local `backend/.env`. Use [the template](backend/.env.example) and leave unused optional integrations empty.

| Needed for | Settings |
| --- | --- |
| Accounts and saved projects | `MONGODB_URI`, `MONGODB_DATABASE`. Use a dedicated test database and allow the machine running the API to reach it. The API creates its indexes at startup. [MongoDB connection](backend/app/database/mongodb.py) |
| AI clarification, briefs, and feasibility | `GEMINI_API_KEY`, with `GEMINI_MODEL` if you need to select a model available to your account. `GROQ_API_KEY` enables optional fallback. [AI settings](backend/ai_engine/app/config/settings.py) |
| Local demo buttons, optional | Set `APP_ENV` to `development`, enable `ENABLE_DEMO_ACCOUNTS`, and supply your own `DEMO_CLIENT_PASSWORD` and `DEMO_FREELANCER_PASSWORD`. Run `python scripts/seed_demo_accounts.py` from `backend/` if you want to seed them explicitly. Existing accounts are preserved. [Demo seeder](backend/scripts/seed_demo_accounts.py) · [Backend demo instructions](backend/README.md#seed-demo-accounts-optional) |
| Optional services | `RESEND_API_KEY` and `RESEND_FROM_EMAIL` enable email. `QDRANT_URL`, `QDRANT_API_KEY`, and `KNOWLEDGE_SIMILARITY_THRESHOLD` configure approved-reference retrieval. BERT requires the optional [dependency file](backend/requirements-bert.txt), model setup, and `BERT_COMPLETENESS_ENABLED`. Leave payment credentials empty for the judge walkthrough. [Environment template](backend/.env.example) · [Backend guide](backend/README.md#environment) |

Start the backend from `backend/` with the virtual environment active.

```powershell
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

### 2. Start the frontend

In a second terminal, start from the repository root. If pnpm is missing, run `npm install --global pnpm@12.6.0`. If you already use Corepack, it can select the project’s pinned version instead.

```powershell
cd frontend
pnpm install --frozen-lockfile
pnpm dev
```

Open [local sign-in](http://localhost:5173/sign-in). Use the configured demo buttons or register a Client and a Freelancer in two browser profiles so they can keep separate local sessions. Vite proxies `/api` to the local backend. Set `VITE_API_PROXY_TARGET` only if the local backend address differs. The optional [frontend environment template](frontend/.env.example) can be copied to `frontend/.env.local` if you need overrides. [Vite proxy](frontend/vite.config.ts) · [Frontend guide](frontend/README.md#local-environment)

Use [Swagger](http://localhost:8000/docs) for routes and [service health](http://localhost:8000/api/v1/health/services) for dependency status. A successful `/health` confirms that the API process is running. Check MongoDB separately before testing sign-in, and confirm Gemini configuration before generating a brief. [Health routes](backend/app/api/routes/health_routes.py)

### Deployment configuration

[`render.demo.yaml`](render.demo.yaml) provisions a same-origin judge demo with a dedicated database, using the root [Dockerfile](Dockerfile). [`render.yaml`](render.yaml) configures a separate static frontend and API origin. For split hosting, set `VITE_API_BASE_URL` at build time and configure the exact frontend origin in the backend `CORS_ORIGINS`. The [frontend guide](frontend/README.md#production-deployment-on-render) covers cookies for split hosting. The [backend guide](backend/README.md#render-backend-deployment) covers a native Render backend.

## Testing and results

Run the focused suites from a fresh checkout or dedicated test environment without service credentials in dotenv files or the shell. The workflow and fake-gateway tests use local fixtures.

```powershell
# From backend/, with the virtual environment active
python -m pip install pytest pytest-asyncio httpx
python -m pytest -q tests/test_auth.py tests/test_public_demo.py tests/test_security_hardening.py tests/test_freelancer_matching.py tests/test_client_freelancer_e2e_workflow.py tests/test_project_progress_and_payments.py tests/test_milestone_system.py tests/test_evidence_validation.py
python -m pytest -q tests/test_freelancer_assignments.py tests/test_profiles_and_availability.py
```

```powershell
# From frontend/
node --test --test-concurrency=1 tests/project-requests.test.mjs tests/security-controls.test.mjs tests/proposal-workflow-resume.test.mjs
pnpm build
```

| Check | Observed result at application commit `ccc42d0` |
| --- | --- |
| Focused backend suite | **66 passed**, plus **7 subtests passed**. The local verification runner skipped dotenv, blocked outbound connections, and supplied an async hook because `pytest-asyncio` was unavailable in the existing environment. Pytest reported three plugin/configuration warnings. [Core workflow test](backend/tests/test_client_freelancer_e2e_workflow.py) · [Payment tests](backend/tests/test_project_progress_and_payments.py) |
| Assignment and availability suite | **4 passed, 5 failed.** Three cases expect direct assignment to succeed and receive HTTP 422. Two audit rollback cases expect HTTP 503 but receive HTTP 409. The current product flow uses proposals and agreement activation. [Assignment tests](backend/tests/test_freelancer_assignments.py) · [Availability tests](backend/tests/test_profiles_and_availability.py) |
| Focused frontend suite | **10 passed**, covering marketplace rendering and API wiring, role-specific requests, and proposal navigation. [Marketplace tests](frontend/tests/project-requests.test.mjs) · [Auth tests](frontend/tests/security-controls.test.mjs) · [Proposal tests](frontend/tests/proposal-workflow-resume.test.mjs) |
| Production frontend build | **Passed.** Vite reported a chunk-size warning. [Build script](frontend/package.json) |
| Hosted browser workflow | **Unverified as a complete journey.** The hosted HTTP checks verified sign-in page reachability and demo availability only. [Public demo endpoint](https://briefready-judge-demo.onrender.com/api/v1/auth/public-demo) |

## Privacy and security

- Passwords use Argon2. The API uses HttpOnly session cookies, hashed server-side session tokens, CSRF checks with origin validation, and rate limits on sensitive flows. Access to project data is scoped by role, owner, or assignment. [Auth helpers](backend/app/core/security.py) · [Session authentication](backend/app/security/authentication.py) · [Request dependencies](backend/app/api/dependencies.py) · [Project access rules](backend/app/security/resource_access.py)
- AES-GCM protects selected stored fields, including project chat content and parts of briefs and agreements. The project deletion service checks legal and financial retention conditions before removing records. [Encryption helpers](backend/app/core/encryption.py) · [Chat storage](backend/app/services/project_chat_service.py) · [Project deletion](backend/app/services/project_deletion_service.py)
- Use sample data for judging. AI providers can receive project text or supported files used for generation. Production processing regions, provider retention settings, and backup expiry remain unverified. [Project input service](backend/app/services/project_input_service.py) · [Privacy documentation](frontend/lib/legal/privacy-ai-content.ts)

## Known limitations and roadmap

| Priority | Current limitation | Next step |
| --- | --- | --- |
| 1 · Demo reliability | The hosted journey has not been verified from sign-in through delivery. Five legacy assignment tests fail. | Add a browser smoke test covering both demo roles, proposal chat, agreement activation, and a delivery approval. Update assignment and rollback tests for the current workflow. [Demo tests](backend/tests/test_public_demo.py) · [Assignment tests](backend/tests/test_freelancer_assignments.py) |
| 2 · Payments | The fake-gateway tests exercise payment states. Hosted checkout and money movement remain unverified. | Verify SDK loading, sandbox checkout, idempotency, webhooks, refunds, and linked-account settlement before any live rollout. [Checkout UI](frontend/components/app/project-progress-workspace.tsx) · [Payment tests](backend/tests/test_project_progress_and_payments.py) |
| 3 · Delivery operations | In-app notifications are tested. Resend delivery, scheduled deadline reminders, and deployment upload durability are unverified. | Verify email with a test recipient, test timeline retry on the deployed revision, and configure durable file storage before relying on uploads across redeploys. [Notifications](backend/app/services/notification_service.py) · [Activation routes](backend/app/api/routes/project_progress_routes.py) · [Upload storage](backend/app/services/project_input_service.py) |
| 4 · Team collaboration | A single freelancer lead represents each marketplace team. | Add member invitations, per-project permissions, and team-level ratings if shared team delivery is needed. [Team schema](backend/app/schemas/auth_schema.py) · [Project access](backend/app/security/resource_access.py) |

## Further reading

- [Backend setup, API, and troubleshooting](backend/README.md)
- [Frontend and Render deployment guide](frontend/README.md)
- [Project requirements and design context](prd.md)
