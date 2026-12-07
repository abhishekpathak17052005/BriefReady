"""Unit & integration tests for Qdrant knowledge ingestion, retrieval, and AI workflow wiring."""

from copy import deepcopy
from datetime import datetime, timezone
import os
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, Mock, patch
from uuid import UUID

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from ai_engine.app.nodes.analysis import identify_unresolved_decisions
from ai_engine.app.schemas import (
    ClassifiedRequirement,
    ClarificationDecisionDraft,
    ClarificationDecisionResult,
)
from app.core.config import get_settings
from app.data.knowledge_seed import INITIAL_KNOWLEDGE_DOCUMENTS
from app.integrations import qdrant_integration
from app.integrations.embedding_integration import (
    EmbeddingConfigurationError,
    EmbeddingGenerationError,
    embed_text,
    embed_texts,
)
from app.integrations.feasibility_validator import validate_feasibility_report
from app.schemas.knowledge_schema import KnowledgeDocumentInput
from app.services.clarification_session_service import create_clarification_session
from tests.auth_test_helpers import TEST_CLIENT
from app.services.feasibility_service import assess_clarification_session_feasibility
from app.services.knowledge_ingestion_service import (
    chunk_text,
    extract_document_text,
    ingest_knowledge_document,
    ingest_knowledge_file,
    remove_knowledge_document,
)
from app.services.knowledge_retrieval_service import retrieve_knowledge
from tests.test_feasibility_service import FakeCollection, SESSION_ID, make_session_document
from tests.test_feasibility_validation import _sample_raw_report


class FakeQdrantClient:
    """In-memory mock mimicking qdrant-client 1.20+ collection, scroll, upsert, delete, query_points."""

    def __init__(self, *, dim: int = 768, fail_query: bool = False) -> None:
        self.dim = dim
        self.fail_query = fail_query
        self.fail_upsert = False
        self.fail_delete = False
        self.collections: dict[str, int] = {}
        self.points: dict[str, dict[str, dict]] = {}
        self.indexes: dict[str, set[str]] = {}

    def get_collections(self):
        return SimpleNamespace(
            collections=[SimpleNamespace(name=name) for name in self.collections]
        )

    def collection_exists(self, collection_name: str) -> bool:
        return collection_name in self.collections

    def get_collection(self, collection_name: str):
        size = self.collections[collection_name]
        return SimpleNamespace(
            points_count=len(self.points.get(collection_name, {})),
            config=SimpleNamespace(params=SimpleNamespace(vectors=SimpleNamespace(size=size))),
        )

    def create_collection(self, collection_name: str, vectors_config):
        self.collections[collection_name] = int(vectors_config.size)
        self.points.setdefault(collection_name, {})

    def create_payload_index(self, collection_name: str, field_name: str, field_schema):
        self.indexes.setdefault(collection_name, set()).add(field_name)

    def _matches_filter(self, payload: dict, flt) -> bool:
        if flt is None:
            return True
        for cond in getattr(flt, "must", None) or []:
            val = payload.get(cond.key)
            match = cond.match
            if hasattr(match, "value") and val != match.value:
                return False
            if hasattr(match, "any") and val not in match.any:
                return False
        return True

    def scroll(self, collection_name: str, scroll_filter=None, limit: int = 100, with_payload=True, with_vectors=False):
        matched = [
            SimpleNamespace(id=pid, payload=deepcopy(entry["payload"]))
            for pid, entry in self.points.get(collection_name, {}).items()
            if self._matches_filter(entry["payload"], scroll_filter)
        ]
        return matched[:limit], None

    def upsert(self, collection_name: str, points: list):
        if self.fail_upsert:
            raise RuntimeError("simulated upsert failure")
        bucket = self.points.setdefault(collection_name, {})
        for pt in points:
            bucket[str(pt.id)] = {"vector": list(pt.vector), "payload": deepcopy(pt.payload)}

    def delete(self, collection_name: str, points_selector):
        if self.fail_delete:
            raise RuntimeError("simulated delete failure")
        flt = getattr(points_selector, "filter", None)
        bucket = self.points.setdefault(collection_name, {})
        point_ids = getattr(points_selector, "points", None)
        to_remove = (
            [str(point_id) for point_id in point_ids if str(point_id) in bucket]
            if point_ids is not None
            else [pid for pid, entry in bucket.items() if self._matches_filter(entry["payload"], flt)]
        )
        for pid in to_remove:
            del bucket[pid]

    def close(self) -> None:
        return None

    def query_points(
        self,
        collection_name: str,
        query: list[float],
        query_filter=None,
        limit: int = 4,
        score_threshold: float | None = None,
        with_payload: bool = True,
    ):
        if self.fail_query:
            raise RuntimeError("Qdrant query timeout")
        scored = []
        for pid, entry in self.points.get(collection_name, {}).items():
            if not self._matches_filter(entry["payload"], query_filter):
                continue
            vec = entry["vector"]
            dot = sum(a * b for a, b in zip(query, vec))
            if score_threshold is not None and dot < score_threshold:
                continue
            scored.append(SimpleNamespace(id=pid, score=dot, payload=deepcopy(entry["payload"])))
        scored.sort(key=lambda item: item.score, reverse=True)
        return SimpleNamespace(points=scored[:limit])


