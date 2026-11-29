/**
 * SomaSchool: Uganda Education Knowledge Base
 *
 * Formalized educational rules, curriculum guidelines, national frameworks (NCDC/UNEB/MoES),
 * and school-configurable policy logic for Uganda's education system.
 */

export type EducationLevelCode = "PP" | "P" | "O" | "A" | "ALL";

export type RuleCategory =
  | "curriculum"
  | "assessment"
  | "progression"
  | "combination"
  | "timetable"
  | "attendance"
  | "finance"
  | "policy";

export type ReviewStatus =
  | "verified"
  | "official_guidance"
  | "school_policy"
  | "best_practice"
  | "under_review";

export interface EducationalRule {
  ruleId: string;
  name: string;
  description: string;
  levelCode: EducationLevelCode;
  applicableClasses?: string[];
  category: RuleCategory;
  conditions: string[];
  expectedOutcome: string;
  sourceRef: string;
  effectiveDate?: string;
  curriculumVersion?: string;
  reviewStatus: ReviewStatus;
  allowSchoolOverride: boolean;
  enabled: boolean;
  lastReviewed: string;
}

export interface SchoolPolicyConfig {
  schoolId: string;
  minAttendancePercent?: number; // Default: 75
  consecutiveAbsenceThreshold?: number; // Default: 3
  maxTeacherWeeklyPeriods?: number; // Default: 28
  requireContinuousAssessmentForExams?: boolean; // Default: true
  minPassSubjectsForPromotion?: number; // Default: 4
  customAllowedCombinations?: string[];
  legacyOLevelGrading?: boolean; // Default: false (uses CBC)
}

/** Official Ugandan A-Level Combinations recognized by UNEB/NCDC */
export interface StandardAlevelCombination {
  code: string;
  name: string;
  category: "Sciences" | "Arts" | "Commercial";
  principals: string[];
  recommendedSubsidiary: "sub_math" | "sub_ict";
}

export const STANDARD_ALEVEL_COMBINATIONS: StandardAlevelCombination[] = [
  { code: "PCM", name: "Physics, Chemistry, Mathematics", category: "Sciences", principals: ["Physics", "Chemistry", "Mathematics"], recommendedSubsidiary: "sub_ict" },
  { code: "PCB", name: "Physics, Chemistry, Biology", category: "Sciences", principals: ["Physics", "Chemistry", "Biology"], recommendedSubsidiary: "sub_math" },
  { code: "BCM", name: "Biology, Chemistry, Mathematics", category: "Sciences", principals: ["Biology", "Chemistry", "Mathematics"], recommendedSubsidiary: "sub_ict" },
  { code: "PEM", name: "Physics, Economics, Mathematics", category: "Sciences", principals: ["Physics", "Economics", "Mathematics"], recommendedSubsidiary: "sub_ict" },
  { code: "MEG", name: "Mathematics, Economics, Geography", category: "Commercial", principals: ["Mathematics", "Economics", "Geography"], recommendedSubsidiary: "sub_ict" },
  { code: "HEG", name: "History, Economics, Geography", category: "Arts", principals: ["History", "Economics", "Geography"], recommendedSubsidiary: "sub_math" },
  { code: "HEL", name: "History, Economics, Literature", category: "Arts", principals: ["History", "Economics", "Literature in English"], recommendedSubsidiary: "sub_math" },
  { code: "DEG", name: "Divinity/CRE, Economics, Geography", category: "Arts", principals: ["Christian Religious Education", "Economics", "Geography"], recommendedSubsidiary: "sub_math" },
  { code: "LEG", name: "Literature, Economics, Geography", category: "Arts", principals: ["Literature in English", "Economics", "Geography"], recommendedSubsidiary: "sub_math" },
  { code: "BAG", name: "Building, Art, Geography", category: "Commercial", principals: ["Technical Drawing", "Art & Design", "Geography"], recommendedSubsidiary: "sub_math" },
];

/** Core Compulsory Subjects for Lower Secondary Revised CBC (NCDC S.1 - S.2) */
export const LOWER_SECONDARY_S1_S2_COMPULSORY = [
  "English Language",
  "Mathematics",
  "Physics",
  "Chemistry",
  "Biology",
  "Geography",
  "History & Political Education",
  "Entrepreneurship Education",
  "Physical Education",
  "Kiswahili",
  "Religious Education",
  "ICT",
];

/** Standard Core Subjects for Upper Primary (P5 - P7) for PLE */
export const PRIMARY_PLE_CORE_SUBJECTS = [
  "English",
  "Mathematics",
  "Primary Science",
  "Social Studies",
];

