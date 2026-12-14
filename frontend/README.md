# BriefReady frontend

React 19 single-page application using Vite and React Router. The existing page and component UI is retained.

```powershell
pnpm install
pnpm dev
```

Vite serves the app at `http://localhost:5173`. Production assets are generated in `dist/` with `pnpm build`; preview them with `pnpm start`.

## Local environment

Vite loads `frontend/.env.local` automatically. In development, API requests use Vite's same-origin `/api` proxy to `http://127.0.0.1:8000`, which also supports opening the frontend through a dev tunnel. Set `VITE_API_PROXY_TARGET` if the backend runs at another local address. Set `VITE_API_BASE_URL` only when intentionally connecting the frontend directly to a remote API. Keep `.env.local` local; `.env*` files are ignored by Git except `.env.example`.

## Production deployment on Render

The repository-root [`render.yaml`](../render.yaml) builds this directory as a static site, publishes `dist`, sets the deployed backend URL, and rewrites client-side routes to `index.html` so direct links and refreshes work. Create the frontend service from this Blueprint; Vite embeds `VITE_API_BASE_URL` during the build, so changing it requires a redeploy.

For reliable cookie-based sign-in, use custom domains under the same parent domain for the app and API, such as `app.example.com` and `api.example.com`. Set `VITE_API_BASE_URL` to the API custom domain in the Blueprint, then set the backend's `CORS_ORIGINS` to the exact frontend origin, including `https://`. Do not use `*`. For the default `*.onrender.com` hosts, configure backend `AUTH_SESSION_SAMESITE=none`, `AUTH_CSRF_SAMESITE=none`, and `AUTH_COOKIE_SECURE=true`; browser third-party-cookie restrictions may still block sign-in. The most reliable options are custom subdomains or the repo's root [`Dockerfile`](../Dockerfile), which serves both frontend and API from one origin.

Before switching production traffic, check the backend's `/api/v1/health/services` response and confirm its production readiness and required services. The frontend itself can be deployed as a static site; the backend remains responsible for API secrets, database access, and authentication.

### One-click judge demo

Create a separate Render Blueprint from this repository using the Blueprint path `render.demo.yaml`. Use a MongoDB credential scoped to `briefready_public_demo` and provide a Gemini key for generation. The demo serves the frontend and API at the same HTTPS address. The demo disables outbound email and the optional BERT analysis.

The sign-in page at `https://briefready-1-fa52.onrender.com/sign-in` shows **Demo client** and **Demo freelancer** and uses `https://briefready-judge-demo.onrender.com` by default. If Render assigns the demo service a different address, or you host the frontend on a different domain, set `VITE_PUBLIC_DEMO_URL` on the frontend service and choose **Save, rebuild, and deploy**. The buttons check whether the demo service is available before opening the selected role. You can also share the demo service's `/sign-in` page directly. Each browser starts with its own sample project, shared between its two demo roles.