def _keyword_vector(text: str, dim: int = 128) -> list[float]:
    lower = text.lower()
    vec = [0.05] * dim
    if any(k in lower for k in ("clinic", "doctor", "patient", "appointment", "medical")):
        vec[0] = 1.0
    if any(k in lower for k in ("commerce", "product", "cart", "checkout", "store")):
        vec[1] = 1.0
    if any(k in lower for k in ("auth", "login", "rbac", "oauth", "role")):
        vec[2] = 1.0
    if any(k in lower for k in ("deploy", "hosting", "dns", "ssl", "cloud")):
        vec[3] = 1.0
    norm = sum(x * x for x in vec) ** 0.5
    return [x / norm for x in vec]


class TestEmbeddingsAndCollection(unittest.TestCase):
    def test_embed_texts_normalizes_and_validates_dimension(self) -> None:
        settings = get_settings().model_copy(
            update={
                "gemini_api_key": SimpleNamespace(get_secret_value=lambda: "fake-key"),
                "gemini_embedding_model": "gemini-embedding-001",
                "embedding_dimension": 128,
            }
        )
        fake_response = SimpleNamespace(
            embeddings=[SimpleNamespace(values=[3.0, 4.0] + [0.0] * 126)]
        )
        embed_content = Mock(return_value=fake_response)
        fake_client = SimpleNamespace(models=SimpleNamespace(embed_content=embed_content))
        with (
            patch("app.integrations.embedding_integration.get_settings", return_value=settings),
            patch("app.integrations.embedding_integration._build_genai_client", return_value=fake_client),
        ):
            vec = embed_text("clinic booking", task_type="RETRIEVAL_QUERY")

        self.assertEqual(len(vec), 128)
        self.assertAlmostEqual(vec[0], 0.6, places=5)
        self.assertAlmostEqual(vec[1], 0.8, places=5)

    def test_embedding_request_uses_configured_google_model_and_exact_dimension(self) -> None:
        settings = get_settings().model_copy(
            update={
                "gemini_api_key": SimpleNamespace(get_secret_value=lambda: "fake-key"),
                "gemini_embedding_model": "gemini-embedding-001",
                "embedding_dimension": 768,
            }
        )
        fake_response = SimpleNamespace(
            embeddings=[SimpleNamespace(values=[1.0] + [0.0] * 767)]
        )
        request = {}

        def fake_embed_content(**kwargs):
            request.update(kwargs)
            return fake_response

        fake_client = SimpleNamespace(models=SimpleNamespace(embed_content=fake_embed_content))
        with (
            patch("app.integrations.embedding_integration.get_settings", return_value=settings),
            patch("app.integrations.embedding_integration._build_genai_client", return_value=fake_client),
        ):
            vector = embed_text("clinic patients schedule", task_type="RETRIEVAL_QUERY")

        self.assertEqual(len(vector), 768)
        self.assertEqual(request["model"], "gemini-embedding-001")
        self.assertEqual(request["contents"], ["clinic patients schedule"])
        self.assertEqual(request["config"].output_dimensionality, 768)
        self.assertEqual(request["config"].task_type, "RETRIEVAL_QUERY")

    def test_embed_raises_on_missing_config_or_dimension_mismatch(self) -> None:
        unconfigured = get_settings().model_copy(
            update={"gemini_embedding_model": None, "embedding_dimension": None}
        )
        with patch("app.integrations.embedding_integration.get_settings", return_value=unconfigured):
            with self.assertRaises(EmbeddingConfigurationError):
                embed_text("clinic booking")

        configured = get_settings().model_copy(
            update={
                "gemini_api_key": SimpleNamespace(get_secret_value=lambda: "fake-key"),
                "gemini_embedding_model": "gemini-embedding-001",
                "embedding_dimension": 768,
            }
        )
        wrong_dim_resp = SimpleNamespace(embeddings=[SimpleNamespace(values=[0.1, 0.2, 0.3])])
        fake_client = SimpleNamespace(
            models=SimpleNamespace(embed_content=lambda **_kwargs: wrong_dim_resp)
        )
        with (
            patch("app.integrations.embedding_integration.get_settings", return_value=configured),
            patch("app.integrations.embedding_integration._build_genai_client", return_value=fake_client),
        ):
            with self.assertRaises(EmbeddingGenerationError):
                embed_texts(["clinic booking"])

    def test_collection_initialization_creates_collection_and_payload_indexes(self) -> None:
        fake_qdrant = FakeQdrantClient(dim=128)
        settings = get_settings().model_copy(
            update={
                "qdrant_url": "https://demo-cluster.us-east4-0.gcp.cloud.qdrant.io",
                "qdrant_api_key": SimpleNamespace(get_secret_value=lambda: "fake-qdrant-key"),
                "qdrant_collection": "briefready_knowledge",
                "gemini_embedding_model": "gemini-embedding-001",
                "embedding_dimension": 128,
            }
        )
        with (
            patch("app.integrations.qdrant_integration.get_settings", return_value=settings),
            patch("qdrant_client.QdrantClient", return_value=fake_qdrant),
        ):
            qdrant_integration.connect()
            self.addCleanup(qdrant_integration.close)

        self.assertEqual(qdrant_integration.status(), "connected")
        self.assertEqual(qdrant_integration.collection_status(), "created")
        self.assertTrue(fake_qdrant.collection_exists("briefready_knowledge"))
        self.assertEqual(
            fake_qdrant.indexes["briefready_knowledge"],
            {"doc_id", "category", "source_type", "approval_status", "content_hash"},
        )

    def test_qdrant_connection_failure_is_recorded_without_raising(self) -> None:
        settings = get_settings().model_copy(
            update={
                "qdrant_url": "https://demo-cluster.us-east4-0.gcp.cloud.qdrant.io",
                "qdrant_api_key": SimpleNamespace(get_secret_value=lambda: "fake-qdrant-key"),
            }
        )
        with (
            patch("app.integrations.qdrant_integration.get_settings", return_value=settings),
            patch("qdrant_client.QdrantClient", side_effect=RuntimeError("offline")),
        ):
            qdrant_integration.connect()
        self.addCleanup(qdrant_integration.close)
        self.assertEqual(qdrant_integration.status(), "disconnected")
        self.assertEqual(qdrant_integration.collection_status(), "connection_failed")
        self.assertIsNone(qdrant_integration.get_client())


