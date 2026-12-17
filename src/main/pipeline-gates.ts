export const SPEC_GATE = "Spec";
export const PLAN_GATE = "Plan";
export const MANUAL_CHECK_GATE = "Manual check";
export const APPROVE = "Approve";

export const GATE_OPTIONS: Record<string, readonly string[]> = {
  [SPEC_GATE]: [APPROVE, "Review in browser"],
  [PLAN_GATE]: [APPROVE, "Review in browser"],
  [MANUAL_CHECK_GATE]: ["Checked, merge", "Merge, check later"],
};
