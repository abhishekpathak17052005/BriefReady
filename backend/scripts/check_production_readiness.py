"""Sanitized BriefReady configuration & deployment readiness preflight script."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.core.config import evaluate_production_readiness, get_settings


def _probe_services() -> dict[str, str]:
    from app.api.routes.health_routes import gemini_status
    from app.database.mongodb import close as close_mongo
    from app.database.mongodb import connect as connect_mongo
    from app.database.mongodb import status as mongodb_status
    from app.integrations.qdrant_integration import (
        collection_status,
        connect as connect_qdrant,
        status as qdrant_status,
    )

    try:
        try:
            connect_mongo()
        except Exception as exc:
            mongo_state = f"error:{type(exc).__name__}"
        else:
            mongo_state = mongodb_status()
        connect_qdrant()
        return {
            "mongodb": mongo_state,
            "qdrant": qdrant_status(),
            "qdrant_collection": collection_status(),
            "gemini": gemini_status(),
        }
    finally:
        close_mongo()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Verify BriefReady environment settings without printing secrets."
    )
    parser.add_argument(
        "--strict-production",
        action="store_true",
        help="Exit non-zero unless all production deployment blockers pass.",
    )
    parser.add_argument(
        "--check-services",
        action="store_true",
        help="Attempt live MongoDB and Qdrant connectivity checks.",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Emit sanitized JSON report instead of human-readable output.",
    )
    args = parser.parse_args(argv)

    settings = get_settings()
    report = dict(evaluate_production_readiness(settings))
    if args.check_services:
        report["services"] = _probe_services()

    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print(f"Environment        : {report['environment']}")
        print(f"Active config ready: {report['ready']}")
        print(f"Production ready   : {report['production_ready']}")
        checks = report["checks"]
        print("Checks:")
        for key, value in checks.items():
            print(f"  - {key}: {value}")
        if report["issues"]:
            print("Active environment issues:")
            for item in report["issues"]:
                print(f"  [ERROR] {item}")
        if report["production_issues"]:
            print("Production blockers:")
            for item in report["production_issues"]:
                print(f"  [BLOCKER] {item}")
        if report["warnings"]:
            print("Warnings:")
            for item in report["warnings"]:
                print(f"  [WARN] {item}")
        if "services" in report:
            print("Service connectivity:")
            for svc, status in report["services"].items():
                print(f"  - {svc}: {status}")

    if args.strict_production and not report["production_ready"]:
        return 1
    if not report["ready"]:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
