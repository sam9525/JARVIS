export const REVIEW_FIX_NONE = "Fix none (Recommended)";

/** The header of the question the pipeline asks after its review peers report. */
export function isReviewHeader(header: string): boolean {
  return header.trim().toLowerCase() === "review findings";
}
