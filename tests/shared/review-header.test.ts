import { describe, expect, it } from "vitest";
import { isRecommendedLabel } from "../../src/shared/review-header";

describe("isRecommendedLabel", () => {
  it.each(["A (Recommended)", "a (recommended)"])(
    "returns true for %j",
    (label) => {
      expect(isRecommendedLabel(label)).toBe(true);
    },
  );

  it("returns false for Fix none", () => {
    expect(isRecommendedLabel("Fix none")).toBe(false);
  });
});
