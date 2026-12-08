# BriefReady frontend

React 19 single-page application using Vite and React Router. The existing page and component UI is retained.

```powershell
pnpm install
pnpm dev
```

Vite serves the app at `http://localhost:5173`. Production assets are generated in `dist/` with `pnpm build`; preview them with `pnpm start`.

## Local environment

Vite loads `frontend/.env.local` automatically. Set `VITE_API_BASE_URL` there to the backend API origin, for example `http://localhost:8000`. The API client reads this setting centrally, so all frontend API requests use the configured backend. Keep `.env.local` local; `.env*` files are ignored by Git except `.env.example`.
