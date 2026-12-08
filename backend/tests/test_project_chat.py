"""Tests for assigned client-freelancer project chat endpoints."""

from copy import deepcopy
from datetime import datetime, timezone
import os
import sys
import threading
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.api.dependencies import require_csrf
from app.main import app
from app.security.authentication import current_user
from tests.auth_test_helpers import TEST_CLIENT, TEST_FREELANCER, TEST_OTHER_CLIENT

SESSION_ASSIGNED = "11111111-1111-4111-8111-111111111111"
SESSION_UNASSIGNED = "22222222-2222-4222-8222-222222222222"
OTHER_FREELANCER_ID = "freelancer-unassigned-1"


class MemoryCollection:
    def __init__(self, documents=()):
        self._lock = threading.Lock()
        self.documents = {}
        for doc in documents:
            item = deepcopy(doc)
            key = item.get("_id") or str(uuid4())
            item.setdefault("_id", key)
            self.documents[key] = item

    @staticmethod
    def _matches(document, query):
        for key, expected in query.items():
            actual = document.get(key)
            if isinstance(expected, dict):
                if "$in" in expected and actual not in expected["$in"]:
                    return False
                if "$ne" in expected:
                    if isinstance(actual, list):
                        if expected["$ne"] in actual:
                            return False
                    elif actual == expected["$ne"]:
                        return False
            elif isinstance(actual, list):
                if isinstance(expected, list):
                    if expected != actual:
                        return False
                elif expected not in actual:
                    return False
            elif actual != expected:
                return False
        return True

    def find_one(self, query, projection=None):
        with self._lock:
            return next(
                (deepcopy(doc) for doc in self.documents.values() if self._matches(doc, query)),
                None,
            )

    def find(self, query, projection=None):
        with self._lock:
            return [deepcopy(doc) for doc in self.documents.values() if self._matches(doc, query)]

    def insert_one(self, document):
        with self._lock:
            item = deepcopy(document)
            key = item.get("_id") or str(uuid4())
            item.setdefault("_id", key)
            self.documents[key] = item
            return SimpleNamespace(inserted_id=key)

    def update_many(self, query, update):
        modified = 0
        with self._lock:
            for doc in self.documents.values():
                if self._matches(doc, query):
                    for field, value in update.get("$addToSet", {}).items():
                        lst = doc.setdefault(field, [])
                        if value not in lst:
                            lst.append(value)
                            modified += 1
        return SimpleNamespace(modified_count=modified)


def _seed_collections():
    now = datetime.now(timezone.utc)
    sessions = MemoryCollection(
        [
            {
                "_id": SESSION_ASSIGNED,
                "session_id": SESSION_ASSIGNED,
                "owner_id": TEST_CLIENT.id,
                "assigned_freelancer_ids": [TEST_FREELANCER.id],
                "original_request": "Build an invoice approval portal for finance teams.",
                "created_at": now,
                "updated_at": now,
            },
            {
                "_id": SESSION_UNASSIGNED,
                "session_id": SESSION_UNASSIGNED,
                "owner_id": TEST_CLIENT.id,
                "assigned_freelancer_ids": [],
                "original_request": "Unassigned project waiting for a freelancer.",
                "created_at": now,
                "updated_at": now,
            },
        ]
    )
    users = MemoryCollection(
        [
            {"_id": TEST_CLIENT.id, "full_name": TEST_CLIENT.full_name, "role": "CLIENT"},
            {"_id": TEST_FREELANCER.id, "full_name": TEST_FREELANCER.full_name, "role": "FREELANCER"},
            {"_id": OTHER_FREELANCER_ID, "full_name": "Other Freelancer", "role": "FREELANCER"},
        ]
    )
    messages = MemoryCollection()
    notifications = MemoryCollection()
    briefs = MemoryCollection()
    return sessions, users, messages, notifications, briefs


def _patch_env(sessions, users, messages, notifications, briefs):
    return (
        patch("app.services.project_chat_service.clarification_sessions_collection", return_value=sessions),
        patch("app.database.mongodb.clarification_sessions_collection", return_value=sessions),
        patch("app.services.project_chat_service.project_messages_collection", return_value=messages),
        patch("app.services.project_chat_service.users_collection", return_value=users),
        patch("app.services.project_chat_service.briefs_collection", return_value=briefs),
        patch("app.services.notification_service.notifications_collection", return_value=notifications),
        patch("app.services.notification_service.users_collection", return_value=users),
        patch("app.services.notification_service.email_delivery_configured", return_value=False),
    )


