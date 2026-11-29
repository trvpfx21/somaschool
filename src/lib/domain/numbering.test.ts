import { describe, expect, it } from "vitest";
import {
  DEFAULT_NUMBERING,
  counterAfter,
  formatRegistrationNumber,
  nextSequenceFor,
  previewNumber,
  sequenceFromNumber,
  validateNumberingRule,
} from "./numbering";
import type { NumberingRule } from "./types";

const base: NumberingRule = { ...DEFAULT_NUMBERING.student };

function rule(overrides: Partial<NumberingRule>): NumberingRule {
  return { ...base, ...overrides };
}

describe("classic student codes", () => {
  it("keeps the documented layout", () => {
    expect(formatRegistrationNumber(base, { shortcode: "MAIN", year: 2026, sequence: 42 })).toBe("SMS-MAIN-2026-0042");
  });

  it("honours the campus and year switches", () => {
    const noBranch = rule({ useBranchShortcode: false });
    expect(formatRegistrationNumber(noBranch, { shortcode: "MAIN", year: 2026, sequence: 7 })).toBe("SMS-2026-0007");
    const plain = rule({ useBranchShortcode: false, useYear: false });
    expect(formatRegistrationNumber(plain, { sequence: 7 })).toBe("SMS-0007");
  });
});

describe("custom patterns", () => {
  it("supports a short school code", () => {
    const short = rule({ pattern: "{prefix}/{yy}/{seq}", prefix: "KLA", padding: 3 });
    expect(formatRegistrationNumber(short, { shortcode: "MAIN", year: 2026, sequence: 42 })).toBe("KLA/26/042");
  });

  it("supports a long, fully branded code", () => {
    const long = rule({
      pattern: "{prefix}-{branch}-{year}-{seq}",
      prefix: "ST-BERNARDS",
      padding: 5,
    });
    expect(formatRegistrationNumber(long, { shortcode: "MAIN", year: 2026, sequence: 7 })).toBe(
      "STBERNARDS-MAIN-2026-00007",
    );
  });

  it("drops the campus when the student has none instead of leaving a gap", () => {
    const withBranch = rule({ pattern: "{prefix}-{branch}-{year}-{seq}" });
    expect(formatRegistrationNumber(withBranch, { year: 2026, sequence: 3 })).toBe("SMS-2026-0003");
  });

  it("puts the sequence and year where the school asked for them", () => {
    const yearly = rule({ pattern: "{prefix}{seq}{year}", prefix: "KLA", padding: 3 });
    expect(formatRegistrationNumber(yearly, { year: 2026, sequence: 4 })).toBe("KLA0042026");
  });
});

describe("sequence recovery", () => {
  it("reads the sequence back out of a custom layout", () => {
    const short = rule({ pattern: "{prefix}/{yy}/{seq}", prefix: "KLA", padding: 3 });
    expect(sequenceFromNumber(short, "KLA/26/042")).toBe(42);
    expect(sequenceFromNumber(short, "OTHER/26/007")).toBe(7);
    expect(sequenceFromNumber(short, "KLA/26/not-a-number")).toBeNull();
  });

  it("never reuses a number that already exists", () => {
    const short = rule({ pattern: "{prefix}/{yy}/{seq}", prefix: "KLA", padding: 3 });
    expect(nextSequenceFor(short, ["KLA/26/001", "KLA/26/019", "KLA/25/400"])).toBe(400);
    expect(counterAfter(short, previewNumber(short, { year: 2026 }))).toBe(2);
  });

  it("keeps the classic tail rule when no pattern is set", () => {
    expect(nextSequenceFor(base, ["SMS-MAIN-2026-0009", "TCH-X-0002"])).toBe(9);
  });
});

describe("validation", () => {
  it("accepts the defaults", () => {
    expect(validateNumberingRule(base)).toBeNull();
    expect(validateNumberingRule(rule({ pattern: "{prefix}/{yy}/{seq}" }))).toBeNull();
  });

  it("requires a sequence token", () => {
    expect(validateNumberingRule(rule({ pattern: "{prefix}/{yy}" }))).toContain("{seq}");
  });

  it("rejects unknown tokens and unsafe characters", () => {
    expect(validateNumberingRule(rule({ pattern: "{prefix}/{class}/{seq}" }))).toContain("Unknown token");
    expect(validateNumberingRule(rule({ pattern: "{prefix} #{seq}" }))).toContain("letters, digits");
  });

  it("allows long school codes but not endless ones", () => {
    expect(validateNumberingRule(rule({ prefix: "ST-BERNARDS-SS-MAIN" }))).toBeNull();
    expect(validateNumberingRule(rule({ prefix: "X".repeat(30) }))).toContain("24 characters");
  });

  it("requires a school code", () => {
    expect(validateNumberingRule(rule({ prefix: "" }))).toContain("code is required");
  });
});
