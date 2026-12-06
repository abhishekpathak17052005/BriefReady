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
