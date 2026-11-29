"""SomaSchool Python API.

A FastAPI service over the school data the Next.js application owns. It is
deliberately read-only: summaries, the national calendar, UNEB grading rules and
a promotion preview. That keeps it safe to run beside the existing app while the
remaining write endpoints are migrated.
"""

from __future__ import annotations

import os
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

from . import uganda
from .store import load_store, school as load_school, schools as list_schools, store_path

app = FastAPI(
    title="SomaSchool API",
    version="0.1.0",
    description="Uganda school management: calendar, UNEB grading and read-only school insight.",
)

_origins = os.environ.get(
    "SOMASCHOOL_ALLOWED_ORIGINS",
    "http://localhost:3021,http://127.0.0.1:3021,http://localhost:3000,http://127.0.0.1:3000",
).split(",")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in _origins if origin.strip()],
    allow_methods=["GET", "OPTIONS"],
    allow_headers=["*"],
)


def _school_or_404(school_id: str) -> dict[str, Any]:
    state = load_school(school_id)
    if state is None:
        raise HTTPException(status_code=404, detail="School not found.")
    return state


def _active_year(state: dict[str, Any]) -> dict[str, Any] | None:
    years = state.get("academicYears") or []
    return next((year for year in years if year.get("isCurrent")), None)


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "ok": True,
        "service": "somaschool-api",
        "store": str(store_path()),
        "storeAvailable": load_store() is not None,
    }


@app.get("/api/py/uganda/calendar/{year}")
def calendar(year: int) -> dict[str, Any]:
    if not 1900 <= year <= 2200:
        raise HTTPException(status_code=400, detail="Year out of range.")
    return {"year": year, "terms": uganda.ministry_terms(year)}


@app.get("/api/py/uganda/grading")
def grading() -> dict[str, Any]:
    return {"presets": uganda.GRADING_PRESETS}


@app.get("/api/py/uganda/exams")
def exams() -> dict[str, Any]:
    return {"exams": uganda.NATIONAL_EXAMS}


@app.get("/api/py/uganda/ple/{aggregate}")
def ple(aggregate: float) -> dict[str, Any]:
    result = uganda.ple_division(aggregate)
    return {"aggregate": aggregate, **result}


@app.get("/api/py/schools")
def schools() -> dict[str, Any]:
    return {"schools": list_schools()}


@app.get("/api/py/schools/{school_id}/summary")
def summary(school_id: str) -> dict[str, Any]:
    state = _school_or_404(school_id)
    info = state.get("school") or {}
    year = _active_year(state)
    students = state.get("students") or []
    memberships = state.get("memberships") or []
    resources = state.get("libraryResources") or []
    published = [item for item in resources if item.get("status") == "published"]
    return {
        "school": {
            "id": info.get("id"),
            "name": info.get("name"),
            "shortName": info.get("shortName"),
            "currency": info.get("currency"),
            "timezone": info.get("timezone"),
        },
        "academicYear": {"name": year.get("name"), "startsOn": year.get("startsOn"), "endsOn": year.get("endsOn")}
        if year
        else None,
        "counts": {
            "students": len(students),
            "activeStudents": len([item for item in students if item.get("status") == "active"]),
            "staff": len(
                [item for item in memberships if item.get("role") != "student" and item.get("active", True) and not item.get("suspended")]
            ),
            "classes": len([item for item in (state.get("classes") or []) if item.get("active", True)]),
            "subjects": len([item for item in (state.get("subjects") or []) if item.get("active", True)]),
            "terms": len(state.get("terms") or []),
            "libraryPublished": len(published),
            "libraryPending": len([item for item in resources if item.get("status") in {"pending", "draft"}]),
        },
    }


@app.get("/api/py/schools/{school_id}/library")
def library(school_id: str, published_only: bool = Query(default=True)) -> dict[str, Any]:
    state = _school_or_404(school_id)
    classes = {item["id"]: item.get("name", "") for item in (state.get("classes") or [])}
    subjects = {item["id"]: item.get("name", "") for item in (state.get("subjects") or [])}
    items = []
    for resource in state.get("libraryResources") or []:
        if published_only and resource.get("status") != "published":
            continue
        items.append(
            {
                "id": resource.get("id"),
                "title": resource.get("title"),
                "category": resource.get("category"),
                "topic": resource.get("topic"),
                "subject": subjects.get(resource.get("subjectId", ""), None),
                "classes": [classes.get(class_id, class_id) for class_id in resource.get("classIds") or []],
                "fileName": resource.get("fileName"),
                "byteSize": resource.get("byteSize"),
                "status": resource.get("status"),
                "uploadedAt": resource.get("uploadedAt"),
                "downloadCount": resource.get("downloadCount", 0),
            }
        )
    return {"count": len(items), "resources": items}


@app.get("/api/py/schools/{school_id}/promotion/preview")
def promotion_preview(school_id: str, from_year: str | None = None) -> dict[str, Any]:
    """Suggested promote/repeat/complete decisions, without writing anything."""
    state = _school_or_404(school_id)
    year = _active_year(state)
    year_id = from_year or (year or {}).get("id")
    if not year_id:
        raise HTTPException(status_code=400, detail="No academic year to preview.")
    classes = sorted((state.get("classes") or []), key=lambda item: (item.get("level", 0), item.get("name", "")))
    levels = {item["id"]: item.get("level", 0) for item in (state.get("classes") or [])}
    by_id = {item["id"]: item for item in classes}
    enrolled = [
        item
        for item in (state.get("enrollments") or [])
        if item.get("academicYearId") == year_id and item.get("isCurrent")
    ]
    applied = {
        item.get("studentId")
        for item in (state.get("promotionDecisions") or [])
        if item.get("fromYearId") == year_id and item.get("status") == "applied"
    }
    students = {item["id"]: item for item in (state.get("students") or [])}
    rows = []
    for enrollment in enrolled:
        student = students.get(enrollment.get("studentId")) or {}
        current = by_id.get(enrollment.get("classId")) or {}
        next_class = next(
            (
                candidate
                for candidate in classes
                if levels.get(candidate["id"], 0) > levels.get(current.get("id"), 0)
            ),
            None,
        )
        exam = uganda.national_exam_for_class(current.get("name", ""))
        rows.append(
            {
                "studentId": student.get("id"),
                "admissionNumber": student.get("admissionNumber"),
                "name": f"{student.get('firstName', '')} {student.get('lastName', '')}".strip(),
                "class": current.get("name"),
                "suggested": "complete" if exam else ("promote" if next_class else "repeat"),
                "nextClass": None if exam or not next_class else next_class.get("name"),
                "nationalExam": exam["exam"] if exam else None,
                "alreadyApplied": student.get("id") in applied,
            }
        )
    return {"yearId": year_id, "students": len(rows), "rows": rows}
