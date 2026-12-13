"""Opt-in development-only seeding for demo accounts."""

from datetime import datetime, timezone
from uuid import uuid4

from app.core.config import Settings, get_settings
from app.core.security import hash_password
from app.database.mongodb import freelancer_profiles_collection, users_collection


def seed_demo_accounts(settings: Settings | None = None) -> tuple[int, int]:
    """Create development demo accounts without changing existing accounts.

    Seeding is disabled unless explicitly enabled in development and both
    passwords are supplied through environment configuration. Existing users
    are left untouched, including inactive accounts and their passwords.
    Returns (created_count, unchanged_count).
    """
    cfg = settings or get_settings()
    if cfg.app_env != "development" or not cfg.enable_demo_accounts:
        return 0, 0

    client_password = (
        cfg.demo_client_password.get_secret_value().strip()
        if cfg.demo_client_password
        else ""
    )
    freelancer_password = (
        cfg.demo_freelancer_password.get_secret_value().strip()
        if cfg.demo_freelancer_password
        else ""
    )
    if not client_password or not freelancer_password:
        return 0, 0

    accounts = [
        {
            "email": "client@demo.briefready.ai",
            "password": client_password,
            "full_name": "Demo Client",
            "role": "CLIENT",
        },
        {
            "email": "freelancer@demo.briefready.ai",
            "password": freelancer_password,
            "full_name": "Demo Freelancer",
            "role": "FREELANCER",
        },
    ]

    users = users_collection()
    if users is None:
        return 0, 0

    now = datetime.now(timezone.utc)
    created_count = 0
    unchanged_count = 0

    for account in accounts:
        existing = users.find_one({"email": account["email"]}, projection={"_id": 1})
        if existing:
            unchanged_count += 1
            continue

        user_id = str(uuid4())
        users.insert_one({
            "_id": user_id,
            "email": account["email"],
            "full_name": account["full_name"],
            "password_hash": hash_password(account["password"]),
            "role": account["role"],
            "status": "ACTIVE",
            "created_at": now,
            "updated_at": now,
        })
        created_count += 1

        if account["role"] == "FREELANCER":
            profiles = freelancer_profiles_collection()
            if profiles is not None and profiles.find_one({"user_id": user_id}) is None:
                profiles.insert_one({
                    "user_id": user_id,
                    "photo_url": None,
                    "headline": "Full-Stack Product Engineer",
                    "about_me": "Experienced full-stack developer specializing in React, Python, and FastAPI. I help startups and SMBs build scalable web applications from idea to production.",
                    "location": "Remote",
                    "primary_domains": ["Web Development", "Full Stack", "SaaS"],
                    "secondary_domains": ["UI/UX Design", "API Development"],
                    "skills": ["React", "Python", "FastAPI", "TypeScript", "MongoDB"],
                    "technologies_and_tools": ["Vite", "TailwindCSS", "Git", "Docker"],
                    "years_of_experience": 5,
                    "preferred_project_types": ["Web Applications", "API Development", "MVP Development"],
                    "portfolio": [],
                    "availability_status": "ACTIVE",
                    "availability_updated_at": now,
                    "preferred_budget_range": "$5,000 - $15,000",
                    "preferred_project_duration": "2-8 weeks",
                    "weekly_capacity": "25-35 hours",
                    "preferred_currency": "USD",
                    "hourly_rate": 75.0,
                    "ui_ux_hourly_rate": 70.0,
                    "frontend_hourly_rate": 80.0,
                    "backend_hourly_rate": 85.0,
                    "database_hourly_rate": 75.0,
                    "security_hourly_rate": 90.0,
                    "ai_hourly_rate": 95.0,
                    "integration_hourly_rate": 80.0,
                    "infra_hourly_rate": 70.0,
                    "qa_devops_hourly_rate": 65.0,
                    "maintenance_monthly_rate": 1200.0,
                    "created_at": now,
                    "updated_at": now,
                })

    return created_count, unchanged_count
