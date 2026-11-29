import { describe, expect, it } from "vitest";
import { trackConflict } from "@/lib/server/sync-conflicts";
import { applyMutation } from "./engine";
import { nowIso } from "./ids";
import { apply, applyDenied, fixture } from "./test-support";
import type { ConflictItem, SchoolState } from "./types";

describe("attendance conflicts", () => {
  it("rejects stale-version writes, returns a conflict record and keeps the original", () => {
    const { state, actor, record } = fixture();
    const teacher = actor("teacher");
    const p7 = state.classes.find((item) => item.name === "P.7")!;
    const [first, second] = state.enrollments.filter((item) => item.classId === p7.id).map((item) => item.studentId);

    const saved = apply(
      state,
      teacher,
      record(teacher, "attendance.save", {
        classId: p7.id,
        date: "2026-06-01",
        records: [
          { studentId: first, status: "present" },
          { studentId: second, status: "absent" },
        ],
      }),
    );
    expect(saved.attendanceRecords.map((item) => item.version)).toEqual([1, 1]);

    const stale = record(teacher, "attendance.save", {
      classId: p7.id,
      date: "2026-06-01",
      records: [{ studentId: first, status: "late" }],
      expectedVersions: { [first]: 999 },
    });
    const conflicted = applyMutation(saved, teacher, stale);
    if (conflicted.ok) throw new Error("expected a conflict");
    expect(conflicted.code).toBe("conflict");
    expect(conflicted.conflict).toBe(true);
    expect(conflicted.conflictItem).toMatchObject({
      entityType: "attendance",
      mutationId: stale.id,
      resolved: false,
    });
    // The rejected write left the authoritative record untouched.
    expect(saved.attendanceRecords.find((item) => item.studentId === first)?.status).toBe("present");

    // Retrying without the version check (the UI's "keep my change") applies.
    const retried = apply(
      saved,
      teacher,
      record(teacher, "attendance.save", {
        classId: p7.id,
        date: "2026-06-01",
        records: [{ studentId: first, status: "late" }],
      }),
    );
    expect(retried.attendanceRecords.find((item) => item.studentId === first)).toMatchObject({
      status: "late",
      version: 2,
    });
  });
});

describe("mark conflicts", () => {
  it("protects marks edited elsewhere until reviewed or retried", () => {
    const { state, actor, record } = fixture();
    const owner = actor("owner");
    const p7 = state.classes.find((item) => item.name === "P.7")!;
    const math = state.subjects.find((item) => item.code === "MATH")!;
    const studentA = state.enrollments.find((item) => item.classId === p7.id)!.studentId;

    let next = apply(
      state,
      owner,
      record(owner, "assessment.create", { name: "Draft exam", classId: p7.id, subjectId: math.id }),
    );
    const assessmentId = next.assessments[0].id;

    // A fresh expected version saves cleanly and bumps the mark version.
    next = apply(
      next,
      owner,
      record(owner, "marks.saveDraft", {
        assessmentId,
        scores: [{ studentId: studentA, score: 70 }],
        expectedVersions: { [studentA]: 1 },
      }),
    );
    expect(next.marks[0].version).toBe(2);
    expect(next.marks[0].score).toBe(70);

    // A stale expected version raises a conflict instead of overwriting.
    const stale = record(owner, "marks.saveDraft", {
      assessmentId,
      scores: [{ studentId: studentA, score: 99 }],
      expectedVersions: { [studentA]: 1 },
    });
    const conflicted = applyMutation(next, owner, stale);
    if (conflicted.ok) throw new Error("expected a conflict");
    expect(conflicted.conflictItem).toMatchObject({ entityType: "mark", mutationId: stale.id });
    expect(next.marks[0].score).toBe(70);
  });
});

describe("conflict persistence and resolution", () => {
  it("trackConflict appends once per raising mutation", () => {
    const raised: ConflictItem = {
      id: "cnf_1",
      schoolId: "sch_1",
      entityType: "mark",
      entityId: "mrk_1",
      mutationId: "mut_1",
      message: "Edited on another device",
      resolved: false,
      createdAt: nowIso(),
    };
    const first = trackConflict([], raised);
    expect(first).toHaveLength(1);
    // A replay of the same mutation does not duplicate the review item.
    expect(trackConflict(first, { ...raised, id: "cnf_2" })).toHaveLength(1);
    expect(trackConflict(first, { ...raised, id: "cnf_3", mutationId: "mut_2" })).toHaveLength(2);
  });

  it("responsible roles resolve conflicts; others are denied", () => {
    const { state, actor, record } = fixture();
    const raised: ConflictItem = {
      id: "cnf_seed",
      schoolId: state.school.id,
      entityType: "mark",
      entityId: "mrk_seed",
      mutationId: "mut_seed",
      message: "Marks were edited on another device.",
      resolved: false,
      createdAt: nowIso(),
    };
    const seeded: SchoolState = { ...state, conflicts: [raised] };

    const cashier = actor("cashier");
    applyDenied(seeded, cashier, record(cashier, "conflict.resolve", { conflictId: raised.id, note: "looks fine" }));

    const bursar = actor("bursar");
    const resolved = apply(
      seeded,
      bursar,
      record(bursar, "conflict.resolve", { conflictId: raised.id, note: "Kept the newer entry" }),
    );
    expect(resolved.conflicts[0].resolved).toBe(true);
    expect(resolved.auditLogs.at(-1)).toMatchObject({
      action: "conflict.resolve",
      reason: "Kept the newer entry",
    });

    expect(applyMutation(resolved, bursar, record(bursar, "conflict.resolve", { conflictId: raised.id }))).toMatchObject(
      { ok: true, warning: "Already resolved" },
    );
    applyDenied(seeded, bursar, record(bursar, "conflict.resolve", { conflictId: "cnf_missing" }));
  });
});
