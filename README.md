# BriefReady AI

**Turn messy client ideas into evidence-backed, build-ready project briefs.**

BriefReady converts unstructured client project descriptions into structured, editable project briefs. Every confirmed or unclear requirement is deterministically verified against the client's exact source wording, while missing decisions and vague expectations are surfaced as focused clarification questions before scope or pricing is finalized.

---

## Core Features

- **Evidence-Backed Requirement Extraction** — Breaks raw client requests into atomic requirements classified as `confirmed`, `unclear`, or `missing` with explicit reasoning.
- **Deterministic Source Quote Verification** — Verifies quoted evidence against the original request (`exact_substring` and `normalized_substring` matching with word-boundary and minimum-length guards), preserves exact original spans, enforces `null` quotes on `missing` items, and downgrades unverified `confirmed` claims to `unclear`.
- **Interactive Clarification Sessions** — Identifies unresolved decisions, collects client answers question-by-question (`POST /api/v1/clarification-sessions`, `PUT .../answers/{question_id}`), and compiles an editable final brief (`POST .../generate-brief`, `PUT .../brief`).
- **Dual Client & Freelancer Workspace** — Role-tailored views for **Clients** (submit ideas, answer clarifications, approve scope) and **Freelancers** (audit requests, inspect source evidence, track deliverables).
- **Frosted Glass UI & Motion** — React 19 + Vite + Tailwind CSS v4 interface with Framer Motion shimmer-skeleton transitions, Recharts analytics, 3D parallax landing hero, and Sign In / Sign Up flows.
- **Resilient Persistence & Service Health** — MongoDB Atlas storage for briefs and clarification sessions, optional Qdrant Cloud vector initialization, and isolated startup with `/api/v1/health/services` diagnostics.

---

## Architecture Overview

```text
BriefReady/
├── backend/
│   ├── ai_engine/                  # Gemini workflow controller & Pydantic schemas
│   │   └── app/
│   │       ├── config/settings.py  # AI model & token configuration
│   │       ├── llm/gemini.py       # langchain-google-genai client wrapper
│   │       ├── nodes/analysis.py   # Extraction, classification, clarifications, validation
│   │       ├── schemas.py          # Structured LLM output contracts
│   │       ├── services/           # Public AI service entry points
│   │       └── workflows/          # Sequential workflow orchestration
│   ├── app/
│   │   ├── api/routes/             # FastAPI routers (health, briefs, clarification sessions)
│   │   ├── core/config.py          # Pydantic settings (.env loader & CORS)
│   │   ├── database/mongodb.py     # MongoDB Atlas client & collection helpers
│   │   ├── integrations/           # AI loader, deterministic evidence validator, Qdrant client
│   │   ├── schemas/                # Request & response API models
│   │   ├── services/               # Brief & clarification session business logic
│   │   ├── utils/exceptions.py     # Uniform JSON error handlers
│   │   └── main.py                 # FastAPI app & lifespan initialization
│   ├── tests/                      # Unit & integration test suite
│   ├── .env.example                # Environment variable template
│   └── requirements.txt            # Python dependencies
├── frontend/
│   ├── app/                        # Pages & routes (/, /sign-in, /sign-up, /dashboard/*)
│   ├── components/                 # App shell, landing sections, auth, motion primitives
│   ├── lib/                        # Types, store, sample data, local analysis utilities
│   ├── package.json                # Node dependencies & scripts
│   └── vite.config.ts              # Vite + React configuration
└── prd.md                          # Product requirements document
```

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite 6, React Router 7, Tailwind CSS v4, Framer Motion, Recharts, Lucide Icons |
| **Backend API** | Python 3.13, FastAPI, Uvicorn, Pydantic v2, `pydantic-settings` |
| **AI Engine** | Google Gemini (`gemini-2.5-flash`), `langchain-google-genai`, structured output + deterministic validation |
| **Databases** | MongoDB Atlas (`pymongo[srv]`), Qdrant Cloud (`qdrant-client`, optional) |

---

## Getting Started

### Prerequisites

- **Python** 3.11+
- **Node.js** 20+ & **pnpm** (`pnpm@12.3.4` configured in `frontend/package.json`)
- A **Google Gemini API key** (and optionally MongoDB Atlas / Qdrant Cloud credentials)

### 1. Backend Setup

```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

Edit `backend/.env` with your credentials, then start the API server:

```powershell
uvicorn app.main:app --reload
```

- API Base URL: `http://localhost:8000`
- Swagger UI: `http://localhost:8000/docs`

### 2. Frontend Setup

In a separate terminal:

```powershell
cd frontend
pnpm install
pnpm dev
```

- Frontend URL: `http://localhost:5173`

