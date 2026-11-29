import type { MarkStatus } from "./types";

const FLOW: Record<MarkStatus, MarkStatus[]> = {
  draft: ["submitted"],
  submitted: ["approved", "returned"],
  returned: ["submitted", "draft"],
  approved: ["published"],
  published: ["draft"],
};

export function canTransitionMarks(from: MarkStatus, to: MarkStatus) {
  return FLOW[from]?.includes(to) ?? false;
}

export function publishedRequiresReason(from: MarkStatus) {
  return from === "published";
}
