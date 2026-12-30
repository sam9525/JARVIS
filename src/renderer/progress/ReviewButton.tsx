import React from "react";
import { LBL } from "../ui/hud";
import type { ProgressRow } from "./progress-rows";

/** Draws nothing unless the row's tab is waiting at the manual check. */
export default function ReviewButton({
  row,
  onReview,
}: {
  row: ProgressRow;
  onReview(key: string, label: string): void;
}) {
  const atCheck = row.steps?.some(
    ({ step, state }) => step === "manual-check" && state === "current",
  );
  if (!atCheck) return null;
  return (
    <button
      type="button"
      title="See what this build changed and what to check"
      onClick={() => onReview(row.key, row.label)}
      className={`${LBL} flex-none cursor-pointer border border-edge px-1.5 py-0.5 text-ink-muted transition-colors hover:border-accent hover:text-accent focus:border-accent focus:outline-none`}
    >
      Review
    </button>
  );
}
