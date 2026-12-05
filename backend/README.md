# BriefReady

**BriefReady** is an AI-powered project scoping platform built for CodeAstra India 2026 (Round 2).
It turns vague client project descriptions into clear, structured project briefs.

## What it does

A client describes their project idea in plain language. BriefReady then:

- Extracts requirements and classifies each as **confirmed**, **unclear** or **missing**
- Links each requirement to its **original source quote**
- Generates a **deliverables checklist**
- Suggests **clarification questions** for gaps
- Produces a **structured project brief** that the user can review, edit and copy

## Team and modules

| Module | Owner |
|---|---|
| React frontend | Sanika |
| AI processing (Gemini, LangChain, LangGraph) | Abhishek |
| Evidence validation (source quote checks) | Aditya |
| FastAPI backend, API integration, MongoDB Atlas | Ishika |

## Tech stack

- Python, FastAPI, Pydantic, Uvicorn
- MongoDB Atlas
- React (frontend)
- Gemini API, LangChain, LangGraph (AI module)

## Backend

The FastAPI backend runs the full flow:
React frontend → AI module → evidence validation → MongoDB Atlas → response.

## Setup

```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env   # then fill in real values
```

## Run

```powershell
uvicorn app.main:app --reload
```

- Health check: http://localhost:8000/health
- Swagger UI: http://localhost:8000/docs
- ReDoc: http://localhost:8000/redoc

## Environment variables

| Variable | Description | Default |
|---|---|---|
| `APP_NAME` | Application name | `BriefReady` |
| `APP_ENV` | `development` / `production` | `development` |
| `DEBUG` | Verbose logging | `false` |
| `API_V1_PREFIX` | Prefix for versioned routes | `/api/v1` |
| `CORS_ORIGINS` | Comma-separated allowed frontend origins | `http://localhost:5173,http://localhost:3000` |
| `GEMINI_API_KEY` | Gemini key (used by the AI module) | – |
| `MONGODB_URI` | MongoDB Atlas connection string | – |
| `MONGODB_DB_NAME` | Database name | `briefready` |


## Error format

Every error response has the same shape:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [{ "field": "project_description", "message": "..." }]
  }
}
```

Codes: `VALIDATION_ERROR`, `INVALID_INPUT`, `NOT_FOUND`, `METHOD_NOT_ALLOWED`,
`AI_PROCESSING_ERROR`, `EVIDENCE_VALIDATION_ERROR`, `DATABASE_ERROR`, `INTERNAL_ERROR`.

## Structure

```
backend/
  app/
    main.py                 # app factory, CORS, routers, error handlers
    api/
      router.py             # /api/v1 aggregator
      routes/
        health_routes.py    # GET /health
    core/config.py          # env-based settings
    utils/exceptions.py     # custom exceptions + global handlers
    schemas/  services/  database/  integrations/   # later modules
```
