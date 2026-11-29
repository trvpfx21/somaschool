"""Uganda academic reference data for the Python backend.

Every value — the three-term calendar, the national exam cycles, the UNEB
grading presets, the default school scale and the PLE division cut-offs — is
loaded from ``shared/uganda-reference.json``. That file is the single source of
truth; the Next.js domain layer reads the same file, so the two services cannot
drift apart.
"""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path
from typing import Any

REFERENCE_PATH = Path(__file__).resolve().parents[2] / "shared" / "uganda-reference.json"

with REFERENCE_PATH.open(encoding="utf-8") as handle:
    REFERENCE: dict[str, Any] = json.load(handle)

TERM_TEMPLATES: list[dict[str, Any]] = REFERENCE["terms"]
NATIONAL_EXAMS: list[dict[str, str]] = REFERENCE["nationalExams"]
GRADING_PRESETS: list[dict[str, Any]] = [
    {"id": preset["id"], "label": preset["label"], "bands": preset["bands"]}
    for preset in REFERENCE["gradingPresets"]
]

_PLE = REFERENCE["ple"]
_PLE_DIVISIONS: list[dict[str, Any]] = _PLE["divisions"]
_UNGRADED = next((item for item in _PLE_DIVISIONS if item["division"] == "U"), {"division": "U", "label": "Ungraded"})

# Highest band first, so a percentage maps to one grade.
_DEFAULT_BANDS: list[dict[str, Any]] = sorted(
    REFERENCE["defaultScale"]["bands"], key=lambda band: band["min"], reverse=True
)


def ministry_terms(year: int) -> list[dict[str, str]]:
    """The three Ministry of Education terms for a calendar year."""
    return [
        {
            "name": term["name"],
            "startsOn": date(year, term["startMonth"], term["startDay"]).isoformat(),
            "endsOn": date(year, term["endMonth"], term["endDay"]).isoformat(),
        }
        for term in TERM_TEMPLATES
    ]


def ple_division(aggregate: float) -> dict[str, str]:
    """Four PLE subjects graded 1-9 give an aggregate of 4-36."""
    if aggregate != aggregate or aggregate < _PLE["minAggregate"] or aggregate > _PLE["maxAggregate"]:
        return {"division": _UNGRADED["division"], "label": _UNGRADED["label"]}
    band = next(
        (
            item
            for item in _PLE_DIVISIONS
            if item["maxAggregate"] is not None and aggregate <= item["maxAggregate"]
        ),
        _UNGRADED,
    )
    return {"division": band["division"], "label": band["label"]}


def grade_for_percent(percent: float) -> str | None:
    """Grade label from the school-default (UNEB style) bands."""
    for band in _DEFAULT_BANDS:
        if percent >= band["min"]:
            return band["label"]
    return None


def _normalized(name: str) -> str:
    return name.replace(" ", "").replace(".", "").upper()


def national_exam_for_class(class_name: str) -> dict[str, str] | None:
    key = _normalized(class_name)
    for exam in NATIONAL_EXAMS:
        if _normalized(exam["className"]) == key:
            return exam
    return None
