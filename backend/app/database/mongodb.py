from pymongo import MongoClient
from pymongo.collection import Collection

from app.core.config import get_settings

_client: MongoClient | None = None


def connect() -> None:
    global _client
    uri = get_settings().mongodb_uri
    if not uri:
        return
    _client = MongoClient(uri, serverSelectionTimeoutMS=5000)
    _client.admin.command("ping")


def close() -> None:
    global _client
    if _client is not None:
        _client.close()
        _client = None


def briefs_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["briefs"]
