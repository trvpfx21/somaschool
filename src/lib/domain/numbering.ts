import type { NumberingRule, RegistrationNumbering, SchoolState } from "./types";

/**
 * Human-readable registration numbers (`SMS-MAIN-2026-0001`).
 *
 * These are *labels only*: every relationship in the store keeps using the
 * immutable ids (`stu_…`, `usr_…`), so renumbering a student never touches a
 * single foreign key. Generation is safe in this application because all
 * mutations are applied one at a time inside the single serialized store queue
 * (see `file-store.ts`), and because every generation re-scans existing numbers
 * so a stale `next` counter can never produce a duplicate.
 *
 * A school may either use the classic flag-driven layout or write its own
 * pattern, e.g. `{prefix}/{yy}/{seq}` → `KLA/26/0042`. Patterns are optional so
 * existing stores keep formatting exactly as before.
 */

export const DEFAULT_NUMBERING: RegistrationNumbering = {
  student: { prefix: "SMS", useBranchShortcode: true, useYear: true, padding: 4, next: 1 },
  teacher: { prefix: "TCH", useBranchShortcode: true, useYear: true, padding: 4, next: 1 },
};

/** The layout written when a school switches to a custom pattern. */
export const DEFAULT_CODE_PATTERN = "{prefix}-{branch}-{year}-{seq}";

export const CODE_TOKENS = [
  { token: "{prefix}", label: "School code", hint: "The school's own code, e.g. KLA" },
  { token: "{branch}", label: "Campus", hint: "Branch shortcode, e.g. MAIN (removed when the student has no campus)" },
  { token: "{year}", label: "Full year", hint: "2026" },
  { token: "{yy}", label: "Short year", hint: "26" },
  { token: "{seq}", label: "Sequence", hint: "The student's number, padded to the chosen width" },
] as const;

export type CodeToken = (typeof CODE_TOKENS)[number]["token"];

/** Long codes are allowed, but a student code should stay readable. */
export const MAX_PREFIX_LENGTH = 24;
export const MAX_CODE_LENGTH = 48;
const VALID_TOKENS = new Set<string>(CODE_TOKENS.map((item) => item.token.replace(/[{}]/g, "")));

export type NumberingKind = keyof RegistrationNumbering;

export function numberingFor(state: Pick<SchoolState, "school">): RegistrationNumbering {
  return {
    student: { ...DEFAULT_NUMBERING.student, ...(state.school.numbering?.student ?? {}) },
    teacher: { ...DEFAULT_NUMBERING.teacher, ...(state.school.numbering?.teacher ?? {}) },
  };
}

export function ruleFor(state: Pick<SchoolState, "school">, kind: NumberingKind): NumberingRule {
  return numberingFor(state)[kind];
}

const SLUG = /[^A-Za-z0-9]/g;

function clean(value: string | undefined) {
  return (value ?? "").trim().replace(SLUG, "");
}

function widthOf(rule: NumberingRule) {
  return Math.max(1, Math.min(12, rule.padding || 1));
}

/** Collapses separators left behind by empty tokens (a student with no campus). */
function tidy(value: string) {
  return value
    .replace(/([-_/.\s]){2,}/g, "$1")
    .replace(/^[-_/.\s]+|[-_/.\s]+$/g, "");
}

export function formatRegistrationNumber(
  rule: NumberingRule,
  parts: { shortcode?: string; year?: number | string; sequence: number },
): string {
  const sequence = Math.max(0, Math.floor(parts.sequence));
  const yearText =
    parts.year !== undefined && parts.year !== null && parts.year !== "" ? String(parts.year) : "";
  const prefix = clean(rule.prefix) || "REG";
  const branch = clean(parts.shortcode);
  const padded = String(sequence).padStart(widthOf(rule), "0");

  const pattern = (rule.pattern ?? "").trim();
  if (pattern) {
    const values: Record<string, string> = {
      prefix,
      branch,
      year: yearText,
      yy: yearText.slice(-2),
      seq: padded,
    };
    return tidy(pattern.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match));
  }

  // Classic layout: prefix, optional campus, optional year, sequence.
  const segments = [prefix];
  if (rule.useBranchShortcode && branch) segments.push(branch.toUpperCase());
  if (rule.useYear && yearText) segments.push(yearText);
  segments.push(padded);
  return segments.join("-");
}

/**
 * Regex for a custom pattern, used to read the sequence back out of a number.
 * Non-sequence tokens are assumed to hold letters and digits only, which is
 * what formatting produces.
 */
function patternRegex(rule: NumberingRule): RegExp | null {
  const pattern = (rule.pattern ?? "").trim();
  if (!pattern || !pattern.includes("{seq}")) return null;
  let source = "";
  const parts = pattern.split(/(\{\w+\})/g);
  for (const part of parts) {
    const token = /^\{(\w+)\}$/.exec(part);
    if (!token) {
      source += part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      continue;
    }
    source += token[1] === "seq" ? "(\\d+)" : "[A-Za-z0-9]*";
  }
  try {
    return new RegExp(`^${source}$`, "i");
  } catch {
    return null;
  }
}

/** The sequence encoded in an existing number, or null when it does not match. */
export function sequenceFromNumber(rule: NumberingRule, value: string): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const custom = patternRegex(rule);
  if (custom) {
    const match = custom.exec(value.trim());
    if (!match) return null;
    const sequence = Number(match[1]);
    return Number.isFinite(sequence) ? sequence : null;
  }
  const segments = value.split("-");
  const tail = segments[segments.length - 1];
  return /^\d+$/.test(tail) ? Number(tail) : null;
}

