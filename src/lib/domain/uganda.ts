import type { EducationLevel, SchoolClass } from "./types";
import reference from "../../../shared/uganda-reference.json";

/**
 * Uganda-specific academic reference data.
 *
 * All of it comes from `shared/uganda-reference.json`, which the Python API
 * (`backend/app/uganda.py`) reads as well. Nothing here duplicates those values:
 * change the calendar, the exam cycles or the PLE divisions in the JSON and both
 * services follow.
 *
 * Reference: Ministry of Education and Sports, "Schools and other institutions
 * calendar for 2026" (Term I 2 Feb – 18 May, Term II 25 May – 21 Aug,
 * Term III 14 Sep – 4 Dec), and UNEB PLE/UCE/UACE award rules.
 */

export interface TermTemplate {
  name: string;
  /** Day of month the term opens. */
  startMonth: number;
  startDay: number;
  endMonth: number;
  endDay: number;
}

export interface NationalExam {
  exam: string;
  name: string;
  className: string;
  awards: string;
}

export interface PleDivision {
  division: string;
  label: string;
  maxAggregate: number | null;
}

export const UGANDA_TERMS: TermTemplate[] = reference.terms;

function iso(year: number, month: number, day: number) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Term dates for a calendar year, following the Ministry's recurring pattern. */
export function ministryTermsFor(year: number) {
  return UGANDA_TERMS.map((term) => ({
    name: term.name,
    startsOn: iso(year, term.startMonth, term.startDay),
    endsOn: iso(year, term.endMonth, term.endDay),
  }));
}

/** The year a Ministry calendar would call the current one: terms run Feb–Dec. */
export function ministryCalendarYears(now = new Date()) {
  const year = now.getFullYear();
  return [year - 1, year, year + 1];
}

/**
 * PLE division bands. Four subjects are graded 1–9 and added to an aggregate of
 * 4–36. UNEB publishes Division 1 (4–12) and the pass boundary at 34; the inner
 * Division 2/3/4 cut-offs are the values schools commonly use for mocks. The
 * bands live in the shared JSON, not here.
 */
const PLE_DIVISIONS: PleDivision[] = reference.ple.divisions;
const UNGRADED: PleDivision = PLE_DIVISIONS.find((item) => item.division === "U") ?? {
  division: "U",
  label: "Ungraded",
  maxAggregate: null,
};

export function pleDivision(aggregate: number): { division: string; label: string } {
  if (
    !Number.isFinite(aggregate) ||
    aggregate < reference.ple.minAggregate ||
    aggregate > reference.ple.maxAggregate
  ) {
    return { division: UNGRADED.division, label: UNGRADED.label };
  }
  const band = PLE_DIVISIONS.find((item) => item.maxAggregate !== null && aggregate <= item.maxAggregate);
  return { division: band?.division ?? UNGRADED.division, label: band?.label ?? UNGRADED.label };
}

/** Best aggregate a pupil can earn (a 1 in each of the four PLE subjects). */
export const PLE_BEST_AGGREGATE = reference.ple.bestAggregate;

export const NATIONAL_EXAMS: NationalExam[] = reference.nationalExams;

function normalized(value: string) {
  return value.replace(/\s+/g, "").replace(/\./g, "").toUpperCase();
}

/** The national exam a class sits at the end of its cycle, if any. */
export function nationalExamForClass(className: string) {
  const key = normalized(className);
  return NATIONAL_EXAMS.find((item) => normalized(item.className) === key);
}

/** Whether a class ends a cycle (P.7, S.4, S.6): promotion suggests "complete". */
export function endsNationalCycle(className: string) {
  return Boolean(nationalExamForClass(className));
}

// --- Class sets ---------------------------------------------------------
// A school can add a whole Ugandan class range in one action. Each set names the
// education level it belongs to by code, so a school that renamed a level still
// gets the right link. Levels use continuous numbering: P.1–P.7 are 1–7,
// S.1–S.4 are 8–11 and S.5–S.6 are 12–13.

export interface UgandanClassSeed {
  name: string;
  level: number;
}

export interface UgandanClassSet {
  id: string;
  label: string;
  /** Code of the education level the set is created under (PP, P, O, A). */
  levelCode: string;
  classes: UgandanClassSeed[];
}

export const UGANDAN_CLASS_SETS: UgandanClassSet[] = [
  {
    id: "preprimary",
    label: "Pre-primary (Baby, Middle, Top)",
    levelCode: "PP",
    classes: [
      { name: "Baby Class", level: 1 },
      { name: "Middle Class", level: 2 },
      { name: "Top Class", level: 3 },
    ],
  },
  {
    id: "primary",
    label: "Primary (P.1 – P.7)",
    levelCode: "P",
    classes: [1, 2, 3, 4, 5, 6, 7].map((level) => ({ name: `P.${level}`, level })),
  },
  {
    id: "olevel",
    label: "O-Level (S.1 – S.4)",
    levelCode: "O",
    classes: [1, 2, 3, 4].map((senior) => ({ name: `S.${senior}`, level: senior + 7 })),
  },
  {
    id: "alevel",
    label: "A-Level (S.5 – S.6)",
    levelCode: "A",
    classes: [5, 6].map((senior) => ({ name: `S.${senior}`, level: senior + 7 })),
  },
];

function normalizedName(value: string) {
  return value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** The school's education level for a set: configured code first, then name. */
export function educationLevelForSet(
  levels: EducationLevel[],
  set: UgandanClassSet,
): EducationLevel | undefined {
  const code = set.levelCode.trim().toUpperCase();
  const byCode = levels.find((item) => item.code?.trim().toUpperCase() === code);
  if (byCode) return byCode;
  const probe = normalizedName(set.label);
  return levels.find((item) => {
    const name = normalizedName(item.name);
    return Boolean(name) && (probe.startsWith(name) || name.startsWith(probe));
  });
}

/** Set classes the school does not already have, compared case-insensitively. */
export function missingClassesForSet(
  classes: SchoolClass[],
  _levels: EducationLevel[],
  set: UgandanClassSet,
): UgandanClassSeed[] {
  const existing = new Set(classes.map((item) => normalizedName(item.name)));
  return set.classes
    .filter((seed) => !existing.has(normalizedName(seed.name)))
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** Mutation payloads that create the missing classes under the right level. */
export function classSeedsForSet(
  levels: EducationLevel[],
  set: UgandanClassSet,
  missing: UgandanClassSeed[],
): { payload: { kind: "class"; name: string; level: number; levelId: string } }[] {
  const level = educationLevelForSet(levels, set);
  if (!level) return [];
  return missing.map((seed) => ({
    payload: { kind: "class" as const, name: seed.name, level: seed.level, levelId: level.id },
  }));
}
