# BriefReady — Deployment Audit

**Date**: 2025-01-14  
**Branch**: `deploy/production-prep`  
**Worktree**: `/Users/adityak/Projects/BriefReady/.worktrees/deploy-prep`

---

## 1. Architecture

### Frontend
- **Framework**: React 19 + TypeScript, Vite 6, Tailwind CSS v4, React Router v7 (SPA, `BrowserRouter`)
- **Package manager**: pnpm 12.3.4 (`packageManager` field in `frontend/package.json`)
- **Build command**: `tsc --noEmit && vite build` → `dist/`
- **Build result**: ✅ Passes cleanly (1.98s, only chunk-size warning, no TS errors)
- **Node version**: None pinned (`.nvmrc` and `.node-version` absent; Dockerfile uses `node:22-alpine`)
- **API base URL**: Both `lib/auth-api.ts` and `lib/clarification-api.ts` use `import.meta.env.VITE_API_BASE_URL`, falling back to `http://localhost:8000` only when `import.meta.env.PROD` is `false` — so production builds without `VITE_API_BASE_URL` set will use an empty string (same-origin), which is correct if the frontend and backend are served together but wrong if they are on separate domains.
- **SPA fallback**: No `vercel.json` exists. Without it, Vercel will return 404 on deep-link refreshes.
- **Routing**: 50+ SPA routes defined in `app/router.tsx`, role-gated with `RoleGate`.

### Backend
- **Framework**: FastAPI 0.115+, Python 3.13 (venv)
- **ASGI server**: Not specified in repo; Dockerfile uses `uvicorn app.main:app`
- **Import path**: `app.main:app` (confirmed: `python -c "from app.main import app"` succeeds)
- **Dependencies**: `requirements.txt` (no `pyproject.toml`); includes torch, transformers, spaCy, scikit-learn for BERT completeness engine
- **Python version**: 3.13; Render supports Python ≥ 3.8; no `.python-version` or `runtime.txt` present
- **Health endpoint**: `GET /health` (bare) and `GET /api/v1/health` both return `{"status":"ok","message":"BriefReady backend is running"}`; `GET /api/v1/health/services` reports MongoDB, Qdrant, Gemini, Resend, BERT status

### AI Engine
- **Location**: `backend/ai_engine/` (sibling package, not installed via pip; imported directly)
- **Gemini**: `langchain-google-genai`, three-tier fallback chain (gemini-3.5-flash-lite → gemini-3.8-flash → Groq openai/gpt-oss-120b)
- **Groq**: `langchain-groq`, configured via `GROQ_API_KEY` + `GROQ_MODEL`; gracefully absent if key unset
- **Config**: `ai_engine/app/config/settings.py` reads its own `.env` via pydantic-settings; needs same working directory or `.env` present

### Database
- **MongoDB**: `pymongo[srv]`, `certifi` for TLS; connection with `maxPoolSize=50`, `minPoolSize=10`, `serverSelectionTimeoutMS=3000`; indexes created once per process (`_indexes_created` flag)
- **Duplicate index handling**: `create_index(..., background=True)` — PyMongo silently skips if index already exists with same spec; unique indexes would raise `OperationFailure` on spec change (not guarded)
- **Qdrant**: Lazy connection; validates URL is a real `.qdrant.io` endpoint (not placeholder); checks collection dimension; gracefully degrades on failure

### Authentication & Security
- **Sessions**: HTTP-only cookie (`briefready_session`, SameSite=lax), stored as SHA-256 hash in MongoDB `auth_sessions`, TTL via `expires_at`
- **CSRF**: Double-submit pattern — CSRF cookie + `X-CSRF-Token` header, HMAC-signed with `AUTH_CSRF_SECRET` (falls back to ephemeral key per process — **unsafe across restarts/workers**)
- **Password hashing**: Argon2 (`argon2-cffi`)
- **Rate limiting**: In-memory sliding-window for register (20/min), login (30/min), failed-login (5/5min), AI (30/min), messaging (60/min), password-reset IP (10/h), password-reset email (3/h)
- **Role authorization**: `RoleGate` on frontend; `require_roles()` dependency on backend; `require_project_document()` for resource-level access

