#!/usr/bin/env python3
"""Quick script to verify demo accounts exist in MongoDB"""
import os
import sys
from pathlib import Path

# Add backend to path
backend_path = Path(__file__).parent / "backend"
sys.path.insert(0, str(backend_path))

from app.database.mongodb import connect, users_collection

def main():
    print("Connecting to MongoDB...")
    connect()
    
    users = users_collection()
    if users is None:
        print("❌ Could not connect to users collection")
        return
    
    print("\n✓ Connected to MongoDB")
    print("\nSearching for demo accounts...")
    
    demo_emails = [
        "client@demo.briefready.ai",
        "freelancer@demo.briefready.ai"
    ]
    
    for email in demo_emails:
        user = users.find_one({"email": email})
        if user:
            print(f"✅ Found: {email}")
            print(f"   - Name: {user.get('full_name')}")
            print(f"   - Role: {user.get('role')}")
            print(f"   - Status: {user.get('status')}")
        else:
            print(f"❌ NOT FOUND: {email}")
    
    print("\nTotal users in database:", users.count_documents({}))

if __name__ == "__main__":
    main()
