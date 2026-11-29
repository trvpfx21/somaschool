import type { ConflictItem } from "@/lib/domain/types";

/**
 * Persist a conflict raised by a rejected mutation, deduplicated by the
 * mutation that raised it so a replayed retry cannot spam the review queue.
 * Only the conflict record is kept — the rejected mutation's partial effects
 * live on a discarded clone and must never be saved.
 */
export function trackConflict(conflicts: ConflictItem[], raised: ConflictItem): ConflictItem[] {
  return conflicts.some((item) => item.mutationId === raised.mutationId) ? conflicts : [...conflicts, raised];
}