### File Uploads
- Endpoint: `POST /api/v1/project-inputs/upload` accepts base64 payload (max 8MB via Content-Length guard)
- Allowed types: PDF, DOCX, TXT, CSV, PNG, JPEG, WEBP, audio formats
- Files written to `backend/artifacts/uploads/` on local disk — **not suitable for Render's ephemeral filesystem without a persistent disk or object storage**

### Demo Seed
- `app/data/demo_seed.py` → `seed_demo_accounts()` called unconditionally in `lifespan()` with no `APP_ENV` guard
- On every startup it **resets passwords** of `client@demo.briefready.ai` and `freelancer@demo.briefready.ai` to `demo1234` if those accounts exist

### Deployment Configs
- **Dockerfile**: Root-level, builds frontend into `frontend_dist/`, copies to `/app/frontend_dist`, sets `FRONTEND_DIST_DIR`, runs `uvicorn app.main:app`
- **render.yaml**: Does not exist
- **vercel.json**: Does not exist

---

## 2. Required Environment Variables

Backend (from `app/core/config.py` `Settings` class):

| Variable | Required | Notes |
|---|---|---|
| `APP_ENV` | Yes | `production` |
| `DEBUG` | Yes | `false` |
| `MONGODB_URI` | Yes | Atlas SRV URI |
| `MONGODB_DATABASE` | No | Default `briefready` |
| `GEMINI_API_KEY` | Yes | |
| `QDRANT_URL` | No | Qdrant Cloud, e.g. `https://xxx.qdrant.io:6333` |
| `QDRANT_API_KEY` | No | |
| `QDRANT_COLLECTION` | No | Default `briefready_knowledge` |
| `GEMINI_EMBEDDING_MODEL` | No | Default `gemini-embedding-001` |
| `EMBEDDING_DIMENSION` | No | Default `768` |
| `FRONTEND_URL` | Yes | `https://app.YOUR_DOMAIN.xyz` |
| `FRONTEND_ORIGINS` | Yes | `["https://app.YOUR_DOMAIN.xyz"]` |
| `AUTH_COOKIE_SECURE` | Yes | `true` |
| `AUTH_COOKIE_DOMAIN` | Recommended | `.YOUR_DOMAIN.xyz` for cross-subdomain |
| `AUTH_CSRF_SECRET` | Yes | ≥32-char random string |
| `AUTH_CSRF_SAMESITE` | Yes | `none` (cross-domain) |
| `LOG_LEVEL` | No | `INFO` |
| `RESEND_API_KEY` | If email | |
| `RESEND_FROM_EMAIL` | If email | |
| `GROQ_API_KEY` | Optional | AI fallback |
| `PORT` | Render sets this | Uvicorn must bind to it |

ai_engine reads these from the same `.env`:
| `GEMINI_API_KEY` | Same key |
| `GROQ_API_KEY` | Same key |
| `GROQ_MODEL` | Default `openai/gpt-oss-120b` |

Frontend:
| `VITE_API_BASE_URL` | Yes | `https://api.YOUR_DOMAIN.xyz` |

---

## 3. Deployment Blockers

| # | Blocker | Severity | File |
|---|---|---|---|
| B-1 | `demo_seed.py` runs unconditionally on startup, resets production passwords | Critical | `app/data/demo_seed.py`, `app/main.py` |
| B-2 | No `vercel.json` SPA fallback — deep-link refreshes return 404 on Vercel | Critical | (create `frontend/vercel.json`) |
| B-3 | File uploads write to `backend/artifacts/uploads/` — ephemeral on Render | High | `app/services/project_input_service.py` |
| B-4 | No `.python-version` / `runtime.txt` for Render Python version detection | High | (create `backend/.python-version`) |
| B-5 | `AUTH_CSRF_SECRET` unset → ephemeral per-process key → CSRF tokens invalid after restart | High | `app/core/security.py` |
| B-6 | `AUTH_CSRF_SAMESITE=strict` blocks cross-domain cookie submission (Vercel ↔ Render) | High | `.env.example` |
| B-7 | `VITE_API_BASE_URL` unset → frontend uses same-origin empty string, fails when on separate domain | High | `frontend/.env.example` |
| B-8 | BERT/ML dependencies (torch, transformers, spaCy, scikit-learn) make Render free-tier install very slow or OOM | High | `requirements.txt` |
| B-9 | No `render.yaml` — Render deploy requires manual configuration | Medium | (create `render.yaml`) |
| B-10 | `admin_service.update_user_account_status` doesn't call `invalidate_user_session_cache()` — test failing | Medium | `app/services/admin_service.py` |

