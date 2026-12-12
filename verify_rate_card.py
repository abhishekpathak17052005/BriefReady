#!/usr/bin/env python3
"""Quick script to verify demo freelancer rate card"""
import os
import sys
from pathlib import Path

# Add backend to path
backend_path = Path(__file__).parent / "backend"
sys.path.insert(0, str(backend_path))

from app.database.mongodb import connect, users_collection, freelancer_profiles_collection

def main():
    print("Connecting to MongoDB...")
    connect()
    
    users = users_collection()
    profiles = freelancer_profiles_collection()
    
    if users is None or profiles is None:
        print("❌ Could not connect to collections")
        return
    
    print("\n✓ Connected to MongoDB")
    
    # Find demo freelancer
    freelancer = users.find_one({"email": "freelancer@demo.briefready.ai"})
    if not freelancer:
        print("❌ Demo freelancer not found")
        return
    
    print(f"✅ Found demo freelancer: {freelancer.get('full_name')}")
    user_id = freelancer.get("_id")
    
    # Find profile
    profile = profiles.find_one({"user_id": user_id})
    if not profile:
        print("❌ Freelancer profile not found")
        return
    
    print(f"✅ Found freelancer profile")
    
    # Check rate card fields
    rate_fields = [
        "preferred_currency",
        "hourly_rate",
        "ui_ux_hourly_rate",
        "frontend_hourly_rate",
        "backend_hourly_rate",
        "database_hourly_rate",
        "security_hourly_rate",
        "ai_hourly_rate",
        "integration_hourly_rate",
        "infra_hourly_rate",
        "qa_devops_hourly_rate",
        "maintenance_monthly_rate",
    ]
    
    print("\n📊 Rate Card:")
    has_rates = False
    for field in rate_fields:
        value = profile.get(field)
        if value is not None:
            has_rates = True
            if field == "preferred_currency":
                print(f"   - Currency: {value}")
            else:
                field_name = field.replace("_", " ").title()
                print(f"   - {field_name}: ${value}")
        else:
            field_name = field.replace("_", " ").title()
            print(f"   - {field_name}: NOT SET")
    
    if has_rates:
        print("\n✅ Rate card has data")
    else:
        print("\n❌ Rate card is empty - needs seeding")

if __name__ == "__main__":
    main()
