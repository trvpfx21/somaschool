import { describe, expect, it } from "vitest";
import { classLevelLabel, educationLevelFor, nextLevelWithin, sortedClasses } from "@/lib/domain/classes";
import { UGANDAN_CLASS_SETS, classSeedsForSet, educationLevelForSet, missingClassesForSet } from "@/lib/domain/uganda";
import type { EducationLevel, SchoolClass } from "@/lib/domain/types";

const schoolId = "sch_1";

const levels: EducationLevel[] = [
  { id: "lvl_pp", schoolId, name: "Pre-primary", code: "PP", order: 0, active: true },
  { id: "lvl_p", schoolId, name: "Primary", code: "P", order: 1, active: true },
  { id: "lvl_o", schoolId, name: "Ordinary Level", code: "O", order: 2, active: true },
  { id: "lvl_a", schoolId, name: "Advanced Level", code: "A", order: 3, active: true },
];

function cls(id: string, name: string, level: number, levelId?: string): SchoolClass {
  return { id, schoolId, name, level, levelId, active: true };
}

describe("educationLevelFor", () => {
  it("prefers the explicit level link", () => {
    const linked = cls("cls_1", "Anything", 1, "lvl_o");
    expect(educationLevelFor(linked, levels)?.id).toBe("lvl_o");
  });

  it("matches the configured code, longest first", () => {
    expect(educationLevelFor(cls("c1", "P.1", 1), levels)?.id).toBe("lvl_p");
    expect(educationLevelFor(cls("c2", "PP1", 1), levels)?.id).toBe("lvl_pp");
    expect(educationLevelFor(cls("c3", "p.7", 7), levels)?.id).toBe("lvl_p");
  });

  it("matches the configured level name", () => {
    expect(educationLevelFor(cls("c4", "Pre-Primary", 1), levels)?.id).toBe("lvl_pp");
    expect(educationLevelFor(cls("c5", "Advanced Level", 1), levels)?.id).toBe("lvl_a");
  });

  it("stays undefined for an unrecognised name", () => {
    expect(educationLevelFor(cls("c6", "Nursery Blue", 1), levels)).toBeUndefined();
  });
});

describe("classLevelLabel", () => {
  it("never returns the raw numeric level", () => {
    expect(classLevelLabel(cls("c1", "P.1", 1), levels)).toBe("Primary");
    expect(classLevelLabel(cls("c2", "PP1", 0), levels)).toBe("Pre-primary");
    expect(classLevelLabel(cls("c3", "S.5", 1, "lvl_a"), levels)).toBe("Advanced Level");
    expect(classLevelLabel(cls("c4", "Nursery Blue", 1), levels)).toBe("Other");
    expect(classLevelLabel(cls("c5", "P.1", 42), levels)).not.toBe("42");
  });
});

describe("sortedClasses", () => {
  it("orders by education level, stage, then natural name", () => {
    const input = [
      cls("a", "P.10", 10, "lvl_p"),
      cls("b", "S.6", 6, "lvl_a"),
      cls("c", "P.2", 2, "lvl_p"),
      cls("d", "Baby Class", 1, "lvl_pp"),
      cls("e", "S.1", 1, "lvl_o"),
      cls("f", "P.1", 1, "lvl_p"),
    ];
    expect(sortedClasses(input, levels).map((item) => item.name)).toEqual([
      "Baby Class",
      "P.1",
      "P.2",
      "P.10",
      "S.1",
      "S.6",
    ]);
  });

  it("is deterministic regardless of insertion order", () => {
    const classes = [
      cls("1", "S.3", 3, "lvl_o"),
      cls("2", "P.1", 1, "lvl_p"),
      cls("3", "PP1", 1, "lvl_pp"),
      cls("4", "S.1", 1, "lvl_o"),
    ];
    const forwards = sortedClasses(classes, levels).map((item) => item.id);
    const backwards = sortedClasses([...classes].reverse(), levels).map((item) => item.id);
    expect(forwards).toEqual(backwards);
    expect(forwards).toEqual(["3", "2", "4", "1"]);
  });

  it("does not mutate the input array", () => {
    const classes = [cls("1", "P.2", 2), cls("2", "P.1", 1)];
    const before = classes.map((item) => item.id);
    sortedClasses(classes, levels);
    expect(classes.map((item) => item.id)).toEqual(before);
  });
});

describe("nextLevelWithin", () => {
  it("returns the next free stage inside the education level", () => {
    const classes = [cls("1", "P.1", 1, "lvl_p"), cls("2", "P.2", 2, "lvl_p"), cls("3", "S.1", 1, "lvl_o")];
    expect(nextLevelWithin(classes, levels, "lvl_p")).toBe(3);
    expect(nextLevelWithin(classes, levels, "lvl_o")).toBe(2);
    expect(nextLevelWithin(classes, levels, "lvl_a")).toBe(1);
  });

  it("never lets a new class collide with an existing default", () => {
    const classes = [cls("1", "Baby Class", 1, "lvl_pp"), cls("2", "P.1", 1, "lvl_p")];
    expect(nextLevelWithin(classes, levels, "lvl_pp")).not.toBe(1);
    expect(nextLevelWithin(classes, levels, "lvl_p")).not.toBe(1);
  });
});

describe("Ugandan class sets", () => {
  it("matches sets to the school's own education levels", () => {
    for (const set of UGANDAN_CLASS_SETS) {
      expect(educationLevelForSet(levels, set)).toBeDefined();
    }
    expect(educationLevelForSet(levels, UGANDAN_CLASS_SETS[0])?.id).toBe("lvl_pp");
    expect(educationLevelForSet(levels, UGANDAN_CLASS_SETS[1])?.id).toBe("lvl_p");
    expect(educationLevelForSet(levels, UGANDAN_CLASS_SETS[2])?.id).toBe("lvl_o");
    expect(educationLevelForSet(levels, UGANDAN_CLASS_SETS[3])?.id).toBe("lvl_a");
  });

  it("skips class names the school already has, case-insensitively", () => {
    const set = UGANDAN_CLASS_SETS.find((item) => item.id === "primary")!;
    const existing = [cls("1", "p.1", 1), cls("2", "P.3", 3)];
    const missing = missingClassesForSet(existing, levels, set);
    expect(missing.map((item) => item.name)).toEqual(["P.2", "P.4", "P.5", "P.6", "P.7"]);
    expect(missing[0].level).toBe(2);
  });

  it("creates seeds attached to the right education level", () => {
    const set = UGANDAN_CLASS_SETS.find((item) => item.id === "primary")!;
    const seeds = classSeedsForSet(levels, set, missingClassesForSet([], levels, set));
    expect(seeds).toHaveLength(7);
    expect(seeds[0].payload).toMatchObject({ kind: "class", name: "P.1", level: 1, levelId: "lvl_p" });
    expect(seeds[6].payload.name).toBe("P.7");
    expect(seeds[6].payload.levelId).toBe("lvl_p");
  });
});
