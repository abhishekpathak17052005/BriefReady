from dataclasses import dataclass
from copy import deepcopy
import importlib
import inspect
import re
from typing import Any

from pydantic import ValidationError

from app.core.config import get_settings
from app.schemas.brief_schema import Requirement

MIN_QUOTE_LENGTH = 5
MIN_QUOTE_ALNUM_CHARS = 4
_NEGATION_RE = re.compile(
    r"\b(?:not|never|no|cannot|can't|couldn't|shouldn't|mustn't|wouldn't|won't|"
    r"don't|doesn't|didn't|isn't|aren't|wasn't|weren't|hasn't|haven't|hadn't|"
    r"without|disallow(?:s|ed|ing)?|prohibit(?:s|ed|ing)?|forbid(?:s|den|ding)?|"
    r"prevent(?:s|ed|ing)?)\b",
    re.IGNORECASE,
)
_SEMANTIC_TOKEN_RE = re.compile(r"[a-z0-9]+(?:'[a-z]+)?", re.IGNORECASE)
_SEMANTIC_STOPWORDS = {
    "a", "an", "the", "i", "we", "you", "they", "he", "she", "it", "our", "their",
    "my", "your", "to", "of", "for", "with", "from", "into", "on", "at", "by", "as",
    "and", "or", "but", "be", "is", "are", "was", "were", "been", "being", "am",
    "has", "have", "had", "do", "does", "did", "can", "could", "should", "would", "will",
    "must", "may", "might", "shall", "ought", "able", "not", "never", "no", "without",
    "can't", "couldn't", "shouldn't", "mustn't", "wouldn't", "won't", "don't", "doesn't",
    "didn't", "isn't", "aren't", "wasn't", "weren't", "hasn't", "haven't", "hadn't",
}


@dataclass(frozen=True)
class _NormalizedText:
    text: str
    orig_starts: list[int]
    orig_ends: list[int]


def _normalize_with_spans(text: str) -> _NormalizedText:
    """Lowercase text and collapse whitespace runs while mapping indices back to the original string."""
    norm_chars: list[str] = []
    orig_starts: list[int] = []
    orig_ends: list[int] = []

    i = 0
    length = len(text)
    while i < length:
        ch = text[i]
        if ch.isspace():
            start = i
            while i < length and text[i].isspace():
                i += 1
            if norm_chars:
                norm_chars.append(" ")
                orig_starts.append(start)
                orig_ends.append(i)
        else:
            for lowered_ch in ch.lower():
                norm_chars.append(lowered_ch)
                orig_starts.append(i)
                orig_ends.append(i + 1)
            i += 1

    if norm_chars and norm_chars[-1] == " ":
        norm_chars.pop()
        orig_starts.pop()
        orig_ends.pop()

    return _NormalizedText("".join(norm_chars), orig_starts, orig_ends)


def _passes_word_boundaries(source: str, start: int, end: int) -> bool:
    if start >= end:
        return False
    if start > 0 and source[start - 1].isalnum() and source[start].isalnum():
        return False
    if end < len(source) and source[end - 1].isalnum() and source[end].isalnum():
        return False
    return True


def _is_meaningful_quote(quote: str) -> bool:
    collapsed = " ".join(quote.split())
    if len(collapsed) < MIN_QUOTE_LENGTH:
        return False
    return sum(1 for ch in collapsed if ch.isalnum()) >= MIN_QUOTE_ALNUM_CHARS


def _semantic_terms(text: str) -> set[str]:
    terms: set[str] = set()
    for match in _SEMANTIC_TOKEN_RE.finditer(text.casefold()):
        token = match.group(0)
        if token in _SEMANTIC_STOPWORDS:
            continue
        if token.endswith("ies") and len(token) > 4:
            token = token[:-3] + "y"
        elif token.endswith("ing") and len(token) > 5:
            token = token[:-3]
            if len(token) > 3 and token[-1] == token[-2]:
                token = token[:-1]
        elif token.endswith("ed") and len(token) > 4:
            token = token[:-2]
            if len(token) > 3 and token[-1] == token[-2]:
                token = token[:-1]
        elif token.endswith("es") and len(token) > 4:
            token = token[:-2]
        elif token.endswith("s") and len(token) > 3:
            token = token[:-1]
        if token.endswith("e") and len(token) > 4:
            token = token[:-1]
        if token and token not in _SEMANTIC_STOPWORDS:
            terms.add(token)
    return terms


