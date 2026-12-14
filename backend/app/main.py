import asyncio
from contextlib import asynccontextmanager
import logging
import os
from pathlib import Path
from time import perf_counter
from uuid import uuid4

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

from app.api.routes.admin_routes import router as admin_router
from app.api.routes.brief_routes import router as brief_router
from app.api.routes.auth_routes import router as auth_router
from app.api.routes.clarification_session_routes import router as clarification_sessions_router
from app.api.routes.feasibility_routes import router as feasibility_router
from app.api.routes.freelancer_routes import router as freelancer_router
from app.api.routes.health_routes import router as health_router
from app.api.routes.implementation_plan_routes import router as implementation_plan_router
from app.api.routes.meeting_routes import router as meeting_router
from app.api.routes.milestone_routes import router as milestone_router
from app.api.routes.notification_routes import router as notification_router
from app.api.routes.payment_routes import router as payment_router
from app.api.routes.profile_routes import router as profile_router
from app.api.routes.project_agreement_routes import router as project_agreement_router
from app.api.routes.project_chat_routes import router as project_chat_router
from app.api.routes.project_input_routes import router as project_input_router
from app.api.routes.project_progress_routes import router as project_progress_router
from app.api.routes.project_request_routes import router as project_request_router
from app.core.config import get_settings
from app.core.request_context import request_id_var
from app.database.mongodb import close, connect
from app.data.knowledge_seed import seed_approved_knowledge
from app.data.demo_seed import seed_demo_accounts
from app.integrations.qdrant_integration import close as close_qdrant
from app.integrations.qdrant_integration import connect as connect_qdrant
from app.integrations.qdrant_integration import status as qdrant_status
from app.utils.exceptions import register_exception_handlers
from ai_engine.app.llm.gemini import get_gemini_model

settings = get_settings()
logger = logging.getLogger("briefready")


def _initialize_optional_knowledge() -> None:
    try:
        connect_qdrant()
    except Exception:
        logger.warning("Qdrant unavailable; the API will continue in degraded mode")
    if qdrant_status() == "connected":
        try:
            seeded = seed_approved_knowledge()
            logger.info(
                "Approved knowledge seed checked: %d documents, %d chunks",
                len(seeded),
                sum(item.chunks_count for item in seeded),
            )
        except Exception as exc:
            logger.warning("Approved knowledge initialization unavailable: %s", type(exc).__name__)


@asynccontextmanager
async def lifespan(_: FastAPI):
    try:
        connect()
    except Exception:
        logger.warning("MongoDB unavailable; the API will continue in degraded mode")
    if settings.gemini_api_key:
        try:
            get_gemini_model()
        except Exception as exc:
            logger.warning("Gemini unavailable: %s", type(exc).__name__)
    if settings.app_env == "development" and settings.enable_demo_accounts:
        demo_passwords_configured = all(
            secret is not None and bool(secret.get_secret_value().strip())
            for secret in (settings.demo_client_password, settings.demo_freelancer_password)
        )
        if not demo_passwords_configured:
            logger.warning("Demo account seeding is enabled but demo passwords are not configured")
        else:
            try:
                created, unchanged = seed_demo_accounts(settings)
                logger.info(
                    "Development demo accounts checked: %d created, %d left unchanged",
                    created,
                    unchanged,
                )
            except Exception as exc:
                logger.warning("Development demo account initialization unavailable: %s", type(exc).__name__)
    # Knowledge retrieval is optional. Qdrant and embedding calls can take
    # longer than a cold-start request, so initialize them after startup.
    knowledge_task = asyncio.create_task(asyncio.to_thread(_initialize_optional_knowledge))
    try:
        yield
    finally:
        try:
            await knowledge_task
        finally:
            close_qdrant()
            close()


app = FastAPI(title=settings.app_name, version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.frontend_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "OPTIONS"],
    allow_headers=["*"],
)

register_exception_handlers(app)


def _configured_frontend_dist() -> Path | None:
    raw = os.getenv("FRONTEND_DIST_DIR", "").strip()
    if not raw:
        return None
    root = Path(raw).resolve()
    if root.is_dir() and (root / "index.html").is_file():
        return root
    return None


