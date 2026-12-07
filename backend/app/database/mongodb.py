from pymongo import MongoClient
from pymongo.collection import Collection
import certifi

from app.core.config import get_settings

_client: MongoClient | None = None
_status = "disconnected"
_database_name: str | None = None


def connect() -> None:
    global _client, _status, _database_name
    uri = get_settings().mongodb_uri
    if not uri:
        _status = "disconnected"
        raise RuntimeError("MONGODB_URI is not configured")
    _client = MongoClient(
        uri,
        serverSelectionTimeoutMS=5000,
        connectTimeoutMS=5000,
        maxPoolSize=20,
        retryWrites=True,
        tlsCAFile=certifi.where(),
    )
    _client.admin.command("ping")
    _database_name = get_settings().mongodb_database
    database = _client[_database_name]
    database["users"].create_index("email", unique=True)
    database["users"].create_index([("role", 1), ("status", 1), ("full_name", 1)])
    database["auth_sessions"].create_index("expires_at", expireAfterSeconds=0)
    database["auth_sessions"].create_index("user_id")
    database["clarification_sessions"].create_index("owner_id")
    database["clarification_sessions"].create_index("assigned_freelancer_ids")
    database["clarification_sessions"].create_index([("owner_id", 1), ("updated_at", -1)])
    database["clarification_sessions"].create_index([("assigned_freelancer_ids", 1), ("updated_at", -1)])
    database["clarification_sessions"].create_index([("status", 1), ("updated_at", -1)])
    database["briefs"].create_index("owner_id")
    database["briefs"].create_index([("clarification_session_id", 1), ("brief_id", 1)])
    database["feasibility_reports"].create_index("session_id")
    database["assignment_audit_logs"].create_index([("session_id", 1), ("timestamp", -1)])
    database["assignment_audit_logs"].create_index([("actor_id", 1), ("timestamp", -1)])
    database["admin_audit_logs"].create_index([("timestamp", -1)])
    database["admin_audit_logs"].create_index([("target_user_id", 1), ("timestamp", -1)])
    database["admin_audit_logs"].create_index([("session_id", 1), ("timestamp", -1)])
    _status = "connected"


def close() -> None:
    global _client, _status, _database_name
    if _client is not None:
        _client.close()
        _client = None
    _status = "disconnected"
    _database_name = None


def status() -> str:
    return _status


def briefs_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["briefs"]


def clarification_sessions_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["clarification_sessions"]


def feasibility_reports_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["feasibility_reports"]


def users_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["users"]


def auth_sessions_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["auth_sessions"]


def assignment_audit_logs_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["assignment_audit_logs"]


def admin_audit_logs_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["admin_audit_logs"]