---

## 4. Security Vulnerabilities

| # | Issue | Severity | Status |
|---|---|---|---|
| S-1 | Demo seed runs in production, resets passwords | Critical | Open — fix B-1 |
| S-2 | Ephemeral CSRF key (no `AUTH_CSRF_SECRET`) — tokens invalidated on restart | High | Open — set env var |
| S-3 | In-memory session cache not invalidated by `admin_service` on user deactivation | High | Open — fix admin_service.py |
| S-4 | `FRONTEND_ORIGINS` default `["http://localhost:5173"]` in production allows CSRF from localhost | High | Config — set env var |
| S-5 | File upload storage on ephemeral disk — files lost on redeploy, no access control beyond auth | Medium | B-3 |
| S-6 | `shadcn` CLI listed under `dependencies` (not `devDependencies`) — 33 audit vulns including 1 critical | Medium | Noted in SECURITY_AUDIT_REPORT |

---

## 5. Missing Production Configurations

- `frontend/vercel.json` (SPA fallback + cache headers)
- `backend/.python-version` or `runtime.txt` (Render Python version)
- `backend/render.yaml` (Render service definition)
- Production `.env.example` values: `APP_ENV=production`, `AUTH_COOKIE_SECURE=true`, `AUTH_CSRF_SAMESITE=none`, proper `FRONTEND_URL`/`FRONTEND_ORIGINS`
- `DEPLOYMENT.md`, `docs/VERCEL_SETUP.md`, `docs/RENDER_SETUP.md`, `docs/PRODUCTION_CHECKLIST.md`
- Node version pin (`.nvmrc` or `engines.node` in `package.json`)

---

## 6. Dependency / Hosting Compatibility

- **torch + transformers + spaCy** (~2 GB combined): Render free tier has 512 MB RAM, 2.5 GB disk. These packages alone may exceed disk at install time. `BERT_COMPLETENESS_ENABLED=false` by default so they are loaded lazily; they are still installed. Consider a `requirements-prod.txt` that excludes them and documents the trade-off.
- **Python 3.13**: Render supports it; some packages (spaCy models) may require a matching wheel. No issue if BERT is disabled.
- **pnpm 12.3.4**: Vercel supports pnpm via Corepack; `packageManager` field in `package.json` enables automatic version selection.
- **rollup wasm override** (`pnpm-workspace.yaml`): Needed for environments without native Rollup binary (e.g. Linux x64 on Vercel); already configured.
- **certifi**: Used for MongoDB TLS — correct for Atlas SRV connections.

---

## 7. Prioritized Fixes

1. Gate `seed_demo_accounts()` on `APP_ENV != production` **(B-1 / S-1)**
2. Add `vercel.json` with SPA rewrite rule **(B-2)**
3. Create `backend/.python-version` with `3.13.0` **(B-4)**
4. Create `render.yaml` with correct start command **(B-9)**
5. Fix `admin_service.py` to call `invalidate_user_session_cache()` **(B-10 / S-3)**
6. Update `backend/.env.example` and `frontend/.env.example` with production values **(Phase 2)**
7. Document file upload ephemeral storage limitation **(B-3)**
8. Document BERT/ML size concern and propose `requirements-prod.txt` **(B-8)**
9. Create all documentation files **(Phase 9)**
