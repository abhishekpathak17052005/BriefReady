# BriefReady Security Architecture & Controls

## Implemented Security Controls

1. **Role-Based Access Control (RBAC)**
   - Enforced across API dependencies (`require_roles`, `require_client_or_admin`, `require_project_owner_or_admin`, `require_assigned_freelancer_or_admin`, `require_project_read_access`) and MongoDB authorization queries (`owner_id`, `assigned_freelancer_ids`, `ADMIN` auditing) in `backend/app/api/dependencies.py` and `backend/app/security/resource_access.py`.

2. **Password Salting & Hashing + AES-256-GCM Encryption**
   - Passwords are salted per credential and hashed with **Argon2id** (`argon2.PasswordHasher`) in `backend/app/core/security.py`.
   - Sensitive persisted document text (brief narratives, agreement scope/beneficiary fields, project chat messages, extracted upload text, and MFA OTP codes) is encrypted at rest using authenticated **AES-256-GCM** with domain-bound AAD in `backend/app/core/encryption.py` (configured via `AUTH_ENCRYPTION_KEY`).

3. **Server-Side Sessions & CSRF Protection**
   - Cryptographic 32-byte URL-safe opaque session tokens; MongoDB `auth_sessions` stores only SHA-256 token hashes alongside `HttpOnly`, `SameSite`, and TLS-enforced `Secure` cookies.
   - Mutating requests validate HMAC-SHA256-bound double-submit CSRF tokens (`briefready_csrf` cookie + `X-CSRF-Token` header) plus strict `Origin` allowlist checks.

4. **Email OTP Multi-Factor Authentication (MFA)**
   - Users can enable or disable **Email 6-digit OTP** verification from **Account Settings** (`/auth/mfa/setup/request`, `/auth/mfa/setup/confirm`, `/auth/mfa/disable`).
   - When enabled, `/auth/login` verifies credentials without creating a session cookie and returns a short-lived opaque MFA challenge that must be completed via `/auth/mfa/verify-login` (max 5 code attempts).

5. **5 Failed Login Attempt Rate Limit & Persistent DB Lockout**
   - Enforced both per IP+email sliding window (`backend/app/security/rate_limit.py`) and persistently on `users` documents (`failed_login_attempts`, `locked_until` for `AUTH_LOGIN_LOCKOUT_MINUTES=15`) in `backend/app/api/routes/auth_routes.py`, returning `429 Too Many Requests` with `Retry-After`.

6. **Document Text Optimization & Sanitization**
   - `optimize_document_text` in `backend/app/core/encryption.py` normalizes Unicode (`NFKC`), strips null/control characters, collapses excessive blank lines, and applies `zlib` compression prior to AES-256-GCM encryption for oversized documents.

7. **Session Revocation Verification**
   - Every authenticated request (`backend/app/security/authentication.py`) verifies `"revoked_at": None`, `"expires_at" > now`, active account status, and matching `session_version`.
   - Active sessions can be inspected and revoked per-device or globally via `/auth/sessions`, `/auth/sessions/{id}`, `/auth/sessions/revoke-others`, and `/auth/sessions/revoke-all`.
