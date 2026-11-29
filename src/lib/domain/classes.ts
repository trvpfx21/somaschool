import type { EducationLevel, SchoolClass } from "@/lib/domain/types";

/**
 * Class ordering and labelling shared by every screen that lists classes.
 *
 * Classes used to appear in insertion order and their numeric `level` was
 * rendered raw, so a school saw "0 / 1 / 1 / 2" and a dropdown order that had
 * nothing to do with how the school is organised. Everything here is derived
 * from configured data (the school's education levels and class records), so a
 * school that renames or adds a level gets correct labels without code changes.
 */

/** Longest code first so "PP" wins over "P" when both exist. */
function codeRank(a: EducationLevel, b: EducationLevel) {
  return b.code.length - a.code.length;
}

/** The education level a class belongs to: explicit link first, then a
 * case-insensitive name-prefix match against the configured level codes
 * ("p.1" → Primary, "PP1" → Pre-primary when that level exists). */
export function educationLevelFor(
  schoolClass: SchoolClass,
  levels: EducationLevel[],
): EducationLevel | undefined {
  if (schoolClass.levelId) {
    const linked = levels.find((item) => item.id === schoolClass.levelId);
    if (linked) return linked;
  }
  const probe = schoolClass.name.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!probe) return undefined;
  // 1) level-name prefix first ("Pre-Primary" must not be swallowed by the
  //    single-letter "P" code)
  const byName = [...levels]
    .sort((a, b) => b.name.length - a.name.length)
    .find((item) => {
      const name = item.name.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
      return Boolean(name) && probe.startsWith(name);
    });
  if (byName) return byName;
  // 2) configured code prefix, longest first ("PP1" → Pre-primary, not Primary)
  return [...levels]
    .sort(codeRank)
    .find((item) => item.code && probe.startsWith(item.code.toUpperCase()));
}

/** Friendly label for a class's level: the configured education-level name,
 * never the raw numeric level stored on the record. */
export function classLevelLabel(schoolClass: SchoolClass, levels: EducationLevel[]): string {
  return educationLevelFor(schoolClass, levels)?.name ?? "Other";
}

/** Natural comparison so P.2 sorts before P.10 and "Term 10" after "Term 2". */
function naturalCompare(a: string, b: string) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

/** Deterministic, school-sensible class order: education level order, then the
 * level number inside it, then natural name order. Stable for every dropdown,
 * table and default selection on the same state. */
export function sortedClasses(
  classes: SchoolClass[],
  levels: EducationLevel[],
): SchoolClass[] {
  const levelOrder = new Map(levels.map((item) => [item.id, item.order]));
  return [...classes].sort((a, b) => {
    const levelA = educationLevelFor(a, levels);
    const levelB = educationLevelFor(b, levels);
    const orderA = (levelA && levelOrder.get(levelA.id)) ?? Number.MAX_SAFE_INTEGER;
    const orderB = (levelB && levelOrder.get(levelB.id)) ?? Number.MAX_SAFE_INTEGER;
    if (orderA !== orderB) return orderA - orderB;
    if (a.level !== b.level) return a.level - b.level;
    const byName = naturalCompare(a.name, b.name);
    if (byName !== 0) return byName;
    return a.id.localeCompare(b.id);
  });
}

/** The next free `level` inside an education level, so a new class never
 * silently collides with an existing one (pre-primary and P.1 both defaulting
 * to level 1 was the old bug). */
export function nextLevelWithin(
  classes: SchoolClass[],
  levels: EducationLevel[],
  levelId: string | undefined,
): number {
  const peers = classes.filter((item) =>
    levelId ? item.levelId === levelId : !educationLevelFor(item, levels),
  );
  return peers.reduce((max, item) => Math.max(max, item.level), 0) + 1;
}