def _has_negation_polarity_conflict(source_quote: str, requirement: str) -> bool:
    """Catch clear positive/negative reversals despite an exact source quote."""
    source_without_non_negation = re.sub(r"\bnot\s+only\b", "", source_quote, flags=re.IGNORECASE)
    requirement_without_non_negation = re.sub(r"\bnot\s+only\b", "", requirement, flags=re.IGNORECASE)
    source_is_negative = bool(_NEGATION_RE.search(source_without_non_negation))
    requirement_is_negative = bool(_NEGATION_RE.search(requirement_without_non_negation))
    if source_is_negative == requirement_is_negative:
        return False

    source_terms = _semantic_terms(source_quote)
    requirement_terms = _semantic_terms(requirement)
    if not source_terms or not requirement_terms:
        return False

    shared_terms = source_terms & requirement_terms
    overlap = len(shared_terms) / max(len(source_terms), len(requirement_terms))
    return overlap >= 0.75


def _find_source_quote(
    project_description: str,
    quote: Any,
    normalized_source: _NormalizedText | None = None,
    used_spans: set[tuple[int, int]] | None = None,
) -> tuple[str | None, str | None, tuple[int, int] | None]:
    """Return the original quote, method, and exact source offsets when matched."""
    if not isinstance(project_description, str) or not project_description:
        return None, None, None
    if not isinstance(quote, str):
        return None, None, None

    candidate = quote.strip()
    if not _is_meaningful_quote(candidate):
        return None, None, None

    matches: list[tuple[int, int, str]] = []
    search_from = 0
    while True:
        exact_start = project_description.find(candidate, search_from)
        if exact_start < 0:
            break
        exact_end = exact_start + len(candidate)
        if _passes_word_boundaries(project_description, exact_start, exact_end):
            matches.append((exact_start, exact_end, "exact_substring"))
        search_from = exact_start + 1

    norm_quote = _normalize_with_spans(candidate).text
    if not _is_meaningful_quote(norm_quote):
        return None, None, None

    norm_source = normalized_source if normalized_source is not None else _normalize_with_spans(project_description)
    search_from = 0
    norm_len = len(norm_quote)
    while True:
        idx = norm_source.text.find(norm_quote, search_from)
        if idx < 0:
            break
        end_idx = idx + norm_len
        aligned_start = idx == 0 or norm_source.orig_starts[idx] != norm_source.orig_starts[idx - 1]
        aligned_end = (
            end_idx == len(norm_source.text)
            or norm_source.orig_ends[end_idx - 1] != norm_source.orig_ends[end_idx]
        )
        if aligned_start and aligned_end:
            orig_start = norm_source.orig_starts[idx]
            orig_end = norm_source.orig_ends[end_idx - 1]
            if _passes_word_boundaries(project_description, orig_start, orig_end):
                if not any(start == orig_start and end == orig_end for start, end, _ in matches):
                    matches.append((orig_start, orig_end, "normalized_substring"))
        search_from = idx + 1

    if not matches:
        return None, None, None

    selected = next(
        (match for match in matches if used_spans is None or (match[0], match[1]) not in used_spans),
        matches[0],
    )
    start, end, method = selected
    return project_description[start:end], method, (start, end)


