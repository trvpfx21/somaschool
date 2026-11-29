import { describe, expect, it } from "vitest";
import {
  UGANDA_TERMS,
  endsNationalCycle,
  ministryCalendarYears,
  ministryTermsFor,
  nationalExamForClass,
  pleDivision,
} from "./uganda";

describe("Uganda academic calendar", () => {
  it("keeps the three Ministry terms in order within one calendar year", () => {
    const terms = ministryTermsFor(2027);
    expect(terms.map((item) => item.name)).toEqual(UGANDA_TERMS.map((item) => item.name));
    expect(terms[0]).toEqual({ name: "Term I", startsOn: "2027-02-02", endsOn: "2027-05-18" });
    expect(terms[2]).toEqual({ name: "Term III", startsOn: "2027-09-14", endsOn: "2027-12-04" });
    expect(terms[0].startsOn < terms[1].startsOn && terms[1].endsOn < terms[2].startsOn).toBe(true);
  });

  it("offers the previous, current and next calendar year", () => {
    expect(ministryCalendarYears(new Date("2026-06-01T00:00:00Z"))).toEqual([2025, 2026, 2027]);
  });
});

describe("PLE aggregate and divisions", () => {
  it("maps aggregates to UNEB divisions", () => {
    expect(pleDivision(4).label).toBe("Division 1");
    expect(pleDivision(12).label).toBe("Division 1");
    expect(pleDivision(13).label).toBe("Division 2");
    expect(pleDivision(23).label).toBe("Division 2");
    expect(pleDivision(30).label).toBe("Division 4");
    expect(pleDivision(35).division).toBe("U");
  });

  it("refuses aggregates outside the four-subject range", () => {
    expect(pleDivision(3).division).toBe("U");
    expect(pleDivision(37).division).toBe("U");
    expect(pleDivision(Number.NaN).division).toBe("U");
  });
});

describe("national exam cycles", () => {
  it("recognises P.7, S.4 and S.6 in the forms schools write them", () => {
    expect(nationalExamForClass("P.7")?.exam).toBe("PLE");
    expect(nationalExamForClass("P7")?.exam).toBe("PLE");
    expect(nationalExamForClass("s.4")?.exam).toBe("UCE");
    expect(nationalExamForClass("S6")?.exam).toBe("UACE");
    expect(nationalExamForClass("S.5")).toBeUndefined();
  });

  it("marks only the final class of a cycle as completing", () => {
    expect(endsNationalCycle("P.7")).toBe(true);
    expect(endsNationalCycle("P.6")).toBe(false);
    expect(endsNationalCycle("S.4")).toBe(true);
    expect(endsNationalCycle("S.3")).toBe(false);
  });
});
