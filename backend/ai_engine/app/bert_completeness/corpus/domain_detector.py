"""Lightweight domain detection from project description text.

Uses keyword matching to identify a broad project domain so the corpus
provider can load a relevant corpus.  This is a heuristic — the caller can
always pass an explicit domain string to bypass detection.

Supported domains map to corpus identifiers used by corpus_provider.py.
"""

from __future__ import annotations

import re

_DOMAIN_KEYWORDS: dict[str, list[str]] = {
    "ecommerce": [
        "shop", "store", "product", "cart", "checkout", "inventory", "order",
        "payment", "shipping", "catalogue", "catalog", "purchase", "retail",
        "marketplace", "vendor", "customer",
    ],
    "saas": [
        "subscription", "tenant", "billing", "dashboard", "analytics", "saas",
        "cloud service", "pricing plan", "trial", "enterprise", "workspace",
        "multi-tenant",
    ],
    "mobile": [
        "mobile app", "ios", "android", "smartphone", "push notification",
        "offline", "native app", "flutter", "react native",
    ],
    "ai_ml": [
        "machine learning", "model", "training", "inference", "neural",
        "prediction", "classification", "nlp", "computer vision", "ai",
        "dataset", "recommendation",
    ],
    "cybersecurity": [
        "authentication", "authorisation", "authorization", "encryption",
        "vulnerability", "threat", "firewall", "audit log", "penetration",
        "security", "access control", "identity",
    ],
    "data_analytics": [
        "reporting", "dashboard", "data warehouse", "etl", "pipeline",
        "visualisation", "visualization", "bi", "sql", "query", "metrics",
        "kpi",
    ],
    "enterprise": [
        "erp", "crm", "workflow", "approval", "role", "permission", "ldap",
        "sso", "enterprise", "hr", "procurement", "compliance",
    ],
    "web_application": [
        "website", "web app", "web application", "frontend", "backend",
        "api", "rest", "graphql", "browser", "responsive",
    ],
}

_DEFAULT_DOMAIN = "general_software"


def detect_domain(project_description: str) -> str:
    """Return the most likely domain keyword for the given project description.

    Returns the domain with the highest keyword hit count, or 'general_software'
    when no domain scores above zero.
    """
    text = project_description.lower()
    scores: dict[str, int] = {}

    for domain, keywords in _DOMAIN_KEYWORDS.items():
        score = sum(1 for kw in keywords if re.search(r"\b" + re.escape(kw) + r"\b", text))
        if score > 0:
            scores[domain] = score

    if not scores:
        return _DEFAULT_DOMAIN

    return max(scores, key=lambda d: scores[d])
