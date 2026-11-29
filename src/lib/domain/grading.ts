import reference from "../../../shared/uganda-reference.json";
import type { GradingBand, GradingScale } from "./types";

/**
 * Grading scales.
 *
 * The UNEB bands (PLE, UCE, UACE) and the default school scale live in
 * `shared/uganda-reference.json`, which the Python API reads too, so a grade
 * boundary is defined once for the whole system.
 */

export function gradeForScore(scale: GradingScale | undefined, score: number, maxMarks: number) {
  if (!scale || maxMarks <= 0) {
    return { label: "—", remark: "No grading scale configured" };
  }
  const percent = (score / maxMarks) * 100;
  const band = scale.bands.find((item) => percent >= item.min && percent <= item.max);
  if (!band) {
    return { label: "—", remark: "Score outside configured bands" };
  }
  return { label: band.label, remark: band.remark, percent };
}

/** Ready-made bands a school can load into the editor and adjust. */
export interface GradingPreset {
  id: string;
  label: string;
  scale: Omit<GradingScale, "id" | "schoolId">;
}

export const GRADING_PRESETS: GradingPreset[] = reference.gradingPresets.map((preset) => ({
  id: preset.id,
  label: preset.label,
  scale: {
    name: preset.scaleName,
    bands: preset.bands as GradingBand[],
  },
}));

export const DEFAULT_UGANDA_STYLE_SCALE: Omit<GradingScale, "id" | "schoolId"> = {
  name: reference.defaultScale.name,
  bands: reference.defaultScale.bands as GradingBand[],
};
