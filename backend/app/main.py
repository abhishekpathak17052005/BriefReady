from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.routes.brief_routes import router as brief_router
from app.core.config import get_settings
from app.database.mongodb import close, connect

settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    try:
        connect()
    except Exception as exc:
        raise RuntimeError("MongoDB connection failed; check MONGODB_URI") from exc
    yield
    close()


app = FastAPI(title=settings.app_name, version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.frontend_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "OPTIONS"],
    allow_headers=["*"],
)


@app.get("/health", tags=["health"])
async def health() -> dict[str, str]:
    return {"status": "ok", "message": "BriefReady backend is running"}


@app.exception_handler(Exception)
async def unexpected_error_handler(_: Request, exc: Exception) -> JSONResponse:
    return JSONResponse(status_code=500, content={"detail": "An unexpected server error occurred"})


app.include_router(brief_router, prefix=settings.api_v1_prefix)
