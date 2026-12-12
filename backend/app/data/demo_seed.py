"""
Seed demo accounts at application startup.
This creates demo Client and Freelancer accounts with predefined credentials.
"""
from datetime import datetime, timezone
from uuid import uuid4

from app.core.security import hash_password
from app.database.mongodb import users_collection, freelancer_profiles_collection


DEMO_ACCOUNTS = [
    {
        "email": "client@demo.briefready.ai",
        "password": "demo1234",
        "full_name": "Demo Client",
        "role": "CLIENT",
    },
    {
        "email": "freelancer@demo.briefready.ai",
        "password": "demo1234",
        "full_name": "Demo Freelancer",
        "role": "FREELANCER",
    },
]


def seed_demo_accounts() -> tuple[int, int]:
    """
    Create or update demo accounts in MongoDB.
    Returns (created_count, updated_count).
    """
    users = users_collection()
    if users is None:
        return (0, 0)
    
    now = datetime.now(timezone.utc)
    created_count = 0
    updated_count = 0
    
    for account in DEMO_ACCOUNTS:
        existing = users.find_one({"email": account["email"]})
        
        if existing:
            # Update password in case it was changed
            users.update_one(
                {"email": account["email"]},
                {
                    "$set": {
                        "password_hash": hash_password(account["password"]),
                        "status": "ACTIVE",
                        "updated_at": now,
                    }
                },
            )
            updated_count += 1
        else:
            # Create new account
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
            
            # Create default freelancer profile if it's a freelancer account
            if account["role"] == "FREELANCER":
                profiles = freelancer_profiles_collection()
                if profiles is not None:
                    existing_profile = profiles.find_one({"user_id": user_id})
                    if not existing_profile:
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
                            # Rate card with sample pricing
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
    
    return (created_count, updated_count)
