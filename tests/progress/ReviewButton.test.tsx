// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ProgressChips from "../../src/renderer/progress/ProgressChips";
import ProgressFlow from "../../src/renderer/progress/ProgressFlow";
import { progressRows } from "../../src/renderer/progress/progress-rows";
import type { Pipeline, PipelineStep } from "../../src/shared/types";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
  });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const pipeline = (sessionKey: string, step: PipelineStep): Pipeline => ({
  workspaceId: "repo",
  sessionKey,
  sessionId: sessionKey,
  step,
  from: "spec",
  ts: 1,
});
const rows = progressRows(
  ["main", "building", "checking", "merging"].map((label, i) => ({
    workspaceId: "repo",
    key: `repo#${i}`,
    label,
    kind: "idle" as const,
  })),
  [
    pipeline("repo#1", "build"),
    pipeline("repo#2", "manual-check"),
    pipeline("repo#3", "merge"),
  ],
);

describe.each([
  ["ProgressChips", ProgressChips],
  ["ProgressFlow", ProgressFlow],
])("Review button in %s", (_name, View) => {
  it("shows only on the row at the manual check and names its tab", () => {
    const onReview = vi.fn();
    act(() => root.render(<View rows={rows} onReview={onReview} />));
    const buttons = [
      ...container.querySelectorAll('[data-testid="progress-row"]'),
    ].map((row) => row.querySelector("button"));
    expect(buttons.map((b) => b?.textContent)).toEqual([
      undefined,
      undefined,
      "Review",
      undefined,
    ]);
    act(() => buttons[2]!.click());
    expect(onReview.mock.calls).toEqual([["repo#2", "checking"]]);
  });
});