class TestIngestionAndRetrieval(unittest.TestCase):
    def setUp(self) -> None:
        self.qdrant = FakeQdrantClient(dim=128)
        self.qdrant.create_collection(
            "briefready_knowledge",
            SimpleNamespace(size=128),
        )
        self.settings = get_settings().model_copy(
            update={
                "qdrant_collection": "briefready_knowledge",
                "gemini_embedding_model": "gemini-embedding-001",
                "embedding_dimension": 128,
                "knowledge_retrieval_top_k": 4,
                "knowledge_similarity_threshold": 0.55,
            }
        )

    def test_seed_dataset_covers_six_required_domains(self) -> None:
        categories = {doc.category for doc in INITIAL_KNOWLEDGE_DOCUMENTS}
        self.assertEqual(
            categories,
            {
                "clinic_appointments",
                "ecommerce",
                "portfolio_business",
                "auth_authorization",
                "api_database",
                "deployment_hosting",
            },
        )
        self.assertTrue(all(doc.approval_status == "approved" for doc in INITIAL_KNOWLEDGE_DOCUMENTS))
        self.assertEqual(
            KnowledgeDocumentInput(
                doc_id="kb-default-draft",
                title="Unreviewed Reference",
                source="Internal submission",
                source_type="technical_reference",
                category="api_database",
                content="This content awaits an explicit review before retrieval.",
            ).approval_status,
            "draft",
        )

    def test_document_extraction_chunking_dedup_update_delete_and_privacy_guard(self) -> None:
        self.assertEqual(
            extract_document_text('{"title":"Auth","notes":"Use RBAC"}', file_type="json"),
            "Auth\nUse RBAC",
        )
        self.assertIn("Clinic Appointments", extract_document_text("# Clinic Appointments", file_type="markdown"))
        chunks = chunk_text("Para 1.\n\n" + ("word " * 220), max_chars=250, overlap_chars=40)
        self.assertGreater(len(chunks), 2)

        with self.assertRaisesRegex(ValueError, "Private client projects"):
            ingest_knowledge_document(
                {"session_id": "123", "original_request": "Secret client app"},
                client=self.qdrant,
                collection_name="briefready_knowledge",
            )

        doc = KnowledgeDocumentInput(
            doc_id="kb-clinic-test",
            title="Clinic Test Template",
            source="BriefReady Internal Template",
            source_type="internal_template",
            category="clinic_appointments",
            version=1,
            approval_status="approved",
            content="Clinic doctor directory and patient appointment booking schedule workflow.",
        )
        json_doc = KnowledgeDocumentInput(
            doc_id="kb-json-test",
            title="Clinic JSON Reference",
            source="BriefReady Internal Template",
            source_type="internal_template",
            category="clinic_appointments",
            content='{"workflow":{"booking":"Patients request appointments"}}',
            content_format="json",
        )
        self.assertIn(
            "Patients request appointments",
            extract_document_text(json_doc.content, file_type=json_doc.content_format),
        )

        with patch(
            "app.services.knowledge_ingestion_service.embed_texts",
            side_effect=lambda texts, **_k: [_keyword_vector(t) for t in texts],
        ) as embed_mock:
            first = ingest_knowledge_document(
                doc, client=self.qdrant, collection_name="briefready_knowledge"
            )
            duplicate = ingest_knowledge_document(
                doc, client=self.qdrant, collection_name="briefready_knowledge"
            )
            updated_doc = doc.model_copy(
                update={
                    "version": 2,
                    "content": "Updated clinic doctor directory, schedule, and email reminder workflow.",
                }
            )
            updated = ingest_knowledge_document(
                updated_doc, client=self.qdrant, collection_name="briefready_knowledge"
            )

        self.assertEqual(first.status, "ingested")
        self.assertEqual(duplicate.status, "skipped_duplicate")
        self.assertEqual(updated.status, "updated")
        # Duplicate did not call embed_texts again (only 1 for first, 1 for updated).
        self.assertEqual(embed_mock.call_count, 2)

        removed = remove_knowledge_document(
            "kb-clinic-test", client=self.qdrant, collection_name="briefready_knowledge"
        )
        self.assertGreaterEqual(removed, 1)
        self.assertEqual(len(self.qdrant.points["briefready_knowledge"]), 0)

    def test_failed_reingestion_keeps_previous_approved_points_searchable(self) -> None:
        doc = KnowledgeDocumentInput(
            doc_id="kb-atomic-update",
            title="Clinic Booking Workflow",
            source="BriefReady Internal Template",
            source_type="internal_template",
            category="clinic_appointments",
            version=1,
            approval_status="approved",
            content="Clinic patients can request an appointment with a doctor.",
        )
        with patch(
            "app.services.knowledge_ingestion_service.embed_texts",
            side_effect=lambda texts, **_k: [_keyword_vector(t) for t in texts],
        ):
            ingest_knowledge_document(doc, client=self.qdrant, collection_name="briefready_knowledge")
        original_points = deepcopy(self.qdrant.points["briefready_knowledge"])

        changed = doc.model_copy(
            update={
                "version": 2,
                "content": "Clinic patients can request and cancel appointments with a doctor.",
            }
        )
        with patch(
            "app.services.knowledge_ingestion_service.embed_texts",
            side_effect=EmbeddingGenerationError("simulated embedding outage"),
        ):
            with self.assertRaises(EmbeddingGenerationError):
                ingest_knowledge_document(changed, client=self.qdrant, collection_name="briefready_knowledge")
        self.assertEqual(self.qdrant.points["briefready_knowledge"], original_points)

        self.qdrant.fail_upsert = True
        with patch(
            "app.services.knowledge_ingestion_service.embed_texts",
            side_effect=lambda texts, **_k: [_keyword_vector(t) for t in texts],
        ):
            with self.assertRaisesRegex(RuntimeError, "upsert failure"):
                ingest_knowledge_document(changed, client=self.qdrant, collection_name="briefready_knowledge")
        self.assertEqual(self.qdrant.points["briefready_knowledge"], original_points)

        self.qdrant.fail_upsert = False
        self.qdrant.fail_delete = True
        with patch(
            "app.services.knowledge_ingestion_service.embed_texts",
            side_effect=lambda texts, **_k: [_keyword_vector(t) for t in texts],
        ):
            with self.assertRaisesRegex(RuntimeError, "delete failure"):
                ingest_knowledge_document(changed, client=self.qdrant, collection_name="briefready_knowledge")
        self.assertGreater(
            len(self.qdrant.points["briefready_knowledge"]), len(original_points)
        )

        self.qdrant.fail_delete = False
        with patch(
            "app.services.knowledge_ingestion_service.embed_texts",
            side_effect=lambda texts, **_k: [_keyword_vector(t) for t in texts],
        ):
            retried = ingest_knowledge_document(
                changed, client=self.qdrant, collection_name="briefready_knowledge"
            )
        self.assertEqual(retried.status, "updated")
        self.assertEqual(
            {entry["payload"]["content_hash"] for entry in self.qdrant.points["briefready_knowledge"].values()},
            {retried.content_hash},
        )

    def test_ingest_knowledge_file_extracts_supported_json_file(self) -> None:
        with TemporaryDirectory() as temp_dir:
            json_path = os.path.join(temp_dir, "clinic-workflow.json")
            with open(json_path, "w", encoding="utf-8") as source_file:
                source_file.write(
                    '{"workflow":{"booking":"Patients request appointments"}}'
                )
            metadata = {
                "doc_id": "kb-clinic-file",
                "title": "Clinic File Workflow",
                "source": "BriefReady Internal Template",
                "source_type": "internal_template",
                "category": "clinic_appointments",
                "approval_status": "approved",
            }
            with patch(
                "app.services.knowledge_ingestion_service.embed_texts",
                side_effect=lambda texts, **_k: [_keyword_vector(text) for text in texts],
            ):
                result = ingest_knowledge_file(
                    metadata,
                    json_path,
                    client=self.qdrant,
                    collection_name="briefready_knowledge",
                )
        self.assertEqual(result.status, "ingested")
        stored = list(self.qdrant.points["briefready_knowledge"].values())
        self.assertIn("Patients request appointments", stored[0]["payload"]["text"])

    def test_semantic_retrieval_filters_approval_and_metadata(self) -> None:
        docs = [
            INITIAL_KNOWLEDGE_DOCUMENTS[0],  # clinic_appointments, approved
            INITIAL_KNOWLEDGE_DOCUMENTS[1],  # ecommerce, approved
            KnowledgeDocumentInput(
                doc_id="kb-unapproved-draft",
                title="Draft Clinic Notes",
                source="Internal Draft",
                source_type="technical_reference",
                category="clinic_appointments",
                version=1,
                approval_status="draft",
                content="Unapproved draft clinic appointment rules that must stay hidden.",
            ),
        ]
        with (
            patch("app.services.knowledge_ingestion_service.get_settings", return_value=self.settings),
            patch(
                "app.services.knowledge_ingestion_service.embed_texts",
                side_effect=lambda texts, **_k: [_keyword_vector(t) for t in texts],
            ),
        ):
            for doc in docs:
                ingest_knowledge_document(
                    doc, client=self.qdrant, collection_name="briefready_knowledge"
                )

        with (
            patch("app.services.knowledge_retrieval_service.get_settings", return_value=self.settings),
            patch(
                "app.services.knowledge_retrieval_service.embed_text",
                side_effect=lambda q, **_k: _keyword_vector(q),
            ),
        ):
            clinic_res = retrieve_knowledge(
                "healthcare doctor schedule website",
                categories=["clinic_appointments"],
                client=self.qdrant,
                collection_name="briefready_knowledge",
            )
            empty_res = retrieve_knowledge(
                "deployment kubernetes dns",
                min_score=0.95,
                client=self.qdrant,
                collection_name="briefready_knowledge",
            )

        self.assertEqual(clinic_res.status, "ok")
        self.assertTrue(clinic_res.hits)
        self.assertTrue(all(h.category == "clinic_appointments" for h in clinic_res.hits))
        self.assertTrue(all(h.approval_status == "approved" for h in clinic_res.hits))
        self.assertFalse(any(h.doc_id == "kb-unapproved-draft" for h in clinic_res.hits))

        self.assertEqual(empty_res.status, "empty")
        self.assertEqual(empty_res.hits, [])

    def test_retrieval_handles_qdrant_failure_missing_collection_and_embedding_errors(self) -> None:
        settings = self.settings.model_copy(update={"knowledge_similarity_threshold": 0.55})
        with (
            patch("app.services.knowledge_retrieval_service.get_settings", return_value=settings),
            patch("app.services.knowledge_retrieval_service.get_client", return_value=None),
        ):
            res_disconnected = retrieve_knowledge("clinic website", client=None)
        self.assertEqual(res_disconnected.status, "unavailable")
        self.assertEqual(res_disconnected.hits, [])

        missing_client = FakeQdrantClient(dim=128)
        with patch(
            "app.services.knowledge_retrieval_service.get_settings",
            return_value=self.settings,
        ):
            res_missing_col = retrieve_knowledge(
                "clinic website", client=missing_client, collection_name="missing_collection"
            )
        self.assertEqual(res_missing_col.status, "unavailable")
        self.assertIn("does not exist", res_missing_col.message)

        mismatched_client = FakeQdrantClient(dim=7)
        mismatched_client.create_collection("briefready_knowledge", SimpleNamespace(size=7))
        with patch(
            "app.services.knowledge_retrieval_service.get_settings",
            return_value=self.settings,
        ), patch("app.services.knowledge_retrieval_service.embed_text") as embed_mock:
            res_dimension_mismatch = retrieve_knowledge(
                "clinic website",
                client=mismatched_client,
                collection_name="briefready_knowledge",
            )
        self.assertEqual(res_dimension_mismatch.status, "unavailable")
        embed_mock.assert_not_called()

        with (
            patch(
                "app.services.knowledge_retrieval_service.get_settings",
                return_value=self.settings,
            ),
            patch(
                "app.services.knowledge_retrieval_service.embed_text",
                side_effect=EmbeddingConfigurationError("missing"),
            ),
        ):
            res_unconfigured = retrieve_knowledge(
                "clinic website", client=self.qdrant, collection_name="briefready_knowledge"
            )
        self.assertEqual(res_unconfigured.status, "unconfigured")

        with (
            patch(
                "app.services.knowledge_retrieval_service.get_settings",
                return_value=self.settings,
            ),
            patch(
                "app.services.knowledge_retrieval_service.embed_text",
                side_effect=EmbeddingGenerationError("provider failure"),
            ),
        ):
            res_embedding_error = retrieve_knowledge(
                "clinic website", client=self.qdrant, collection_name="briefready_knowledge"
            )
        self.assertEqual(res_embedding_error.status, "error")
        self.assertEqual(res_embedding_error.hits, [])

        failing_qdrant = FakeQdrantClient(dim=128, fail_query=True)
        failing_qdrant.create_collection("briefready_knowledge", SimpleNamespace(size=128))
        settings = self.settings.model_copy(update={"knowledge_similarity_threshold": 0.55})
        with (
            patch("app.services.knowledge_retrieval_service.get_settings", return_value=settings),
            patch(
                "app.services.knowledge_retrieval_service.embed_text",
                return_value=_keyword_vector("clinic website"),
            ),
        ):
            res_err = retrieve_knowledge(
                "clinic website", client=failing_qdrant, collection_name="briefready_knowledge"
            )
        self.assertEqual(res_err.status, "error")
        self.assertEqual(res_err.hits, [])

    def test_retrieval_requires_a_calibrated_similarity_threshold(self) -> None:
        settings = self.settings.model_copy(update={"knowledge_similarity_threshold": None})
        with patch("app.services.knowledge_retrieval_service.get_settings", return_value=settings):
            result = retrieve_knowledge(
                "clinic appointment booking",
                client=self.qdrant,
                collection_name="briefready_knowledge",
            )
        self.assertEqual(result.status, "unconfigured")
        self.assertEqual(result.hits, [])
        self.assertIn("must be calibrated", result.message)


