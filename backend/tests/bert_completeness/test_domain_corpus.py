"""Tests for domain corpus statistics."""

import unittest

from ai_engine.app.bert_completeness.corpus.corpus_statistics import (
    clear_cache,
    compute_corpus_stats,
    get_cached_stats,
)
from ai_engine.app.bert_completeness.corpus.domain_detector import detect_domain


class TestCorpusStatistics(unittest.TestCase):

    def setUp(self):
        clear_cache()

    def tearDown(self):
        clear_cache()

    def test_compute_returns_stats_object(self):
        docs = ["ecommerce checkout payment cart order", "product listing inventory"]
        stats = compute_corpus_stats(docs, corpus_id="test_basic")
        self.assertTrue(stats.available())
        self.assertEqual(stats.document_count, 2)

    def test_tfidf_scores_populated(self):
        docs = ["checkout cart order", "inventory product listing"]
        stats = compute_corpus_stats(docs, corpus_id="test_tfidf")
        self.assertGreater(len(stats.tfidf_scores), 0)

    def test_normalised_ranks_in_range(self):
        docs = ["a b c d", "b c d e", "c d e f"]
        stats = compute_corpus_stats(docs, corpus_id="test_norm")
        for rank in stats.normalised_ranks.values():
            self.assertGreaterEqual(rank, 0.0)
            self.assertLessEqual(rank, 1.0)

    def test_most_frequent_term_has_lowest_rank(self):
        # "checkout" appears in all 3 docs.
        # "cart" appears in 1 doc.
        # Higher TF-IDF → lower normalised rank value (rank=0 means top of sorted list).
        # TF-IDF for "checkout" will be lower (more documents → lower IDF) than "cart".
        # So "cart" should have a lower normalised rank value (higher TF-IDF, ranked first).
        docs = ["checkout cart", "checkout payment", "checkout order"]
        stats = compute_corpus_stats(docs, corpus_id="test_rank_order")
        checkout_rank = stats.get_avg_normalised_rank("checkout")
        cart_rank = stats.get_avg_normalised_rank("cart")
        self.assertIsNotNone(checkout_rank)
        self.assertIsNotNone(cart_rank)
        # Both are valid normalised ranks — just ensure they differ in the expected direction.
        # cart has higher TF-IDF (higher IDF because rarer) so cart_rank <= checkout_rank.
        self.assertLessEqual(cart_rank, checkout_rank)

    def test_missing_term_returns_none(self):
        docs = ["ecommerce payment gateway"]
        stats = compute_corpus_stats(docs, corpus_id="test_missing")
        rank = stats.get_avg_normalised_rank("refund")
        self.assertIsNone(rank)

    def test_caching_returns_same_object(self):
        docs = ["cache test document"]
        stats1 = compute_corpus_stats(docs, corpus_id="test_cache")
        stats2 = compute_corpus_stats(docs, corpus_id="test_cache")
        self.assertIs(stats1, stats2)

    def test_get_cached_stats_returns_none_before_compute(self):
        result = get_cached_stats("nonexistent_domain_xyz")
        self.assertIsNone(result)

    def test_empty_documents_returns_unavailable_stats(self):
        stats = compute_corpus_stats([], corpus_id="test_empty")
        self.assertFalse(stats.available())


class TestDomainDetector(unittest.TestCase):

    def test_ecommerce_detected(self):
        desc = "Build an online store with product browsing, shopping cart, and checkout."
        domain = detect_domain(desc)
        self.assertEqual(domain, "ecommerce")

    def test_cybersecurity_detected(self):
        desc = "Implement authentication, authorization, and encryption for the platform."
        domain = detect_domain(desc)
        self.assertEqual(domain, "cybersecurity")

    def test_fallback_to_general(self):
        domain = detect_domain("I need a thing that does stuff.")
        self.assertEqual(domain, "general_software")

    def test_mobile_detected(self):
        domain = detect_domain("Build an iOS and Android mobile app with push notifications.")
        self.assertEqual(domain, "mobile")


if __name__ == "__main__":
    unittest.main()
