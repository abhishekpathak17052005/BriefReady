# syntax=docker/dockerfile:1

FROM node:22-alpine AS frontend-builder
WORKDIR /app/frontend
RUN corepack enable

COPY frontend/package.json frontend/pnpm-lock.yaml frontend/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY frontend/ ./
RUN pnpm run build

FROM python:3.12-slim AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    FRONTEND_DIST_DIR=/app/frontend_dist

WORKDIR /app/backend

COPY backend/requirements.txt backend/requirements-bert.txt ./
ARG INSTALL_BERT_DEPENDENCIES=false
RUN if [ "$INSTALL_BERT_DEPENDENCIES" = "true" ]; then \
      pip install --no-cache-dir -r requirements-bert.txt; \
    else \
      pip install --no-cache-dir -r requirements.txt; \
    fi

COPY backend/ ./
COPY --from=frontend-builder /app/frontend/dist /app/frontend_dist

EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers ${WEB_CONCURRENCY:-1}"]
