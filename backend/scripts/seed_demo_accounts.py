"""
Seed demo accounts for Client and Freelancer roles.
Run this script to create demo login accounts for testing.
"""
import sys
from pathlib import Path

# Add parent directory to path so we can import app modules
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from datetime import datetime, timezone
from uuid import uuid4

from app.core.security import hash_password
from app.database.mongodb import connect, users_collection, freelancer_profiles_collection
from app.core.config import get_settings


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


def seed_demo_accounts():
    """Create or update demo accounts in MongoDB."""
    settings = get_settings()
    
    if not settings.mongodb_uri:
        print("❌ MONGODB_URI not configured. Cannot seed demo accounts.")
        return False
    
    try:
        connect()
        users = users_collection()
        
        if users is None:
            print("❌ Could not connect to users collection.")
            return False
        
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
                print(f"✅ Updated demo account: {account['email']} ({account['role']})")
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
                print(f"✅ Created demo account: {account['email']} ({account['role']})")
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
                                "headline": "Demo Freelancer Account",
                                "about_me": "This is a demo freelancer account for testing BriefReady features.",
                                "location": None,
                                "primary_domains": ["Web Development", "Full Stack"],
                                "secondary_domains": ["UI/UX Design"],
                                "skills": ["React", "Python", "FastAPI", "TypeScript"],
                                "technologies_and_tools": ["Vite", "MongoDB", "Git"],
                                "years_of_experience": 5,
                                "preferred_project_types": ["Web Applications", "API Development"],
                                "portfolio": [],
                                "availability_status": "ACTIVE",
                                "availability_updated_at": now,
                                "preferred_budget_range": "$5,000 - $10,000",
                                "preferred_project_duration": "1-3 months",
                                "weekly_capacity": "20-30 hours",
                                "created_at": now,
                                "updated_at": now,
                            })
                            print(f"   ✅ Created default freelancer profile for {account['email']}")
        
        print(f"\n📊 Summary: {created_count} created, {updated_count} updated")
        print(f"\n🔐 Demo Credentials:")
        print(f"   Client:     client@demo.briefready.ai / demo1234")
        print(f"   Freelancer: freelancer@demo.briefready.ai / demo1234")
        
        return True
        
    except Exception as e:
        print(f"❌ Error seeding demo accounts: {e}")
        import traceback
        traceback.print_exc()
        return False


if __name__ == "__main__":
    print("🌱 Seeding demo accounts...\n")
    success = seed_demo_accounts()
    sys.exit(0 if success else 1)