def _resolve_spa_response(url_path: str) -> FileResponse | None:
    dist_root = _configured_frontend_dist()
    if dist_root is None:
        return None
    normalized = url_path.lstrip("/")
    if (
        normalized == "api"
        or normalized.startswith("api/")
        or normalized in {"health", "docs", "openapi.json", "redoc"}
    ):
        return None
    rel_path = Path(normalized) if normalized else Path("index.html")
    if any(part.startswith(".") for part in rel_path.parts):
        return None
    candidate = (dist_root / rel_path).resolve()
    if not candidate.is_relative_to(dist_root):
        return None
    if candidate.is_file():
        cache_control = (
            "public, max-age=31536000, immutable"
            if rel_path.parts and rel_path.parts[0] == "assets"
            else "no-cache"
        )
        return FileResponse(candidate, headers={"Cache-Control": cache_control})
    return FileResponse(dist_root / "index.html", headers={"Cache-Control": "no-cache"})


@app.middleware("http")
async def add_security_headers(request, call_next):
    request_id = str(uuid4())
    token = request_id_var.set(request_id)
    started = perf_counter()
    logger.info("Request received", extra={"request_id": request_id, "stage": "request", "status": "started"})
    content_length = request.headers.get("content-length")
    if content_length and request.url.path.startswith(settings.api_v1_prefix):
        max_bytes = 8_388_608 if request.url.path == f"{settings.api_v1_prefix}/project-inputs/upload" else 1_048_576
        try:
            if int(content_length) > max_bytes:
                request_id_var.reset(token)
                return JSONResponse(
                    status_code=413,
                    content={"error": {"code": "PAYLOAD_TOO_LARGE", "message": "Request body exceeds allowed size limit", "request_id": request_id}},
                )
        except ValueError:
            pass
    response = await call_next(request)
    if response.status_code == 404 and request.method in {"GET", "HEAD"}:
        spa_response = _resolve_spa_response(request.url.path)
        if spa_response is not None:
            response = spa_response
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if settings.app_env == "production":
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    response.headers["X-Request-ID"] = request_id
    if request.url.path.startswith(f"{settings.api_v1_prefix}/auth"):
        response.headers.setdefault("Cache-Control", "no-store")
    logger.info("Request completed", extra={"request_id": request_id, "stage": "request",
        "duration_ms": round((perf_counter() - started) * 1000, 2), "status": response.status_code})
    request_id_var.reset(token)
    return response


@app.get("/health", tags=["health"])
async def health() -> dict[str, str]:
    return {"status": "ok", "message": "BriefReady backend is running"}


app.include_router(admin_router, prefix=settings.api_v1_prefix)
app.include_router(brief_router, prefix=settings.api_v1_prefix)
app.include_router(auth_router, prefix=settings.api_v1_prefix)
app.include_router(clarification_sessions_router, prefix=settings.api_v1_prefix)
app.include_router(feasibility_router, prefix=settings.api_v1_prefix)
app.include_router(freelancer_router, prefix=settings.api_v1_prefix)
app.include_router(health_router, prefix=settings.api_v1_prefix)
app.include_router(implementation_plan_router, prefix=settings.api_v1_prefix)
app.include_router(meeting_router, prefix=settings.api_v1_prefix)
app.include_router(milestone_router, prefix=settings.api_v1_prefix)
app.include_router(notification_router, prefix=settings.api_v1_prefix)
app.include_router(payment_router, prefix=settings.api_v1_prefix)
app.include_router(profile_router, prefix=settings.api_v1_prefix)
app.include_router(project_agreement_router, prefix=settings.api_v1_prefix)
app.include_router(project_chat_router, prefix=settings.api_v1_prefix)
app.include_router(project_input_router, prefix=settings.api_v1_prefix)
app.include_router(project_progress_router, prefix=settings.api_v1_prefix)
app.include_router(project_request_router, prefix=settings.api_v1_prefix)
