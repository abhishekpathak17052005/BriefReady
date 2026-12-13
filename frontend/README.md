# BriefReady frontend

React 19 single-page application using Vite and React Router. The existing page and component UI is retained.

```powershell
pnpm install
pnpm dev
```

Vite serves the app at `http://localhost:5173`. Production assets are generated in `dist/` with `pnpm build`; preview them with `pnpm start`.

## Local environment

Vite loads `frontend/.env.local` automatically. Set `VITE_API_BASE_URL` there to the backend API origin, for example `http://localhost:8000`. The API client reads this setting centrally, so all frontend API requests use the configured backend. Keep `.env.local` local; `.env*` files are ignored by Git except `.env.example`.

## Production deployment on Render

The repository-root [`render.yaml`](../render.yaml) builds this directory as a static site, publishes `dist`, sets the deployed backend URL, and rewrites client-side routes to `index.html` so direct links and refreshes work. Create the frontend service from this Blueprint; Vite embeds `VITE_API_BASE_URL` during the build, so changing it requires a redeploy.

For reliable cookie-based sign-in, use custom domains under the same parent domain for the app and API, such as `app.example.com` and `api.example.com`. Set `VITE_API_BASE_URL` to the API custom domain in the Blueprint, then set the backend's `CORS_ORIGINS` to the exact frontend origin, including `https://`. Do not use `*`. Render's default `*.onrender.com` hostnames are separate sites, and the session cookie is `SameSite=Lax`; browsers omit that cookie from cross-site fetch requests. If you want one host with no cross-origin cookie setup, deploy the repo's root [`Dockerfile`](../Dockerfile), which builds and serves both the frontend and API together.

Before switching production traffic, check the backend's `/api/v1/health/services` response and confirm its production readiness and required services. The frontend itself can be deployed as a static site; the backend remains responsible for API secrets, database access, and authentication.