def test_assigned_client_and_freelancer_can_chat_and_mark_read():
    sessions, users, messages, notifications, briefs = _seed_collections()
    patches = _patch_env(sessions, users, messages, notifications, briefs)
    client = TestClient(app)

    actor_holder = {"user": TEST_CLIENT}
    app.dependency_overrides[current_user] = lambda: actor_holder["user"]
    app.dependency_overrides[require_csrf] = lambda: None
    try:
        with patches[0], patches[1], patches[2], patches[3], patches[4], patches[5], patches[6], patches[7]:
            # Client lists threads: only SESSION_ASSIGNED appears
            res = client.get("/api/v1/chats")
            assert res.status_code == 200
            threads = res.json()["items"]
            assert len(threads) == 1
            assert threads[0]["session_id"] == SESSION_ASSIGNED
            assert threads[0]["assigned_freelancers"][0]["id"] == TEST_FREELANCER.id

            # Client sends a message
            res = client.post(
                f"/api/v1/clarification-sessions/{SESSION_ASSIGNED}/messages",
                json={"content": "Hi! Can we start with the invoice upload flow?"},
            )
            assert res.status_code == 201
            sent = res.json()
            assert sent["sender_id"] == TEST_CLIENT.id
            assert sent["is_read"] is True

            # Notification created for assigned freelancer
            assert len(notifications.documents) == 1
            notif = next(iter(notifications.documents.values()))
            assert notif["recipient_id"] == TEST_FREELANCER.id
            assert notif["type"] == "PROJECT_MESSAGE_RECEIVED"

            # Freelancer sees 1 unread message in chat threads
            actor_holder["user"] = TEST_FREELANCER
            res = client.get("/api/v1/chats")
            assert res.status_code == 200
            assert res.json()["total_unread"] == 1
            assert res.json()["items"][0]["unread_count"] == 1

            # Freelancer marks messages read and replies
            res = client.post(f"/api/v1/clarification-sessions/{SESSION_ASSIGNED}/messages/read")
            assert res.status_code == 200
            assert "1 message(s)" in res.json()["message"]

            res = client.post(
                f"/api/v1/clarification-sessions/{SESSION_ASSIGNED}/messages",
                json={"content": "Yes, I will share the schema today."},
            )
            assert res.status_code == 201

            # Client reads conversation and sees both messages + 1 unread
            actor_holder["user"] = TEST_CLIENT
            res = client.get(f"/api/v1/clarification-sessions/{SESSION_ASSIGNED}/messages")
            assert res.status_code == 200
            body = res.json()
            assert len(body["items"]) == 2
            assert body["unread_count"] == 1
    finally:
        app.dependency_overrides.clear()


def test_unassigned_users_and_unassigned_projects_are_blocked():
    sessions, users, messages, notifications, briefs = _seed_collections()
    patches = _patch_env(sessions, users, messages, notifications, briefs)
    client = TestClient(app)

    actor_holder = {"user": TEST_CLIENT}
    app.dependency_overrides[current_user] = lambda: actor_holder["user"]
    app.dependency_overrides[require_csrf] = lambda: None
    try:
        with patches[0], patches[1], patches[2], patches[3], patches[4], patches[5], patches[6], patches[7]:
            # Client cannot send message to project with no assigned freelancers
            res = client.post(
                f"/api/v1/clarification-sessions/{SESSION_UNASSIGNED}/messages",
                json={"content": "Hello?"},
            )
            assert res.status_code == 422

            # Other client cannot read or post to SESSION_ASSIGNED
            actor_holder["user"] = TEST_OTHER_CLIENT
            assert client.get(f"/api/v1/clarification-sessions/{SESSION_ASSIGNED}/messages").status_code == 404
            assert (
                client.post(
                    f"/api/v1/clarification-sessions/{SESSION_ASSIGNED}/messages",
                    json={"content": "Intruder"},
                ).status_code
                == 404
            )
    finally:
        app.dependency_overrides.clear()
