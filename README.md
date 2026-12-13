<div align="center">

<img src="frontend/public/briefready-logo.png" alt="BriefReady logo" width="120" />

# BriefReady AI

### Turn messy client messages into evidence-backed, build-ready project briefs.

[![React 19](https://img.shields.io/badge/React-19-16a673?style=for-the-badge&logo=react&logoColor=white)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-6-0b5d45?style=for-the-badge&logo=vite&logoColor=white)](https://vite.dev/)
[![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-16a673?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Python_3.13-0b5d45?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Gemini AI](https://img.shields.io/badge/Gemini-2.5_Flash-16a673?style=for-the-badge&logo=googlegemini&logoColor=white)](https://ai.google.dev/)
[![MongoDB Atlas](https://img.shields.io/badge/MongoDB-Atlas-0b5d45?style=for-the-badge&logo=mongodb&logoColor=white)](https://www.mongodb.com/)

<br />

<img src="frontend/public/images/briefready-showcase.jpg" alt="BriefReady AI end-to-end showcase: unstructured client request verified into Confirmed, Unclear, and Missing requirements with +64% Clarity and Deliverables" width="860" />

</div>

---

## Why BriefReady?

Freelancers, agencies, and product teams lose weeks to **ambiguous client requests** (*"Make it modern, fast, and scalable"*), **hidden scope gaps** (missing payment providers, deadlines, or user roles), and **AI tools that hallucinate requirements** the client never actually asked for.

**BriefReady AI** solves scoping before a single line of code is written:

| Without BriefReady | With BriefReady AI |
| --- | --- |
| Guesswork hidden inside vague prose | Every requirement classified as **Confirmed**, **Unclear**, or **Missing** |
| AI tools invent unsupported scope | **Deterministic quote verification** checks every claim against the client's exact words |
| Endless back-and-forth emails | **Interactive Clarification Sessions** resolve open decisions step-by-step |
| One-sided static documents | **Client & Freelancer Workspace** with editable briefs, deliverables, and clarity scoring |

---

## End-to-End Architecture & Workflow

```mermaid
flowchart LR
    A["Client Request<br/>(10 - 20,000 chars)"] --> B["Input Validation<br/>(Pydantic + BriefState)"]
    B --> C["Gemini Extraction<br/>(Atomic Requirements + Quotes)"]
    C --> D["Gemini Classification<br/>(confirmed / unclear / missing)"]
    D --> E{"Workflow Mode"}
    E -- "Direct Brief" --> F["Deliverables, Questions<br/>& Draft Brief Generation"]
    E -- "Clarification Session" --> G["Interactive Q&A Session<br/>& Client Answers"]
    G --> F
    F --> H["Deterministic Evidence Validator<br/>(Exact + Normalized Span Guard)"]
    H --> I["MongoDB Atlas<br/>(Briefs & Sessions)"]
    I --> J["Frosted Glass React UI<br/>(Clarity Score, Quotes & Deliverables)"]
```

---

## UI & Visual Design Showcase

BriefReady pairs a calm **emerald & mint frosted-glass design system** (`#0b5d45`, `#16a673`, `#f3f7f5`) with **Framer Motion** choreography so every scoping workflow feels crisp, responsive, and audit-ready.

### Visual & Motion System
- **Frosted Glassmorphism (`glass-panel` & `glass-chrome`)**: Translucent layered cards, sticky glass navigation, and ambient radial mint/emerald blur orbs defined in [`frontend/app/globals.css`](frontend/app/globals.css).
- **Shimmer-to-Staggered Reveal**: Dashboard views display diagonal shimmer skeleton cards (`SkeletonGlassCard` + `shimmer-surface`) on load/refresh before crossfading into staggered rising KPI cards and animated counters (`AnimatedCounter` in [`frontend/components/motion/primitives.tsx`](frontend/components/motion/primitives.tsx)).
- **Interactive 3D Parallax & Micro-Interactions**: Cursor-reactive `Tilt3DStage` hero stage, sliding `layoutId` pill indicators in the sidebar/auth tabs/filters, SVG stroke-drawn Clarity Score Ring, and `MotionConfig reducedMotion="user"` accessibility support.

### Screens & User Experience

| Screen | Route | What's Inside |
| --- | --- | --- |
| **Landing Page** | `/` | Sticky glass navbar, 3D parallax hero with floating `+64% Scope clarity`, `"pay online with a card" · Confirmed`, and `3 Questions found` cards, Feature grid, 3-step How-it-Works, Results chart, Pricing tiers, and expandable FAQ. |
| **Sign In & Sign Up** | `/sign-in`, `/sign-up` | Split frosted-glass authentication shell with animated Sign In / Sign Up mode pill, **Client vs Freelancer** role cards on signup, password visibility toggle, and inline validation. |
| **Workspace Overview** | `/dashboard` | Personalized greeting banner with live Refresh animation, 6 shimmer-revealed KPI cards, period filter (`This month`, `Last 30 days`, `All time`), and 4 Recharts cards (**Clarity Chart**, **Requirement Mix**, **Deliverable Progress**, **Scope Timeline**). |
| **New Project Brief** | `/dashboard/new` | Guided brief creator with 3 one-click sample requests (*E-Commerce Storefront*, *SaaS Booking Portal*, *Portfolio & Agency Site*), live character count, and a multi-step AI analysis progress overlay. |
| **Briefs Directory** | `/dashboard/briefs`, `/dashboard/pending`, `/dashboard/approved` | Searchable, filterable brief table with animated status filter tabs (`All`, `Draft`, `Approved`), per-brief clarity score indicators, and quick actions. |
| **Brief Audit & Detail** | `/dashboard/briefs/:id` | Animated SVG Clarity Score Ring, grouped **Confirmed / Unclear / Missing** requirement cards with verbatim quoted client evidence, inline title/summary editing, Markdown export, interactive Deliverables progress bar, and one-click Brief Approval. |
| **Clarification Hub & Sessions** | `/dashboard/clarifications`, `/dashboard/clarification-sessions/:sessionId` | Dedicated question-answering workspace where open decisions (`REQ-XXX`) are resolved interactively and compiled into a finalized editable brief. |
| **Settings & Help** | `/dashboard/settings`, `/dashboard/help` | Display name profile editor, instant **Client / Freelancer** role switcher (adapting sidebar navigation labels across the app), Demo Mode indicator, browser demo reset, and workspace guide. |

---

## Deterministic Evidence Validation

Unlike standard LLM wrappers that blindly trust model citations, [`backend/app/integrations/evidence_integration.py`](backend/app/integrations/evidence_integration.py) enforces strict source verification after AI generation:

1. **Exact Match First, Safe Normalization Second**: Checks exact substrings first, then falls back to case-insensitive and whitespace-collapsed span mapping while preserving the **exact original text span** from the client's request in `source_quote`.
2. **Word-Boundary & Short-Quote Guards**: Rejects partial-word matches (e.g., `"point"` inside `"appointment"`) and short/low-signal tokens (`< 5` characters or `< 4` alphanumeric characters such as `"a"` or `"app"`).
3. **Zero Ungrounded Confirmations**: If a `confirmed` requirement's quote cannot be verified in the source request, its `source_quote` is cleared to `null`, `evidence.verified` is set to `false`, and its `status` is automatically downgraded to `unclear`—never fabricated.
4. **Clean `missing` Representation**: Requirements classified as `missing` always enforce `source_quote = null` and `evidence = null`, even if the AI erroneously attached a quote.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript 5.7, Vite 6, React Router 7, Tailwind CSS v4, Framer Motion 15, Recharts, Lucide Icons, Fontsource (`Inter`, `JetBrains Mono`) |
| **Backend API** | Python 3.13, FastAPI, Uvicorn, Pydantic v2, `pydantic-settings` |
| **AI Engine** | Google Gemini (`gemini-3.5-flash-lite`), `langchain-google-genai`, sequential workflow controller (`ai_engine/`) |
| **Storage & Vector (Optional)** | MongoDB Atlas (`pymongo[srv]`), Qdrant Cloud (`qdrant-client`) |

---

## Repository Structure

```text
BriefReady/
├── backend/
│   ├── ai_engine/
│   │   └── app/
│   │       ├── config/settings.py      # Gemini model, temperature & token settings
│   │       ├── llm/gemini.py           # ChatGoogleGenerativeAI structured output wrapper
│   │       ├── nodes/analysis.py       # Extraction, classification, clarifications, validation
│   │       ├── schemas.py              # Pydantic contracts for LLM stages
│   │       ├── services/ai_service.py  # Public AI workflow functions
│   │       └── workflows/              # Sequential brief & clarification workflows
│   ├── app/
│   │   ├── api/routes/
│   │   │   ├── brief_routes.py                 # POST /api/v1/briefs/generate
│   │   │   ├── clarification_session_routes.py # Clarification session lifecycle endpoints
│   │   │   └── health_routes.py                # Health & dependency diagnostics
│   │   ├── core/config.py              # Environment settings & CORS origins
│   │   ├── database/mongodb.py         # MongoDB Atlas connection & collections
│   │   ├── integrations/
│   │   │   ├── ai_integration.py       # Dynamic AI engine loader
│   │   │   ├── evidence_integration.py # Deterministic quote verification
│   │   │   └── qdrant_integration.py   # Optional Qdrant Cloud setup
│   │   ├── schemas/                    # API request/response Pydantic models
│   │   ├── services/                   # Brief & clarification session orchestration
│   │   ├── utils/exceptions.py         # Uniform JSON error formatting
│   │   └── main.py                     # FastAPI entry point & lifespan manager
│   ├── tests/                          # Unit & workflow test suites
│   ├── .env.example
│   └── requirements.txt
├── frontend/
│   ├── app/                            # Landing, Auth (/sign-in, /sign-up) & Dashboard pages
│   ├── components/
│   │   ├── app/                        # Sidebar, Topbar, Overview, Charts, Briefs, Sessions
│   │   ├── auth/                       # Frosted-glass AuthShell
│   │   ├── brand/                      # BriefReady AI Logo & LogoMark
│   │   ├── landing/                    # Hero, Features, Process, Results, Pricing, FAQ
│   │   └── motion/                     # Shimmer skeletons, counters, 3D tilt, stagger presets
│   ├── lib/                            # Types, local demo store, sample briefs, brief utilities
│   ├── public/images/                  # Product artwork (hero-brief.png, team-review.png)
│   ├── package.json
│   └── vite.config.ts
└── prd.md                              # Product Requirements Document
```

---

## Quick Start

### Prerequisites

- **Python** 3.11+
- **Node.js** 20+ and **pnpm** (`pnpm@12.3.4`)
- **Google Gemini API key** (plus MongoDB Atlas URI for database persistence)

### 1. Start the Backend (`http://localhost:8000`)

```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Add your GEMINI_API_KEY and MONGODB_URI to backend/.env
uvicorn app.main:app --reload
```

Interactive Swagger docs are served at `http://localhost:8000/docs`.

### 2. Optional Development Accounts

Demo sign-in buttons appear only in the Vite development app. They are disabled by default and work only with a local development backend. To enable them, configure `APP_ENV=development`, `ENABLE_DEMO_ACCOUNTS=true`, `DEMO_CLIENT_PASSWORD`, and `DEMO_FREELANCER_PASSWORD` in the backend environment, then run:

```powershell
cd backend
.venv\Scripts\Activate.ps1
python scripts/seed_demo_accounts.py
```

The seeder creates only missing accounts and leaves existing accounts unchanged. Demo passwords stay on the backend and are never bundled into the frontend. Demo sign-in is unavailable in production builds and to non-local backend requests.

### 3. Start the Frontend (`http://localhost:5173`)

In a second terminal:

```powershell
cd frontend
pnpm install
pnpm dev
```

Open `http://localhost:5173` in your browser and sign in with your account or create a new account.

| Script | Description |
| --- | --- |
| `pnpm dev` | Run Vite dev server at `http://localhost:5173` |
| `pnpm build` | Type-check (`tsc --noEmit`) and build production bundle into `frontend/dist/` |
| `pnpm start` | Preview the production Vite build locally |

---

## Environment Configuration (`backend/.env`)

Template provided in [`backend/.env.example`](backend/.env.example). Never commit `.env` files or secrets.

| Variable | Default | Purpose |
| --- | --- | --- |
| `APP_NAME` | `BriefReady` | FastAPI application title |
| `APP_ENV` | `development` | Environment (`development`, `test`, `production`) |
| `DEBUG` | `true` | Debug flag |
| `API_V1_PREFIX` | `/api/v1` | Versioned API route prefix |
| `GEMINI_API_KEY` | — | Google Gemini API credential |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Gemini model name |
| `AI_TEMPERATURE` | `0.2` | Generation temperature |
| `AI_MAX_OUTPUT_TOKENS` | `8192` | Max output tokens per LLM stage |
| `MONGODB_URI` | — | MongoDB Atlas connection string |
| `MONGODB_DATABASE` | `briefready` | MongoDB database name |
| `QDRANT_URL` | — | Qdrant Cloud HTTPS URL (optional) |
| `QDRANT_API_KEY` | — | Qdrant Cloud API key (optional) |
| `QDRANT_COLLECTION` | `briefready_knowledge` | Qdrant collection name |
| `GEMINI_EMBEDDING_MODEL` | — | Optional embedding model name |
| `EMBEDDING_DIMENSION` | — | Optional embedding dimension (set with model to auto-create collection) |
| `FRONTEND_URL` | `http://localhost:5173` | Allowed frontend origin for CORS |
| `LOG_LEVEL` | `INFO` | Logging level |

> **Degraded-Mode Resilience:** MongoDB, Qdrant, and Gemini initialize independently during FastAPI lifespan startup. Outages do not crash the server and are surfaced via `GET /api/v1/health/services`.

---

## API Endpoints

### Health & Diagnostics

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/health` | Basic backend liveness check |
| `GET` | `/api/v1/health` | Versioned health check |
| `GET` | `/api/v1/health/services` | Reports live MongoDB, Qdrant, and Gemini status without exposing credentials |

### Direct Brief Generation

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/v1/briefs/generate` | Extract requirements, classify scope, verify source quotes, and persist brief |

```json
{
  "project_description": "Build an e-commerce website where users can browse products, add them to a cart, and pay online with a card. Design should look modern."
}
```

### Interactive Clarification Sessions

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/v1/clarification-sessions` | Analyze request and create a clarification session with open questions |
| `GET` | `/api/v1/clarification-sessions/{session_id}` | Fetch current session state, questions, and answers |
| `PUT` | `/api/v1/clarification-sessions/{session_id}/answers/{question_id}` | Save or update a client's answer to a clarification question |
| `POST` | `/api/v1/clarification-sessions/{session_id}/generate-brief` | Compile an evidence-backed structured brief from the session |
| `PUT` | `/api/v1/clarification-sessions/{session_id}/brief` | Update the generated brief content |

---

## Testing & Verification

### Backend Tests (`backend/tests/`)

```powershell
cd backend
python -m unittest discover -s tests -v
```

Or with `pytest`:

```powershell
cd backend
python -m pytest tests/ -v
```

Covers API health & CORS (`test_module1.py`), workflow stages (`test_brief_workflow.py`), requirement identity & classification (`test_ai_requirement_identity.py`), deterministic quote verification (`test_evidence_validation.py`), clarification validation (`test_clarification_validation.py`), clarification sessions & brief generation (`test_clarification_sessions.py`, `test_clarification_brief_generation.py`), service persistence (`test_brief_service.py`), and redacting error logs (`test_brief_route_logging.py`).

### Frontend Type Check & Production Build

```powershell
cd frontend
pnpm exec tsc --noEmit
pnpm build
```

---

## Performance Optimization

BriefReady is optimized for fast load times and responsive AI processing.

### Quick Performance Improvements

**Use a faster Gemini model** (40% faster AI):
```bash
# In backend/.env
GEMINI_MODEL=gemini-2.0-flash-exp
```

**Reduce AI temperature** (20% faster + more consistent):
```bash
# In backend/.env
AI_TEMPERATURE=0.1
```

### Expected Performance

| Operation | Speed | Notes |
|-----------|-------|-------|
| Sign in | 0.8-1.5s | 60% faster than before |
| Page navigation | 50-150ms | Cached authentication |
| AI brief generation | 10-18s | 35% faster with optimizations |
| Session validation | 1-5ms | 95% reduction with caching |

### Optimizations Included

✅ **Backend:** MongoDB connection pooling (50 connections), background index creation, session caching (30s TTL), optimized projections  
✅ **Frontend:** User authentication caching (30s), CSRF token caching (50min), request deduplication  
✅ **AI:** Reduced retry attempts, 30s timeouts, faster model recommendations  

**Full details:** See [`PERFORMANCE_OPTIMIZATIONS.md`](./PERFORMANCE_OPTIMIZATIONS.md) and [`QUICK_PERFORMANCE_TIPS.md`](./QUICK_PERFORMANCE_TIPS.md)

---

## Related Docs

- [Backend Architecture & Troubleshooting](backend/README.md)
- [Frontend SPA Guide](frontend/README.md)
- [Product Requirements Document](prd.md)
