export const REVIEW_FIX_NONE = "Fix none";

/** The header of the question the pipeline asks after its review peers report. */
export function isReviewHeader(header: string): boolean {
  return header.trim().toLowerCase() === "review findings";
}

/** Whether an option label is marked as Recommended. */
export function isRecommendedLabel(label: string): boolean {
  return label.toLowerCase().includes("(recommended)");
}
