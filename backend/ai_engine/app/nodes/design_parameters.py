"""Describe omitted visual choices as optional design-stage decisions, never as blockers."""

import re
from typing import Any

_WEB_OR_UI_PATTERN = re.compile(
    r"\b(web\s*site|website|web\s*app|webapp|portal|landing\s*page|storefront|e-?commerce|"
    r"portfolio|dashboard|frontend|front-end|ui|ux|studio|agency|saas|mobile\s*app|app|blog)\b",
    re.IGNORECASE,
)

_THEME_COLOR_PATTERN = re.compile(
    r"(#[0-9a-fA-F]{3,8}\b|"
    r"\b(colou?rs?|colou?r\s*palette|theme\s*colou?rs?|brand\s*colou?rs?|dark\s*mode|light\s*mode|"
    r"dark\s*theme|light\s*theme|monochrome|pastel|neon|emerald|navy|slate|blue|green|red|purple|"
    r"gold|black\s*and\s*white)\b)",
    re.IGNORECASE,
)

_FONT_STYLE_PATTERN = re.compile(
    r"\b(fonts?|typeface|typography|sans-?serif|serif|monospace|mono\s*font|inter|roboto|"
    r"poppins|montserrat|playfair|lato|open\s*sans|helvetica|geist|jetbrains|cursive|handwritten)\b",
    re.IGNORECASE,
)

_ANIMATION_3D_PATTERN = re.compile(
    r"\b(3d|3-d|three\.?js|webgl|spline|babylon|animations?|animated|motion|micro-?interactions?|"
    r"parallax|lottie|transitions?|static\s*(design|layout|site|website)|no\s*animations?)\b",
    re.IGNORECASE,
)


DESIGN_PARAMETER_SPECS: tuple[dict[str, Any], ...] = (
    {
        "key": "theme_colors",
        "label": "Website Theme & Color Palette",
        "pattern": _THEME_COLOR_PATTERN,
        "decision_match": re.compile(r"\b(colou?r|palette|theme)\b", re.IGNORECASE),
        "decision": "Website theme color palette",
        "reason": "The original request does not specify preferred theme or brand colors, so this must be chosen by the client.",
        "question": "Which website theme and color palette would you like to use?",
        "why_needed": "Establishes visual identity, contrast, and brand styling before design and frontend implementation begin.",
        "suggested_options": [
            "Clean light neutral (white & slate)",
            "Modern dark theme with accent highlights",
            "Warm brand accent palette (earthy / studio tones)",
            "Match existing brand / logo colors",
        ],
    },
    {
        "key": "font_style",
        "label": "Typography & Font Style",
        "pattern": _FONT_STYLE_PATTERN,
        "decision_match": re.compile(r"\b(font|typography|typeface)\b", re.IGNORECASE),
        "decision": "Website font and typography style",
        "reason": "The original request does not mention preferred fonts or typography, which must be confirmed by the client.",
        "question": "Which font and typography style fits your website best?",
        "why_needed": "Defines readability, personality, and visual tone across headings and body text.",
        "suggested_options": [
            "Clean modern sans-serif (Inter / Sans)",
            "Editorial serif headings + clean sans body",
            "Geometric tech style with subtle monospace accents",
            "Classic minimalist serif typography",
        ],
    },
    {
        "key": "animation_3d",
        "label": "3D Website & Animation Level",
        "pattern": _ANIMATION_3D_PATTERN,
        "decision_match": re.compile(r"\b(3d|3-d|animation|motion|static)\b", re.IGNORECASE),
        "decision": "3D website or animation preference",
        "reason": "The original request does not state whether a 3D website, subtle animations, or a static layout is needed.",
        "question": "Do you want an interactive 3D website, simple animations, or a static layout?",
        "why_needed": "3D scenes and heavy animations significantly impact frontend architecture, build effort, performance, and budget.",
        "suggested_options": [
            "Simple subtle transitions & hover effects (No 3D)",
            "Interactive 3D website visuals (WebGL / Three.js)",
            "Smooth 2D scroll & section reveal animations",
            "Clean static layout with zero animations",
        ],
    },
)


def is_web_or_ui_project(text: str) -> bool:
    return bool(_WEB_OR_UI_PATTERN.search(text or ""))


def append_missing_design_decisions(state: dict[str, Any]) -> dict[str, Any]:
    """Compatibility hook: omitted styling preferences must never create quiz questions."""
    return {}


def evaluate_design_parameters(
    original_request: str,
    questions: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Report explicit visual choices and label omitted ones as optional, not blockers."""
    if not is_web_or_ui_project(original_request):
        return []

    results: list[dict[str, Any]] = []
    for spec in DESIGN_PARAMETER_SPECS:
        explicit_match = spec["pattern"].search(original_request or "")
        matched_q = next(
            (
                q for q in questions
                if q.get("active", True)
                and (
                    spec["decision_match"].search(str(q.get("question") or ""))
                    or spec["decision_match"].search(str(q.get("why_needed") or ""))
                )
            ),
            None,
        )
        if matched_q and matched_q.get("answer") and not matched_q.get("skipped"):
            results.append(
                {
                    "key": spec["key"],
                    "label": spec["label"],
                    "status": "confirmed",
                    "selected_value": str(matched_q["answer"]),
                    "question_id": str(matched_q.get("id") or matched_q.get("related_requirement_id") or "") or None,
                    "note": "Confirmed by client selection in clarification quiz.",
                }
            )
        elif explicit_match:
            results.append(
                {
                    "key": spec["key"],
                    "label": spec["label"],
                    "status": "confirmed",
                    "selected_value": explicit_match.group(0),
                    "question_id": None,
                    "note": "Specified in original client request.",
                }
            )
        else:
            results.append(
                {
                    "key": spec["key"],
                    "label": spec["label"],
                    "status": "not_specified",
                    "selected_value": None,
                    "question_id": str(matched_q.get("id") or "") if matched_q else None,
                    "note": "Not specified. This is an optional design-stage choice and is not part of confirmed scope.",
                }
            )
    return results
