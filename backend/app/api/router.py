"""Aggregates all versioned API routes under settings.api_v1_prefix (/api/v1).

Module 2 will add: api_router.include_router(brief_routes.router)
"""

from fastapi import APIRouter

api_router = APIRouter()
