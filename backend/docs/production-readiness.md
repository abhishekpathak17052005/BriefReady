# BriefReady Production Readiness Guide

This document covers production security configuration, environment validation, admin account provisioning, and deployment verification for BriefReady.

## 1. Required Production Environment Variables

Configure these in your backend deployment environment (never commit real `.env` files or secrets):

| Variable | Production Requirement | Notes |
| --- | --- | --- |
| `APP_ENV` | `production` | Enables strict production readiness checks and defaults secure cookie behavior. |
| `DEBUG` | `false` | Disables debug behaviors and verbose internals. |
| `AUTH_CSRF_SECRET` | High-entropy random string (`>= 32` chars) | Dedicated CSRF token signing/validation secret (`openssl rand -hex 32`). |
| `AUTH_COOKIE_SECURE` | `true` | Forces `Secure` flag on session (`HttpOnly`) and CSRF cookies over HTTPS. |
| `AUTH_SESSION_SAMESITE` | `strict`, `lax`, or `none` (`none` requires `AUTH_COOKIE_SECURE=true`) | Session cookie policy. Use `none` only when the browser app and API are on different sites. |
| `AUTH_CSRF_SAMESITE` | `strict`, `lax`, or `none` (`none` requires `AUTH_COOKIE_SECURE=true`) | CSRF cookie policy. Use the same value as the session cookie for cross-site deployments. |
| `AUTH_COOKIE_DOMAIN` | Optional bare hostname (e.g. `.briefready.example.com`) | Never include `https://`, port numbers, or `/`. Leave unset for exact host cookies. |
| `AUTH_SESSION_TTL_HOURS` | `1` to `168` recommended (default `12`) | Controls server-side session expiry in MongoDB. |
| `FRONTEND_ORIGINS` / `CORS_ORIGINS` | Explicit HTTPS origin(s), never `*` or `localhost` | Example: `https://app.briefready.example.com`. Wildcards are unsafe with `allow_credentials=True`. |
| `MONGODB_URI` | Required non-empty Atlas/MongoDB URI | Store only in secret manager / deployment env. |
| `GEMINI_API_KEY` | Required non-empty Gemini API key | Store only in secret manager / deployment env. |

Frontend production build environment (`frontend/.env.production` or CI build env):

| Variable | Production Requirement | Notes |
| --- | --- | --- |
| `VITE_API_BASE_URL` | Explicit `https://` backend origin | Needed so browser requests send `Secure`, `HttpOnly` credentials over TLS. |

## Frontend and API domains

For a separately hosted frontend, set `CORS_ORIGINS` on the backend to the frontend's exact HTTPS origin, for example `https://app.example.com`. Do not add a trailing path, use `*`, or include preview domains used by untrusted users. The frontend build must set `VITE_API_BASE_URL` to the backend's HTTPS origin; Vite embeds this value in the static files at build time.

The frontend and API can use different origins while remaining same-site when they are custom subdomains of the same registered domain (for example, `app.example.com` and `api.example.com`). Render's default `*.onrender.com` hostnames are cross-site because `onrender.com` is a public suffix. For those hosts, set both `AUTH_SESSION_SAMESITE=none` and `AUTH_CSRF_SAMESITE=none` with `AUTH_COOKIE_SECURE=true`; browser third-party-cookie restrictions may still block this arrangement. The reliable options are custom subdomains under a domain you control or the repository's root `Dockerfile`, which serves both layers from one origin. Keep cookies host-only; do not set `AUTH_COOKIE_DOMAIN=.onrender.com`.

## 2. Preflight Validation Before Deployment

Run the sanitized preflight script from `backend/` (prints status flags and blockers, never secret values):

```powershell
.\.venv\Scripts\python.exe scripts\check_production_readiness.py --strict-production --check-services
```

Exit code behavior:
- Returns `0` only when active config checks pass (and all production blockers pass under `--strict-production`).
- Returns non-zero if `DEBUG=true`, `AUTH_CSRF_SECRET` is missing/short, `AUTH_COOKIE_SECURE=false`, CORS origins allow `*` or non-HTTPS/localhost in production, or required database/AI credentials are missing.

## 3. Admin Account Provisioning & Governance

- Public self-registration (`/api/v1/auth/register`) only permits `CLIENT` and `FREELANCER`. `ADMIN` cannot be self-assigned.
- Initial `ADMIN` users should be provisioned out-of-band directly in MongoDB with Argon2id password hashes (`role="ADMIN"`, `status="ACTIVE"`).
- From the Admin Security Console:
  - Administrators can filter users, deactivate compromised accounts (`PUT /api/v1/admin/users/{user_id}/status`), and immediately revoke all active server-side sessions for deactivated users.
  - Self-deactivation is blocked server-side (`422`).
  - Ownerless legacy projects are never adopted automatically; admins must explicitly verify and assign an active `CLIENT` owner with an audit reason (`POST /api/v1/admin/projects/{session_id}/owner`), and already-owned projects cannot be reassigned (`409`).
  - All status changes, legacy adoptions, and freelancer assignments are recorded in audit collections and viewable via `GET /api/v1/admin/audit-logs`.

## 4. Production Deployment Verification Checklist

After deploying to a hosted HTTPS target (replace URLs with your production host):

1. Confirm TLS/HTTPS is terminated cleanly and HTTP redirects to HTTPS.
2. Query `GET /health/services` and verify `mongodb`, `qdrant`, `gemini` status alongside `production_ready: true` and `production_issues_count: 0`.
3. Sign in over HTTPS in a real browser and inspect response `Set-Cookie` headers:
   - Session cookie is `HttpOnly`, `Secure`, `SameSite=Strict|Lax|None`.
   - CSRF cookie is `Secure` and echoed via `X-CSRF-Token` on `POST`/`PUT`/`DELETE`.
4. Confirm cross-origin preflight and credentialed requests fail for unapproved origins and succeed only for `FRONTEND_ORIGINS`.
5. Run end-to-end smoke checks across `CLIENT`, `FREELANCER`, and `ADMIN` accounts, plus unauthenticated and cross-tenant IDOR checks.
