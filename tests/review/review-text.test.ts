import { describe, expect, it } from "vitest";
import {
  reviewHeadline,
  reviewSubline,
} from "../../src/renderer/review/review-text";
import type { Review } from "../../src/shared/review";

const makeReview = (over: Partial<Review> = {}): Review => ({
  branch: "feature/x",
  folder: "D:/app/.worktrees/x",
  changed: [{ id: "src/a.ts", status: "modified" }],
  changedTests: 0,
  affectedTotal: 9,
  unreadTotal: 4,
  unread: [],
  hubs: [],
  edges: [],
  checks: "",
  noReads: false,
  noIndex: false,
  ...over,
});

describe("reviewHeadline", () => {
  it("says nothing to review when no file or test changed", () => {
    expect(
      reviewHeadline(
        makeReview({
          changed: [],
          changedTests: 0,
          noIndex: true,
          noReads: true,
          affectedTotal: 0,
        }),
      ),
    ).toBe("Nothing to review: this work is already in develop.");
  });

  it("reports missing index before affectedTotal or noReads", () => {
    expect(
      reviewHeadline(
        makeReview({
          noIndex: true,
          affectedTotal: 0,
          noReads: true,
        }),
      ),
    ).toBe("No import index, so affected files are unknown.");
  });

  it("reports zero affected files before noReads", () => {
    expect(
      reviewHeadline(
        makeReview({
          affectedTotal: 0,
          unreadTotal: 0,
          noReads: true,
        }),
      ),
    ).toBe("No other file imports what changed.");
  });

  it("reports when no reads were recorded", () => {
    expect(
      reviewHeadline(
        makeReview({
          noReads: true,
          affectedTotal: 9,
          unreadTotal: 9,
        }),
      ),
    ).toBe(
      "No reads were recorded for this build, so every affected file shows as unread.",
    );
  });

  it("reports unread count out of affected total", () => {
    expect(
      reviewHeadline(makeReview({ affectedTotal: 9, unreadTotal: 4 })),
    ).toBe("4 of 9 affected files were not read");
  });

  it("reports when all affected files were read", () => {
    expect(
      reviewHeadline(makeReview({ affectedTotal: 9, unreadTotal: 0 })),
    ).toBe("All 9 affected files were read.");
  });

  it("uses singular phrasing with one affected file", () => {
    expect(
      reviewHeadline(makeReview({ affectedTotal: 1, unreadTotal: 1 })),
    ).toBe("1 of 1 affected file was not read");
    expect(
      reviewHeadline(makeReview({ affectedTotal: 1, unreadTotal: 0 })),
    ).toBe("The 1 affected file was read.");
  });
});

describe("reviewSubline", () => {
  it("lists changed files and test files", () => {
    const changed = Array.from({ length: 11 }, (_, i) => ({
      id: `src/f${i}.ts`,
      status: "modified" as const,
    }));
    expect(reviewSubline(makeReview({ changed, changedTests: 10 }))).toBe(
      "11 files changed on feature/x, plus 10 test files",
    );
  });

  it("omits tests when none changed", () => {
    expect(reviewSubline(makeReview({ changedTests: 0 }))).toBe(
      "1 file changed on feature/x",
    );
  });

  it("lists only test files when no source files changed", () => {
    expect(reviewSubline(makeReview({ changed: [], changedTests: 1 }))).toBe(
      "1 test file changed on feature/x",
    );
  });
});
