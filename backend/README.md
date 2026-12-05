# BriefReady backend

FastAPI API and Gemini/LangGraph engine for brief generation. It validates the request and generated schema, checks source quotes (and calls the evidence module when configured), then stores the result in MongoDB Atlas when configured.

## Run locally

From this directory:

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Set GEMINI_API_KEY in .env before generating briefs.
uvicorn app.main:app --reload
```

Swagger UI: `http://localhost:8000/docs`; health: `http://localhost:8000/health`.

The included AI module is the default `AI_MODULE`/`AI_FUNCTION` (`ai_engine.app.services.ai_service.generate_project_brief`). It calls Gemini through LangChain and runs the extraction, classification, clarification, deliverables, and brief stages in LangGraph. Set `GEMINI_API_KEY`; optionally set `GEMINI_MODEL` (default `gemini-2.5-flash`). The async callable takes `project_description` and returns the shared response structure. Requirement statuses are `confirmed`, `unclear`, or `missing`, each with a reason. Set `EVIDENCE_MODULE` and `EVIDENCE_FUNCTION` to Aditya's callable, taking `(project_description, requirements)` and returning the validated requirement list. If that module is absent, the API still enforces exact source substring checks and marks each requirement's `evidence.verified` value.

The API returns an error if `GEMINI_API_KEY` is missing or Gemini cannot generate a valid response; it does not fabricate an AI response. MongoDB persistence is enabled by setting `MONGODB_URI`; without it, generation works without persistence. The frontend origin defaults to `http://localhost:3000`; use a comma-separated `FRONTEND_ORIGINS` value for additional origins.

## API

`POST /api/v1/briefs/generate`

```json
{"project_description":"Build an e-commerce site where users can browse products and pay online."}
```

The response includes `brief_id`, original request, requirements with evidence, deliverables, clarification questions, structured brief, and UTC timestamps. Empty/short descriptions and extra request fields are rejected by Pydantic.