class TestWorkflowRetrievalIntegration(unittest.IsolatedAsyncioTestCase):
    async def test_clarification_session_uses_retrieved_context_and_degrades_safely(self) -> None:
        # 1. Prompt inspection on identify_unresolved_decisions when reference_knowledge is supplied
        decisions_result = ClarificationDecisionResult(
            decisions=[
                ClarificationDecisionDraft(
                    decision="Appointment confirmation mode",
                    reason="Real-time slot locking vs request affects complexity.",
                    question="Should patients get instant slot booking or manual staff confirmation?",
                    why_needed="Determines calendar synchronization scope.",
                    suggested_options=["Request form", "Real-time slots"],
                    required=True,
                    related_requirement_id="REQ-001",
                )
            ]
        )
        mock_model = SimpleNamespace(ainvoke=AsyncMock(return_value=decisions_result))
        state = {
            "project_description": "Build a clinic appointment website.",
            "requirements": [
                ClassifiedRequirement(
                    id="REQ-001",
                    requirement="Clinic appointment website",
                    status="confirmed",
                    reason="Explicitly stated.",
                    source_quote="clinic appointment website",
                    evidence_support="supports_entire_requirement",
                )
            ],
            "reference_knowledge": [
                {
                    "doc_id": "kb-clinic-appointments",
                    "title": "Clinic Appointment Booking Systems",
                    "source": "BriefReady Internal Template: Clinic Appointments v1",
                    "source_type": "internal_template",
                    "category": "clinic_appointments",
                    "score": 0.91,
                    "excerpt": "Confirm appointment request vs real-time slot locking.",
                }
            ],
        }
        with patch("ai_engine.app.nodes.analysis.structured_model", return_value=mock_model):
            await identify_unresolved_decisions(state)
        prompt_sent = mock_model.ainvoke.await_args.args[0]
        self.assertIn("kb-clinic-appointments", prompt_sent)
        self.assertIn("NOT client requirements", prompt_sent)

        # 2. Core clarification session creation still succeeds if Qdrant retrieval fails.
        sessions_col = FakeCollection()
        analysis_payload = {
            "project_description": "Build a clinic appointment website.",
            "extracted_requirements": [
                {"id": "REQ-001", "requirement": "Clinic appointment website", "source_quote": "clinic appointment website"}
            ],
            "requirements": [
                {
                    "id": "REQ-001",
                    "requirement": "Clinic appointment website",
                    "status": "confirmed",
                    "reason": "Explicitly stated.",
                    "source_quote": "clinic appointment website",
                    "evidence_support": "supports_entire_requirement",
                }
            ],
            "decisions": [decisions_result.decisions[0].model_dump()],
        }
        with (
            patch("app.services.clarification_session_service.clarification_sessions_collection", return_value=sessions_col),
            patch("app.services.clarification_session_service.retrieve_knowledge", side_effect=RuntimeError("Qdrant offline")),
            patch("app.services.clarification_session_service.analyze_clarification_session", new=AsyncMock(return_value=analysis_payload)),
            patch("app.services.clarification_session_service.validate_requirements", new=AsyncMock(side_effect=lambda _d, reqs: [{**r, "evidence": {"verified": True}} for r in reqs])),
        ):
            created = await create_clarification_session("Build a clinic appointment website.", TEST_CLIENT)

        self.assertEqual(created.requirements[0].status, "confirmed")
        self.assertEqual(created.requirements[0].source_quote, "clinic appointment website")

    async def test_feasibility_uses_verified_knowledge_refs_and_preserves_immutability(self) -> None:
        sessions_col = FakeCollection()
        reports_col = FakeCollection()
        briefs_col = FakeCollection()
        session_doc = make_session_document()
        original_requirements = deepcopy(session_doc["requirements"])
        sessions_col.insert_one(session_doc)

        raw = _sample_raw_report()
        raw["recommendations"][0]["source_references"] = [
            {
                "doc_id": "kb-clinic-appointments",
                "title": "Clinic Appointment Booking Systems",
                "source": "BriefReady Internal Template: Clinic Appointments v1",
                "source_type": "internal_template",
            },
            {
                "doc_id": "kb-fabricated-doc",
                "title": "Fake Source",
                "source": "Nowhere",
                "source_type": "technical_reference",
            },
        ]

        fake_retrieval = SimpleNamespace(
            status="ok",
            hits=[
                SimpleNamespace(
                    doc_id="kb-clinic-appointments",
                    title="Clinic Appointment Booking Systems",
                    source="BriefReady Internal Template: Clinic Appointments v1",
                    source_type="internal_template",
                    category="clinic_appointments",
                    score=0.88,
                    text="Start with appointment request submission before calendar sync.",
                )
            ],
        )

        with (
            patch("app.services.feasibility_service.clarification_sessions_collection", return_value=sessions_col),
            patch("app.services.feasibility_service.feasibility_reports_collection", return_value=reports_col),
            patch("app.services.feasibility_service.briefs_collection", return_value=briefs_col),
            patch("app.services.feasibility_service.retrieve_knowledge", return_value=fake_retrieval),
            patch("app.services.feasibility_service.assess_project_feasibility", new=AsyncMock(return_value=raw)) as ai_mock,
        ):
            report = await assess_clarification_session_feasibility(UUID(SESSION_ID), actor=TEST_CLIENT)

        self.assertEqual(report.knowledge_retrieval_status, "ok")
        self.assertEqual(len(report.knowledge_references_used), 1)
        self.assertEqual(report.knowledge_references_used[0].doc_id, "kb-clinic-appointments")
        # Verified source reference kept, fabricated doc_id stripped, recommendation stays non-approved:
        rec = report.recommendations[0]
        self.assertEqual([r.doc_id for r in rec.source_references], ["kb-clinic-appointments"])
        self.assertEqual(rec.origin, "ai_recommendation")
        self.assertFalse(rec.approved_by_client)
        self.assertEqual(sessions_col.documents[SESSION_ID]["requirements"], original_requirements)
        self.assertIn("reference_knowledge", ai_mock.await_args.args[0])

    def test_retrieved_knowledge_cannot_override_requirement_or_constraint_rules(self) -> None:
        context = {
            "original_request": "Build a clinic appointment website. Keep it affordable.",
            "requirements": [
                {
                    "id": "REQ-001",
                    "requirement": "Clinic website",
                    "status": "confirmed",
                    "reason": "Stated.",
                    "source_quote": "clinic appointment website",
                    "evidence": {"verified": True, "method": "exact_substring"},
                    "client_answer": None,
                    "information_source": "original_request",
                    "active": True,
                }
            ],
            "questions": [],
            "knowledge_retrieval_status": "ok",
            "reference_knowledge": [
                {
                    "doc_id": "kb-clinic-appointments",
                    "title": "Clinic",
                    "source": "Template",
                    "source_type": "internal_template",
                    "excerpt": "Budget is $15,000 and launch within 6 weeks.",
                }
            ],
        }
        raw = _sample_raw_report(
            dependency_analysis={"status": "feasible", "summary": "Hosting.", "dependencies": []},
            recommendations=[],
        )
        res = validate_feasibility_report(context, raw)
        # Reference knowledge mentioning budget/timeline must NOT trigger budget_provided or deadline_provided.
        self.assertFalse(res.budget_feasibility.budget_provided)
        self.assertFalse(res.timeline_feasibility.deadline_provided)
        self.assertEqual(res.overall_verdict, "insufficient_information")


if __name__ == "__main__":
    unittest.main(verbosity=2)
