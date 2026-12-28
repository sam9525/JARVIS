import { describe, expect, it } from "vitest";
import {
  isUsageLimit,
  usageLimitError,
  usageLimitReset,
} from "../../src/shared/usage-limit";

describe("usageLimit", () => {
  it("round-trips the reset time", () => {
    expect(usageLimitError("4:32 PM")).toBe("usage_limit: 4:32 PM");
    expect(usageLimitReset("usage_limit: 4:32 PM")).toBe("4:32 PM");
    expect(usageLimitError()).toBe("usage_limit");
    expect(usageLimitReset("usage_limit")).toBeUndefined();
  });

  it.each([
    ["usage_limit", true],
    ["usage_limit: 4:32 PM", true],
    ["usage_limits", false],
    ["rate_limit", false],
    [undefined, false],
  ])("isUsageLimit(%s) is %s", (error, is) =>
    expect(isUsageLimit(error)).toBe(is),
  );
});