/** Highest sequence already present for a rule, so a stale counter is fixed. */
export function nextSequenceFor(rule: NumberingRule, existing: string[]): number {
  let best = 0;
  for (const value of existing) {
    const sequence = sequenceFromNumber(rule, value);
    if (sequence !== null && sequence > best) best = sequence;
  }
  return best;
}

export function allStudentNumbers(state: Pick<SchoolState, "students">): string[] {
  return state.students.map((item) => item.admissionNumber).filter(Boolean);
}

export function allTeacherNumbers(state: Pick<SchoolState, "staffProfiles">): string[] {
  return state.staffProfiles.map((item) => item.employeeNumber).filter(Boolean) as string[];
}

/** Does `value` collide with an existing number of the same kind? */
export function isDuplicateNumber(
  state: Pick<SchoolState, "students" | "staffProfiles">,
  kind: NumberingKind,
  value: string,
  excludeId?: string,
): boolean {
  const needle = value.trim();
  if (!needle) return false;
  if (kind === "student") {
    return state.students.some(
      (item) => item.id !== excludeId && item.admissionNumber.trim().toUpperCase() === needle.toUpperCase(),
    );
  }
  return state.staffProfiles.some(
    (item) => item.userId !== excludeId && (item.employeeNumber ?? "").trim().toUpperCase() === needle.toUpperCase(),
  );
}

export interface GenerateOptions {
  branchShortcode?: string;
  /** Defaults to the current calendar year. */
  year?: number | string;
}

/**
 * Next free number for `kind`. Bumps the persisted counter and refuses to
 * return a value that already exists.
 */
export function generateRegistrationNumber(
  state: Pick<SchoolState, "school" | "students" | "staffProfiles">,
  kind: NumberingKind,
  options: GenerateOptions = {},
): string {
  const rule = ruleFor(state, kind);
  const used = kind === "student" ? allStudentNumbers(state) : allTeacherNumbers(state);
  const sequence = Math.max(rule.next, nextSequenceFor(rule, used) + 1);
  const year = options.year ?? new Date().getFullYear();
  let candidate = formatRegistrationNumber(rule, { shortcode: options.branchShortcode, year, sequence });
  let attempt = sequence;
  while (isDuplicateNumber(state, kind, candidate)) {
    attempt += 1;
    candidate = formatRegistrationNumber(rule, { shortcode: options.branchShortcode, year, sequence: attempt });
  }
  return candidate;
}

/** Counter to persist after generating `value`. */
export function counterAfter(rule: NumberingRule, value: string): number {
  const sequence = sequenceFromNumber(rule, value);
  if (sequence === null) return rule.next;
  return Math.max(rule.next, sequence + 1);
}

/** A sample number for a draft rule, used by the settings preview. */
export function previewNumber(rule: NumberingRule, options: GenerateOptions = {}): string {
  return formatRegistrationNumber(rule, {
    shortcode: options.branchShortcode ?? "MAIN",
    year: options.year ?? new Date().getFullYear(),
    sequence: Math.max(1, rule.next || 1),
  });
}

export function validateNumberingRule(rule: Partial<NumberingRule>): string | null {
  if (!rule.prefix || !rule.prefix.trim()) return "A school code is required.";
  if (clean(rule.prefix).length > MAX_PREFIX_LENGTH) {
    return `Keep the school code to ${MAX_PREFIX_LENGTH} characters or fewer.`;
  }
  if (rule.padding !== undefined && (rule.padding < 1 || rule.padding > 12)) {
    return "Padding must be between 1 and 12 digits.";
  }
  if (rule.next !== undefined && (!Number.isInteger(rule.next) || rule.next < 1)) {
    return "The next number must be a whole number of 1 or more.";
  }
  const pattern = (rule.pattern ?? "").trim();
  if (pattern) {
    if (!pattern.includes("{seq}")) return "The pattern must include {seq}, otherwise numbers would repeat.";
    if (pattern.length > MAX_CODE_LENGTH) return `Keep the pattern to ${MAX_CODE_LENGTH} characters or fewer.`;
    if (!/^[A-Za-z0-9\-_/.\s{}]+$/.test(pattern)) {
      return "Use letters, digits and - _ / . only (tokens like {prefix} are allowed).";
    }
    const tokens = pattern.match(/\{(\w+)\}/g) ?? [];
    const unknown = tokens.map((token) => token.slice(1, -1)).find((name) => !VALID_TOKENS.has(name));
    if (unknown) return `Unknown token {${unknown}}. Use {prefix}, {branch}, {year}, {yy} or {seq}.`;
    if (!/[A-Za-z0-9{]/.test(pattern)) return "The pattern needs at least one letter or digit.";
    const sample = formatRegistrationNumber(
      { ...rule, prefix: rule.prefix, padding: rule.padding ?? 4, next: rule.next ?? 1 } as NumberingRule,
      { shortcode: "MAIN", year: new Date().getFullYear(), sequence: Math.max(1, rule.next ?? 1) },
    );
    if (!sample) return "That pattern produces an empty code.";
    if (sample.length > MAX_CODE_LENGTH) return `That pattern produces a code longer than ${MAX_CODE_LENGTH} characters.`;
  }
  return null;
}
