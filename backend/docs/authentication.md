# Authentication API

All routes are under `/api/v1/auth`. JSON responses use the API's standard error envelope (`{"error":{"code":"...","message":"..."}}`) on failure.

## CSRF bootstrap

Call `GET /csrf` before registration, login, logout, or any state-changing business request. It returns `{"csrf_token":"..."}` and sets the host-only `briefready_csrf` cookie. Send the returned token in `X-CSRF-Token` on the mutation request. The CSRF cookie uses `SameSite=Strict`; mutations also validate the `Origin` header when present against configured frontend origins.

## Registration

`POST /register` — **201 Created**

```json
{
  "full_name": "A Client",
  "email": "client@example.com",
  "password": "at-least-eight-characters",
  "account_type": "CLIENT"
}
```

`account_type` accepts only `CLIENT` or `FREELANCER`. Unknown fields, including a public `role` field, are rejected. Registration activates the account and creates a session.

## Login

`POST /login` — **200 OK**

```json
{"email":"client@example.com","password":"..."}
```

Invalid credentials return **401** with a generic message. Successful registration and login set the HttpOnly `briefready_session` cookie.

## Current user

`GET /me` — **200 OK** with an authenticated user, or **401 Unauthorized** if no active session exists.

```json
{
  "user": {
    "id": "server-generated-id",
    "full_name": "A Client",
    "email": "client@example.com",
    "role": "CLIENT",
    "status": "ACTIVE"
  }
}
```

The response never includes a password hash or session identifier.

## Logout

`POST /logout` — **200 OK**, requires the CSRF header. It revokes the current session and expires the session cookie. Response: `{"message":"Logged out"}`.

## Session and deployment notes

Session identifiers are generated with a cryptographic random source; MongoDB stores only their SHA-256 hashes in `auth_sessions`. Sessions expire after `AUTH_SESSION_TTL_HOURS` (12 hours by default) and have `revoked_at` set on logout. MongoDB TTL cleanup is configured for expired records; expiry is also checked on every request. Cookies are HttpOnly, SameSite Lax, and Secure by default only when `APP_ENV=production`; set `AUTH_COOKIE_SECURE=true` when TLS is terminated in front of a non-production app process. Configure `FRONTEND_ORIGINS` as the exact comma-separated browser origins allowed to make credentialed requests.

Provision an administrator from the backend directory with `.venv\\Scripts\\python.exe scripts\\provision_admin.py` on Windows. It prompts for credentials without echoing the password. Public registration cannot create an administrator.

This phase adds authentication endpoints and frontend session bootstrap. Existing project and clarification APIs do not yet enforce user ownership or role authorization; that migration is a separate phase.
