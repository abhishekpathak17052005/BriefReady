# BriefReady backend

FastAPI API and Gemini-powered Python workflow controller for brief generation. It validates generated schemas, checks source quotes, persists briefs to MongoDB Atlas, and uses Qdrant Cloud for approved knowledge storage and semantic retrieval.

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

## Render backend deployment

For a native Python service with `backend` as its root, use `pip install -r requirements.txt` as the build command and `uvicorn app.main:app --host 0.0.0.0 --port "$PORT" --workers 1` as the start command. Use `/health` for the service health check. `/api/v1/health/services` reports the dependencies separately.

For a memory-constrained instance, set `WEB_CONCURRENCY=1` and `BERT_COMPLETENESS_ENABLED=false`. The default dependencies support Gemini and Groq generation, feasibility, and the rest of the API. To enable the optional BERT pipeline on an instance sized for it, install `requirements-bert.txt` or build with `INSTALL_BERT_DEPENDENCIES=true` and configure the required models.

`AUTH_PASSWORD_HASH_CONCURRENCY` defaults to two simultaneous Argon2 operations per worker. Each operation uses about 64 MiB. On a small instance, set it to `1` if concurrent sign-ins still cause memory spikes.

### Seed demo accounts (optional)

Demo accounts are disabled by default and can only be seeded in development. Configure
`APP_ENV=development`, `ENABLE_DEMO_ACCOUNTS=true`, `DEMO_CLIENT_PASSWORD`, and
`DEMO_FREELANCER_PASSWORD` in your local development environment before running:

```powershell
.venv\Scripts\Activate.ps1
python scripts/seed_demo_accounts.py
```

Existing accounts are left unchanged, including inactive accounts and their passwords.
For existing active demo accounts, start the development backend with `ENABLE_DEMO_ACCOUNTS=true` and open `http://localhost:5173/sign-in` on the PC. Demo passwords are required to seed new accounts. Quick demo sign-in uses the existing accounts and is restricted to loopback.

## Environment

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Google Gemini API credential |
| `GEMINI_MODEL` | Gemini chat model, default `gemini-3.5-flash-lite` |
| `AI_TEMPERATURE` | Generation temperature, default `0.2` |
| `AI_MAX_OUTPUT_TOKENS` | Maximum generated tokens, default `8192` |
| `MONGODB_URI` | MongoDB Atlas connection URI |
| `MONGODB_DATABASE` | Database name, default `briefready` |
| `QDRANT_URL` | Qdrant Cloud HTTPS URL |
| `QDRANT_API_KEY` | Qdrant Cloud API key |
| `QDRANT_COLLECTION` | Collection name, default `briefready_knowledge` |
| `GEMINI_EMBEDDING_MODEL` | Embedding model, default `gemini-embedding-001` |
| `EMBEDDING_DIMENSION` | Output-vector dimension, default `768` |
| `KNOWLEDGE_RETRIEVAL_TOP_K` | Maximum approved chunks considered per search, default `4` |
| `KNOWLEDGE_SIMILARITY_THRESHOLD` | Required minimum cosine similarity (0–1); set after evaluating representative queries |
| `FRONTEND_URL` | Allowed frontend origin, default `http://localhost:5173` |
| `LOG_LEVEL` | Application logging level |

Never commit `.env` or paste credentials into logs, issues, or source files.

MongoDB, Qdrant, and Gemini initialize independently. Temporary outages keep the API running in degraded mode, while service health reports the exact dependency state.

The included AI module is `ai_engine.app.services.ai_service.generate_project_brief`. It calls Gemini through `langchain-google-genai` and runs these stages sequentially in a Python workflow controller: input validation, requirement extraction, requirement classification, clarification and deliverables generation, and output validation. Requirement statuses are `confirmed`, `unclear`, or `missing`, each with a reason.

The API returns an error if Gemini is missing or cannot generate a valid response; it does not fabricate an AI response.

Qdrant creates the configured collection with cosine distance and the configured embedding dimension when the service starts. The model and dimension default to Google's text embedding model and a documented recommended 768-dimensional output; both can be overridden through environment settings. An existing collection with a different vector dimension is left untouched and retrieval/ingestion is marked unavailable until a matching collection is configured. Startup idempotently checks the six approved internal templates/references in `app/data/knowledge_seed.py`; private client sessions and briefs are never ingested automatically. The ingestion service supports plain text, Markdown, and JSON content, plus UTF-8 `.txt`, `.md`, `.markdown`, and `.json` files through `ingest_knowledge_file()`.

Semantic retrieval uses only `approval_status=approved` chunks by default. Retrieval stays explicitly unconfigured until `KNOWLEDGE_SIMILARITY_THRESHOLD` is set; evaluate representative relevant and irrelevant queries before choosing that cutoff. Retrieved excerpts are optional background for clarification and feasibility prompts; they cannot change confirmed requirements, source quotes, client answers, or deterministic validation.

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
