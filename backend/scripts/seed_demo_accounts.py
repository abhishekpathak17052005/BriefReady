"""Create opt-in demo accounts in a development database."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import get_settings
from app.data.demo_seed import seed_demo_accounts
from app.database.mongodb import close, connect


def main() -> int:
    settings = get_settings()
    if settings.app_env != "development" or not settings.enable_demo_accounts:
        print("Demo seeding is disabled. It can only run when explicitly enabled in development.")
        return 1
    demo_passwords_configured = all(
        secret is not None and bool(secret.get_secret_value().strip())
        for secret in (settings.demo_client_password, settings.demo_freelancer_password)
    )
    if not demo_passwords_configured:
        print("Configure separate demo client and freelancer passwords before seeding.")
        return 1

    try:
        connect()
        created, unchanged = seed_demo_accounts(settings)
        print(f"Demo seed complete: {created} created, {unchanged} existing accounts left unchanged.")
        return 0
    except Exception as exc:
        print(f"Demo seeding failed ({type(exc).__name__}).")
        return 1
    finally:
        close()


if __name__ == "__main__":
    raise SystemExit(main())
