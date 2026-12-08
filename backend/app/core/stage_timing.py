from contextlib import asynccontextmanager, contextmanager
from datetime import datetime, timezone
import logging
from time import perf_counter

from app.core.request_context import current_request_id

logger = logging.getLogger("briefready")


@contextmanager
def trace_sync_stage(stage: str):
    started_at = datetime.now(timezone.utc).isoformat()
    started = perf_counter()
    try:
        yield
    except Exception as exc:
        logger.exception("Pipeline stage failed", extra={
            "request_id": current_request_id(), "stage": stage, "started_at": started_at,
            "completed_at": datetime.now(timezone.utc).isoformat(),
            "duration_ms": round((perf_counter() - started) * 1000, 2),
            "status": "failed", "exception_type": type(exc).__name__,
        })
        raise
    else:
        logger.info("Pipeline stage completed", extra={
            "request_id": current_request_id(), "stage": stage, "started_at": started_at,
            "completed_at": datetime.now(timezone.utc).isoformat(),
            "duration_ms": round((perf_counter() - started) * 1000, 2), "status": "success",
        })


@asynccontextmanager
async def trace_stage(stage: str):
    started_at = datetime.now(timezone.utc).isoformat()
    started = perf_counter()
    try:
        yield
    except Exception as exc:
        logger.exception(
            "Pipeline stage failed",
            extra={"request_id": current_request_id(), "stage": stage,
                   "started_at": started_at, "duration_ms": round((perf_counter() - started) * 1000, 2),
                   "completed_at": datetime.now(timezone.utc).isoformat(),
                   "status": "failed", "exception_type": type(exc).__name__},
        )
        raise
    else:
        logger.info(
            "Pipeline stage completed",
            extra={"request_id": current_request_id(), "stage": stage,
                   "started_at": started_at, "completed_at": datetime.now(timezone.utc).isoformat(),
                   "duration_ms": round((perf_counter() - started) * 1000, 2), "status": "success"},
        )
