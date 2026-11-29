/**
 * SomaSchool: Education-Level Reasoner
 *
 * Dynamically resolves education levels (Pre-Primary PP, Primary P, O-Level O, A-Level A)
 * and scopes educational rules to classes, students, and assessment records.
 */

import type { EducationLevel, SchoolClass, Student } from "@/lib/domain/types";
import type { ReasoningState } from "./reasoning-engine";
import { educationLevelFor } from "@/lib/domain/classes";
import type { EducationLevelCode, EducationalRule } from "./knowledge-base";
import { NATIONAL_EDUCATIONAL_RULES } from "./knowledge-base";

export interface LevelResolution {
  levelCode: EducationLevelCode;
  levelName: string;
  isPrePrimary: boolean;
  isPrimary: boolean;
  isLowerSecondary: boolean;
  isUpperSecondary: boolean;
  applicableRules: EducationalRule[];
}

/**
 * Resolves the EducationLevelCode ("PP" | "P" | "O" | "A") for a given SchoolClass
 */
export function resolveClassLevel(
  schoolClass: SchoolClass,
  educationLevels: EducationLevel[],
): LevelResolution {
  const levelObj = educationLevelFor(schoolClass, educationLevels);
  let code: EducationLevelCode = "P"; // fallback default

  if (levelObj?.code) {
    const rawCode = levelObj.code.trim().toUpperCase();
    if (rawCode.includes("PP") || rawCode.includes("NURSERY")) code = "PP";
    else if (rawCode === "P" || rawCode.includes("PRIM")) code = "P";
    else if (rawCode === "O" || rawCode.includes("O-LEVEL") || rawCode.includes("SEC")) code = "O";
    else if (rawCode === "A" || rawCode.includes("A-LEVEL")) code = "A";
  }

  // Double check by class name pattern if level code was ambiguous
  const nameUpper = schoolClass.name.trim().toUpperCase();
  if (/^(BABY|MIDDLE|TOP|NURSERY|PRE-PRIMARY)/i.test(nameUpper)) {
    code = "PP";
  } else if (/^P\.?\s*[1-7]\b/i.test(nameUpper)) {
    code = "P";
  } else if (/^S\.?\s*[1-4]\b/i.test(nameUpper)) {
    code = "O";
  } else if (/^S\.?\s*[5-6]\b/i.test(nameUpper)) {
    code = "A";
  }

  const isPrePrimary = code === "PP";
  const isPrimary = code === "P";
  const isLowerSecondary = code === "O";
  const isUpperSecondary = code === "A";

  const applicableRules = NATIONAL_EDUCATIONAL_RULES.filter((rule) => {
    if (!rule.enabled) return false;
    if (rule.levelCode !== "ALL" && rule.levelCode !== code) return false;
    if (rule.applicableClasses && rule.applicableClasses.length > 0) {
      const match = rule.applicableClasses.some(
        (cls) => cls.toLowerCase() === schoolClass.name.trim().toLowerCase(),
      );
      if (!match) return false;
    }
    return true;
  });

  return {
    levelCode: code,
    levelName: levelObj?.name ?? (isPrePrimary ? "Pre-Primary" : isPrimary ? "Primary" : isLowerSecondary ? "O-Level" : "A-Level"),
    isPrePrimary,
    isPrimary,
    isLowerSecondary,
    isUpperSecondary,
    applicableRules,
  };
}

/**
 * Resolves the education level of a student based on their active enrollment
 */
export function resolveStudentLevel(
  student: Student,
  state: ReasoningState,
): LevelResolution | undefined {
  const enrollment = state.enrollments.find(
    (item) => item.id === student.currentEnrollmentId || (item.studentId === student.id && item.isCurrent),
  );
  if (!enrollment) return undefined;
  const schoolClass = state.classes.find((item) => item.id === enrollment.classId);
  if (!schoolClass) return undefined;

  return resolveClassLevel(schoolClass, state.educationLevels);
}