/** Verified National Rules Registry */
export const NATIONAL_EDUCATIONAL_RULES: EducationalRule[] = [
  {
    ruleId: "UG-RULE-PP-01",
    name: "Pre-primary Developmental Area Tracking",
    description: "Pre-primary assessments should follow Early Childhood Development learning areas (Language, Numeracy, Outdoor, Social) without numerical ranking.",
    levelCode: "PP",
    applicableClasses: ["Baby Class", "Middle Class", "Pre-Primary", "Top Class"],
    category: "curriculum",
    conditions: ["Class is registered under Pre-Primary education level"],
    expectedOutcome: "Evaluations reflect developmental milestone indicators.",
    sourceRef: "NCDC Early Childhood Development Framework",
    curriculumVersion: "2018",
    reviewStatus: "verified",
    allowSchoolOverride: true,
    enabled: true,
    lastReviewed: "2025-01-15",
  },
  {
    ruleId: "UG-RULE-P-01",
    name: "P1-P3 Thematic Learning Structure",
    description: "Primary 1 to Primary 3 must utilize thematic learning areas integration.",
    levelCode: "P",
    applicableClasses: ["P.1", "P.2", "P.3"],
    category: "curriculum",
    conditions: ["Student enrolled in P.1, P.2, or P.3"],
    expectedOutcome: "Learning areas assessed as literacy, numeracy, and life skills themes.",
    sourceRef: "NCDC Primary 1-3 Thematic Curriculum",
    curriculumVersion: "2012",
    reviewStatus: "verified",
    allowSchoolOverride: false,
    enabled: true,
    lastReviewed: "2025-01-15",
  },
  {
    ruleId: "UG-RULE-P-02",
    name: "P4 Transition Phase",
    description: "Primary 4 serves as the formal transition from thematic learning to subject-based instruction.",
    levelCode: "P",
    applicableClasses: ["P.4"],
    category: "curriculum",
    conditions: ["Student enrolled in P.4"],
    expectedOutcome: "Transitional subject assessment structure applied.",
    sourceRef: "NCDC P4 Transition Curriculum",
    curriculumVersion: "2012",
    reviewStatus: "verified",
    allowSchoolOverride: false,
    enabled: true,
    lastReviewed: "2025-01-15",
  },
  {
    ruleId: "UG-RULE-P-03",
    name: "P5-P7 Subject-Based PLE Core Coverage",
    description: "Primary 5 to Primary 7 students must study and be assessed in the four core PLE subjects: English, Mathematics, Primary Science, and Social Studies / RE.",
    levelCode: "P",
    applicableClasses: ["P.5", "P.6", "P.7"],
    category: "curriculum",
    conditions: ["Student enrolled in P.5, P.6, or P.7"],
    expectedOutcome: "All 4 core subjects registered and evaluated for every student.",
    sourceRef: "UNEB PLE Candidate Assessment Guidelines",
    curriculumVersion: "2020",
    reviewStatus: "verified",
    allowSchoolOverride: false,
    enabled: true,
    lastReviewed: "2025-01-15",
  },
  {
    ruleId: "UG-RULE-O-01",
    name: "Lower Secondary Revised CBC S1-S2 Subject Load",
    description: "Under the NCDC revised lower secondary curriculum, Senior 1 and Senior 2 students take compulsory core subjects plus selected electives up to a maximum of 12 subjects.",
    levelCode: "O",
    applicableClasses: ["S.1", "S.2"],
    category: "curriculum",
    conditions: ["Student enrolled in S.1 or S.2", "Curriculum framework is Revised CBC"],
    expectedOutcome: "Subject count between 10 and 12 subjects.",
    sourceRef: "NCDC Lower Secondary Curriculum Framework 2020",
    curriculumVersion: "2020",
    reviewStatus: "verified",
    allowSchoolOverride: false,
    enabled: true,
    lastReviewed: "2025-01-15",
  },
  {
    ruleId: "UG-RULE-O-02",
    name: "Lower Secondary Revised CBC S3-S4 Subject Selection",
    description: "Senior 3 and Senior 4 students must take 7 compulsory core subjects and 1 to 2 electives for a total of 8 or 9 UCE candidate subjects.",
    levelCode: "O",
    applicableClasses: ["S.3", "S.4"],
    category: "combination",
    conditions: ["Student enrolled in S.3 or S.4"],
    expectedOutcome: "Registered UCE assessment subjects count equals 8 or 9.",
    sourceRef: "UNEB UCE Assessment Regulations 2024",
    curriculumVersion: "2020",
    reviewStatus: "verified",
    allowSchoolOverride: false,
    enabled: true,
    lastReviewed: "2025-01-15",
  },
  {
    ruleId: "UG-RULE-O-03",
    name: "Competency-Based Assessment Weighting (20% Formative / 80% Summative)",
    description: "Under the NCDC revised lower secondary curriculum, School-Based Continuous Assessment (Activities of Integration / Projects) contributes 20% to final UCE scoring, while UNEB Summative examination contributes 80%.",
    levelCode: "O",
    applicableClasses: ["S.1", "S.2", "S.3", "S.4"],
    category: "assessment",
    conditions: ["Assessment type is CBC UCE"],
    expectedOutcome: "Formative marks recorded and weighted at 20%.",
    sourceRef: "NCDC & UNEB UCE Continuous Assessment Directives 2024",
    curriculumVersion: "2020",
    reviewStatus: "verified",
    allowSchoolOverride: true,
    enabled: true,
    lastReviewed: "2025-01-15",
  },
  {
    ruleId: "UG-RULE-A-01",
    name: "A-Level Subject Combination Structure",
    description: "Advanced Level (Senior 5 and Senior 6) students must take 3 Principal subjects, General Paper (GP), and 1 Subsidiary subject (Subsidiary Mathematics or Subsidiary ICT).",
    levelCode: "A",
    applicableClasses: ["S.5", "S.6"],
    category: "combination",
    conditions: ["Student enrolled in S.5 or S.6"],
    expectedOutcome: "Registered subjects equal exactly 3 Principals + GP + 1 Subsidiary.",
    sourceRef: "NCDC A-Level Curriculum Guidelines 2025 & UNEB UACE Rules",
    curriculumVersion: "2025",
    reviewStatus: "verified",
    allowSchoolOverride: false,
    enabled: true,
    lastReviewed: "2025-01-15",
  },
  {
    ruleId: "UG-RULE-A-02",
    name: "A-Level Subsidiary Selection Rule",
    description: "Students taking Mathematics as a Principal subject must take Subsidiary ICT. Students taking non-Math combinations must take Subsidiary Mathematics or Subsidiary ICT.",
    levelCode: "A",
    applicableClasses: ["S.5", "S.6"],
    category: "combination",
    conditions: ["Student enrolled in S.5 or S.6"],
    expectedOutcome: "Subsidiary selection matches principal combination rules.",
    sourceRef: "NCDC A-Level Regulations",
    curriculumVersion: "2025",
    reviewStatus: "verified",
    allowSchoolOverride: true,
    enabled: true,
    lastReviewed: "2025-01-15",
  },
  {
    ruleId: "UG-RULE-A-03",
    name: "UACE Principal Pass Points Calculation",
    description: "UACE Principal subject grades map to points: A(6), B(5), C(4), D(3), E(2), O(1), F(0). GP and Subsidiary passes add 1 point each (Max total: 20 points).",
    levelCode: "A",
    applicableClasses: ["S.5", "S.6"],
    category: "assessment",
    conditions: ["UACE assessment evaluation"],
    expectedOutcome: "Correct 20-point UACE score calculated.",
    sourceRef: "UNEB UACE Grading & Points System",
    curriculumVersion: "2025",
    reviewStatus: "verified",
    allowSchoolOverride: false,
    enabled: true,
    lastReviewed: "2025-01-15",
  },
  {
    ruleId: "UG-RULE-TT-01",
    name: "Timetable Zero Double-Booking Constraint",
    description: "No teacher, class/stream, or room may be assigned to more than one lesson within the same period slot.",
    levelCode: "ALL",
    category: "timetable",
    conditions: ["Timetable version validation"],
    expectedOutcome: "Zero schedule collisions detected.",
    sourceRef: "SomaSchool Timetable Standards",
    reviewStatus: "verified",
    allowSchoolOverride: false,
    enabled: true,
    lastReviewed: "2025-01-15",
  },
  {
    ruleId: "UG-RULE-TT-02",
    name: "Teacher Workload Limit",
    description: "Weekly assigned lesson periods for a teacher should not exceed the configured maximum threshold (default 28 periods/week).",
    levelCode: "ALL",
    category: "timetable",
    conditions: ["Teacher lesson assignments evaluated"],
    expectedOutcome: "Overloaded teacher assignments flagged for rebalancing.",
    sourceRef: "MoES Staffing & Workload Recommendations",
    reviewStatus: "best_practice",
    allowSchoolOverride: true,
    enabled: true,
    lastReviewed: "2025-01-15",
  },
  {
    ruleId: "UG-RULE-ATT-01",
    name: "Minimum Attendance Requirement for Examination",
    description: "Students must maintain at least 75% attendance in an academic term to sit end-of-term examinations.",
    levelCode: "ALL",
    category: "attendance",
    conditions: ["Term assessment eligibility check"],
    expectedOutcome: "Students below threshold flagged for academic counseling/review.",
    sourceRef: "MoES General School Administration Guidelines",
    reviewStatus: "school_policy",
    allowSchoolOverride: true,
    enabled: true,
    lastReviewed: "2025-01-15",
  },
  {
    ruleId: "UG-RULE-FIN-01",
    name: "Payment Reference Uniqueness & Verification",
    description: "Payment transactions must contain unique references, and cash/mobile money payments require authorized Bursar verification.",
    levelCode: "ALL",
    category: "finance",
    conditions: ["Payment processing & reconciliation"],
    expectedOutcome: "Duplicate references rejected, unverified payments flagged.",
    sourceRef: "Financial Controls & Accounting Standards",
    reviewStatus: "verified",
    allowSchoolOverride: false,
    enabled: true,
    lastReviewed: "2025-01-15",
  },
];

/** Retrieve all rules applicable to a given education level code */
export function getRulesForLevel(levelCode: EducationLevelCode): EducationalRule[] {
  return NATIONAL_EDUCATIONAL_RULES.filter(
    (rule) => rule.enabled && (rule.levelCode === "ALL" || rule.levelCode === levelCode),
  );
}

/** Retrieve a specific rule by ID */
export function getRuleById(ruleId: string): EducationalRule | undefined {
  return NATIONAL_EDUCATIONAL_RULES.find((rule) => rule.ruleId === ruleId);
}
