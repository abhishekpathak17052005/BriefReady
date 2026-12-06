# BriefReady backend

FastAPI API and Gemini-powered Python workflow controller for brief generation. It validates generated schemas, checks source quotes, persists briefs to MongoDB Atlas, and prepares Qdrant Cloud for tenant-filtered semantic retrieval.

## Run locally

From this directory:

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Set service credentials in .env.
uvicorn app.main:app --reload
```

Swagger UI: `http://localhost:8000/docs`.

## Environment

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Google Gemini API credential |
| `GEMINI_MODEL` | Gemini chat model, default `gemini-2.5-flash` |
| `AI_TEMPERATURE` | Generation temperature, default `0.2` |
| `AI_MAX_OUTPUT_TOKENS` | Maximum generated tokens, default `8192` |
| `MONGODB_URI` | MongoDB Atlas connection URI |
| `MONGODB_DATABASE` | Database name, default `briefready` |
| `QDRANT_URL` | Qdrant Cloud HTTPS URL |
| `QDRANT_API_KEY` | Qdrant Cloud API key |
| `QDRANT_COLLECTION` | Collection name, default `briefready_knowledge` |
| `GEMINI_EMBEDDING_MODEL` | Optional configured embedding model name |
| `EMBEDDING_DIMENSION` | Optional matching output-vector dimension |
| `FRONTEND_URL` | Allowed frontend origin, default `http://localhost:5173` |
| `LOG_LEVEL` | Application logging level |

Never commit `.env` or paste credentials into logs, issues, or source files.

MongoDB, Qdrant, and Gemini initialize independently. Temporary outages keep the API running in degraded mode, while service health reports the exact dependency state.

The included AI module is `ai_engine.app.services.ai_service.generate_project_brief`. It calls Gemini through `langchain-google-genai` and runs these stages sequentially in a Python workflow controller: input validation, requirement extraction, requirement classification, clarification and deliverables generation, and output validation. Requirement statuses are `confirmed`, `unclear`, or `missing`, each with a reason.

The API returns an error if Gemini is missing or cannot generate a valid response; it does not fabricate an AI response.

Qdrant does not create or modify a collection until `GEMINI_EMBEDDING_MODEL` and `EMBEDDING_DIMENSION` are both configured. This prevents the application from guessing a vector size. Existing collections are never recreated or deleted.

## Health checks

- `GET /health`
- `GET /api/v1/health`
- `GET /api/v1/health/services`

The service health response reports MongoDB, Qdrant, and Gemini status without credentials or internal exceptions.

Common checks:

- MongoDB `ServerSelectionTimeoutError`: verify `MONGODB_URI`, database-network IP allowlist, and Atlas credentials.
- Qdrant `unavailable` or `disconnected`: verify HTTPS URL and API key, and ensure the cluster permits network access.
- Qdrant `invalid_url`: replace `QDRANT_URL` in `backend/.env` with the HTTPS cluster URL copied from Qdrant Cloud (for example, `https://<cluster-id>.<region>.cloud.qdrant.io`), not `your-cluster-url.qdrant.io`.
- Qdrant `authentication_failed`: regenerate or copy the API key correctly; keys must not contain whitespace or placeholder text.
- Qdrant `dns_error`: verify the cluster hostname and DNS/network access.
- Gemini `unavailable`: verify `GEMINI_API_KEY` and model access. Gemini failures remain isolated from backend startup.

## API

`POST /api/v1/briefs/generate`

```json
{"project_description":"Build an e-commerce site where users can browse products and pay online."}
```

The response includes `brief_id`, original request, requirements with evidence, deliverables, clarification questions, structured brief, and UTC timestamps. Empty/short descriptions and extra request fields are rejected by Pydantic.