async def validate_requirements(project_description: str, requirements: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Use Aditya's validator when configured, then enforce deterministic quote verification.

    The partner validator accepts (source_text, requirements) and returns the
    requirement list with its evidence fields. Confirmed requirements with
    unverified quotes are downgraded to unclear, and missing requirements always
    have null source_quote and null evidence.
    """
    valid_statuses = {"confirmed", "unclear", "missing"}
    if not isinstance(requirements, list):
        raise ValueError("Requirements must be a list")
    for index, item in enumerate(requirements):
        if not isinstance(item, dict):
            raise ValueError(f"Requirement at index {index} must be a dictionary")
        status = item.get("status")
        if not isinstance(status, str) or status not in valid_statuses:
            raise ValueError(f"Requirement at index {index} must have a valid status")

    # Snapshot trusted model output before handing any data to partner code.
    original_state = [
        (
            "id" in item,
            deepcopy(item.get("id")),
            deepcopy(item.get("requirement")),
            item["status"],
            deepcopy(item.get("source_quote")),
            item.get("evidence_support"),
        )
        for item in requirements
    ]

    valid_support_assessments = {
        "supports_entire_requirement",
        "unrelated",
        "unsupported_addition",
        "meaning_changed",
        "partial_support",
        "too_vague",
    }
    for index, (_, _, _, status, source_quote, evidence_support) in enumerate(original_state):
        support_is_valid = isinstance(evidence_support, str) and evidence_support in valid_support_assessments
        if status == "missing" and evidence_support is not None:
            raise ValueError(f"Missing requirement at index {index} must have null evidence_support")
        if status == "confirmed" and not support_is_valid:
            # Missing or invalid semantic assessments fail closed at the final gate.
            continue
        if status == "unclear" and source_quote is not None and not support_is_valid:
            raise ValueError(f"Unclear requirement at index {index} with a source quote needs a valid evidence_support")

    settings = get_settings()
    try:
        module = importlib.import_module(settings.evidence_module)
        function = getattr(module, settings.evidence_function)
    except (ImportError, AttributeError):
        validated = deepcopy(requirements)
    else:
        partner_requirements = deepcopy(requirements)
        for item in partner_requirements:
            item.pop("evidence_support", None)
        validated = function(project_description, partner_requirements)
        if inspect.isawaitable(validated):
            validated = await validated
    if not isinstance(validated, list):
        raise ValueError("Evidence validator must return a list")
    if len(validated) != len(requirements):
        raise ValueError("Evidence validator must return one requirement per input requirement")
    for index, item in enumerate(validated):
        if not isinstance(item, dict):
            raise ValueError(f"Evidence validator item at index {index} must be a dictionary")
        status = item.get("status")
        if not isinstance(status, str) or status not in valid_statuses:
            raise ValueError(f"Evidence validator item at index {index} must have a valid status")
        had_id, original_id, original_requirement, original_status, original_quote, original_support = original_state[index]
        if had_id and item.get("id") != original_id:
            raise ValueError(f"Evidence validator changed or reordered requirement ID at index {index}")

        try:
            Requirement.model_validate(item)
        except ValidationError as exc:
            raise ValueError(
                f"Evidence validator item at index {index} is missing or has invalid required fields"
            ) from exc

        if item["requirement"] != original_requirement:
            raise ValueError(f"Evidence validator changed requirement text at index {index}")
        if item.get("source_quote") != original_quote:
            raise ValueError(f"Evidence validator changed source quote at index {index}")
        if "evidence_support" in item and item["evidence_support"] != original_support:
            raise ValueError(f"Evidence validator changed evidence_support at index {index}")

        # Partner output cannot add or alter the semantic assessment. Restore the
        # original internal value after validation, then remove it before returning.
        item["evidence_support"] = original_support

        if original_status == "confirmed" and item["status"] == "missing":
            raise ValueError(f"Evidence validator cannot change confirmed requirement to missing at index {index}")

        # Preserve unclear and missing statuses even if a partner tries to
        # promote them. Confirmed requirements may only remain confirmed or
        # become unclear; confirmed-to-missing is rejected above.
        if original_status in {"unclear", "missing"}:
            item["status"] = original_status

    source_text = project_description if isinstance(project_description, str) else ""
    normalized_source = _normalize_with_spans(source_text)
    used_spans: set[tuple[int, int]] = set()
    matched_spans: list[tuple[int, int] | None] = []

    for item in validated:
        if item.get("status") == "missing":
            item["source_quote"] = None
            item["evidence"] = None
            matched_spans.append(None)
            item.pop("evidence_support", None)
            continue

        source_span, method, source_offsets = _find_source_quote(
            source_text,
            item.get("source_quote"),
            normalized_source,
            used_spans,
        )
        valid = source_span is not None
        polarity_conflict = bool(
            valid
            and _has_negation_polarity_conflict(
                source_span,
                str(item.get("requirement") or ""),
            )
        )
        item["source_quote"] = source_span
        matched_spans.append(source_offsets)
        if source_offsets is not None:
            used_spans.add(source_offsets)
        evidence = item.get("evidence")
        evidence = dict(evidence) if isinstance(evidence, dict) else {}
        evidence.update({"verified": valid, "method": method or "unverified"})
        item["evidence"] = evidence
        if item.get("status") == "confirmed" and (
            not valid
            or item.get("evidence_support") != "supports_entire_requirement"
            or polarity_conflict
        ):
            item["status"] = "unclear"
        if polarity_conflict:
            evidence["review_required"] = True
            evidence["review_reason"] = "possible_negation_conflict"
            item["evidence"] = evidence
        item.pop("evidence_support", None)

    span_counts: dict[tuple[int, int], int] = {}
    for source_offsets in matched_spans:
        if source_offsets is not None:
            span_counts[source_offsets] = span_counts.get(source_offsets, 0) + 1
    for item, source_offsets in zip(validated, matched_spans):
        if source_offsets is not None and span_counts[source_offsets] > 1:
            evidence = dict(item.get("evidence") or {})
            evidence["review_required"] = True
            evidence["review_reason"] = "source_span_reused"
            item["evidence"] = evidence
    return validated
