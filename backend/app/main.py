from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes.brief_routes import router as brief_router
from app.api.routes.clarification_session_routes import router as clarification_sessions_router
from app.api.routes.health_routes import router as health_router
from app.core.config import get_settings
from app.database.mongodb import close, connect
from app.integrations.qdrant_integration import close as close_qdrant
from app.integrations.qdrant_integration import connect as connect_qdrant
from app.utils.exceptions import register_exception_handlers
from ai_engine.app.llm.gemini import get_gemini_model

settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    try:
        connect()
    except Exception:
        import logging
        logging.getLogger("briefready").warning(
            "MongoDB unavailable; the API will continue in degraded mode"
        )
    try:
        connect_qdrant()
    except Exception:
        import logging
        logging.getLogger("briefready").warning(
            "Qdrant unavailable; the API will continue in degraded mode"
        )
    if settings.gemini_api_key:
        try:
            get_gemini_model()
        except Exception as exc:
            import logging
            logging.getLogger("briefready").warning("Gemini unavailable: %s", type(exc).__name__)
    yield
    close_qdrant()
    close()


app = FastAPI(title=settings.app_name, version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.frontend_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "OPTIONS"],
    allow_headers=["*"],
)

register_exception_handlers(app)


@app.get("/health", tags=["health"])
async def health() -> dict[str, str]:
    return {"status": "ok", "message": "BriefReady backend is running"}


app.include_router(brief_router, prefix=settings.api_v1_prefix)
app.include_router(clarification_sessions_router, prefix=settings.api_v1_prefix)
app.include_router(health_router, prefix=settings.api_v1_prefix)
