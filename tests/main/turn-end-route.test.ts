import { describe, it, expect } from "vitest";
import { routeTurnEnd } from "../../src/main/turn-end-route";

describe("routeTurnEnd", () => {
  it("routes nothing without a message", () => {
    expect(routeTurnEnd({}, false)).toEqual({
      finish: null,
      closesMergedTabs: false,
    });
  });
  it("sends a waiting turn as a background finish", () => {
    expect(
      routeTurnEnd({ message: "x", awaitingBackground: true }, false),
    ).toEqual({ finish: "background", closesMergedTabs: false });
  });
  it("drops a waiting peer's turn", () => {
    expect(
      routeTurnEnd({ message: "x", awaitingBackground: true }, true),
    ).toEqual({ finish: null, closesMergedTabs: false });
  });
  it("finishes a peer's ended turn", () => {
    expect(routeTurnEnd({ message: "x", ended: "finished" }, true)).toEqual({
      finish: "finished",
      closesMergedTabs: true,
    });
  });
  it("closes merged tabs on a question", () => {
    expect(routeTurnEnd({ message: "x", ended: "question" }, false)).toEqual({
      finish: "question",
      closesMergedTabs: true,
    });
  });
  it("leaves merged tabs alone on a failure", () => {
    expect(routeTurnEnd({ message: "x", ended: "failed" }, false)).toEqual({
      finish: "failed",
      closesMergedTabs: false,
    });
  });
});