Available frontend scripts in `frontend/package.json`:

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Start Vite development server on port `5173` |
| `pnpm build` | Run `tsc --noEmit` and build production assets to `frontend/dist/` |
| `pnpm start` | Preview the production Vite build |

---

## Environment Variables (`backend/.env`)

Copy `backend/.env.example` to `backend/.env`. Never commit `.env` files or secrets.

| Variable | Default / Example | Purpose |
| --- | --- | --- |
| `APP_NAME` | `BriefReady` | FastAPI application title |
| `APP_ENV` | `development` | Runtime environment (`development`, `test`, `production`) |
| `DEBUG` | `true` | Debug mode flag |
| `API_V1_PREFIX` | `/api/v1` | Versioned API route prefix |
| `GEMINI_API_KEY` | — | Google Gemini API key |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Gemini model identifier |
| `AI_TEMPERATURE` | `0.2` | LLM sampling temperature |
| `AI_MAX_OUTPUT_TOKENS` | `8192` | Maximum output tokens per generation call |
| `MONGODB_URI` | — | MongoDB Atlas connection URI |
| `MONGODB_DATABASE` | `briefready` | MongoDB database name |
| `QDRANT_URL` | — | Qdrant Cloud HTTPS endpoint (optional) |
| `QDRANT_API_KEY` | — | Qdrant Cloud API key (optional) |
| `QDRANT_COLLECTION` | `briefready_knowledge` | Qdrant collection name |
| `GEMINI_EMBEDDING_MODEL` | — | Optional embedding model (required with dimension to init collection) |
| `EMBEDDING_DIMENSION` | — | Optional embedding vector size |
| `FRONTEND_URL` | `http://localhost:5173` | Allowed CORS origin for the frontend |
| `LOG_LEVEL` | `INFO` | Application logging level |

> **Note:** MongoDB, Qdrant, and Gemini initialize independently on startup. If a service is temporarily unreachable, the API continues in degraded mode and reports status via `/api/v1/health/services`.

---

## API Reference

### Health

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/health` | Basic backend liveness check |
| `GET` | `/api/v1/health` | Versioned health check |
| `GET` | `/api/v1/health/services` | Dependency status for MongoDB, Qdrant, and Gemini |

### Brief Generation

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/v1/briefs/generate` | Generate a structured brief with deterministic evidence verification |

Example request:

```json
{
  "project_description": "Build an e-commerce website where users can browse products, add them to a cart, and pay online with a card. Design should look modern."
}
```

### Clarification Sessions

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/v1/clarification-sessions` | Analyze a project description and create an interactive clarification session |
| `GET` | `/api/v1/clarification-sessions/{session_id}` | Retrieve an existing clarification session |
| `PUT` | `/api/v1/clarification-sessions/{session_id}/answers/{question_id}` | Submit or update an answer for a clarification question |
| `POST` | `/api/v1/clarification-sessions/{session_id}/generate-brief` | Generate a structured brief from the session and client answers |
| `PUT` | `/api/v1/clarification-sessions/{session_id}/brief` | Save edits to a session's generated brief |

---

## Frontend Routes

| Route | View |
| --- | --- |
| `/` | Landing page (features, workflow, results, pricing, FAQ) |
| `/sign-in` | Workspace Sign In page (includes quick demo access) |
| `/sign-up` | Workspace Sign Up page with Client / Freelancer role selection |
| `/dashboard` | Workspace overview & analytics charts |
| `/dashboard/new` | Create a new project brief (with sample client requests) |
| `/dashboard/briefs` | All project briefs with filter tabs and search |
| `/dashboard/briefs/:id` | Detailed brief view (requirements, source quotes, deliverables, clarity score) |
| `/dashboard/pending` | Draft briefs awaiting approval |
| `/dashboard/approved` | Approved briefs ready to share |
| `/dashboard/clarifications` | Open clarification questions across briefs |
| `/dashboard/clarification-sessions/:sessionId` | Interactive clarification session flow |
| `/dashboard/settings` | Profile, workspace role toggle, and demo data reset |
| `/dashboard/help` | Workspace documentation and support |

---

## Running Tests & Checks

### Backend Tests

From `backend/` (using your configured Python environment):

```powershell
python -m unittest discover -s tests -v
```

Or run individual modules with `pytest` (if installed in your active environment):

```powershell
python -m pytest tests/ -v
```

### Frontend Type Check & Production Build

From `frontend/`:

```powershell
pnpm exec tsc --noEmit
pnpm build
```

---

## Additional Documentation

- [Backend Guide](backend/README.md) — Dependency troubleshooting, health diagnostics, and AI pipeline notes
- [Frontend Guide](frontend/README.md) — Vite scripts and SPA overview
- [Product Requirements](prd.md) — Full product specification and design goals
