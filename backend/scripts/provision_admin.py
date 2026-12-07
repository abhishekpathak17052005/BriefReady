"""Provision an administrator through a trusted interactive server-side process."""

from datetime import datetime, timezone
from getpass import getpass
from uuid import uuid4

from pymongo.errors import DuplicateKeyError

from app.core.security import hash_password
from app.database import mongodb


def main() -> int:
    full_name = input("Admin full name: ").strip()
    email = input("Admin email: ").strip().lower()
    password = getpass("Admin password (minimum 8 characters): ")
    confirmation = getpass("Confirm admin password: ")
    if len(full_name) < 2 or "@" not in email or len(password) < 8:
        print("Name, email, or password does not meet the required format.")
        return 2
    if password != confirmation:
        print("Passwords do not match.")
        return 2
    try:
        mongodb.connect()
        users = mongodb.users_collection()
        now = datetime.now(timezone.utc)
        users.insert_one({
            "_id": str(uuid4()),
            "full_name": full_name,
            "email": email,
            "password_hash": hash_password(password),
            "role": "ADMIN",
            "status": "ACTIVE",
            "created_at": now,
            "updated_at": now,
        })
    except DuplicateKeyError:
        print("An account with this email already exists.")
        return 1
    except Exception:
        print("Administrator provisioning failed. Check the server configuration and database availability.")
        return 1
    finally:
        mongodb.close()
    print("Administrator provisioned successfully.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
