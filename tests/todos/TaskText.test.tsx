// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import TaskText from "../../src/renderer/todos/TaskText";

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

const FULL =
  "Today it waits. Change: go now; say so. Decided: no cap. Open choice: a? Open choice: b?";

const render = (props: React.ComponentProps<typeof TaskText>) => {
  act(() => root.render(<TaskText {...props} />));
};

const texts = (sel: string, scope: ParentNode = container) =>
  [...scope.querySelectorAll(sel)].map((el) => el.textContent);

describe("TaskText", () => {
  it("shows one sentence as a paragraph", () => {
    render({ text: "Fix the ring snap" });
    expect(container.querySelector("p")?.textContent).toBe("Fix the ring snap");
    expect(container.querySelector("ul")).toBeNull();
  });

  it("lists the points under their labels", () => {
    render({ text: FULL });
    expect(texts('[data-testid="task-label"]')).toEqual([
      "Today",
      "Change",
      "Decided",
      "Open choices",
    ]);
    expect(texts('[data-testid="task-point"]')).toEqual([
      "it waits.",
      "go now",
      "say so.",
      "no cap.",
      "a?",
      "b?",
    ]);
  });

  it("names one open choice in the singular", () => {
    render({ text: "Fix it. Open choice: a?" });
    expect(texts('[data-testid="task-label"]')).toEqual(["Open choice"]);
  });

  it("marks open choices with a hidden question mark", () => {
    render({ text: FULL });
    const marks = [
      ...container.querySelectorAll('[data-testid="choice-mark"]'),
    ];
    expect(marks).toHaveLength(2);
    for (const mark of marks) {
      expect(mark.textContent).toBe("?");
      expect(mark.getAttribute("aria-hidden")).toBe("true");
    }
  });

  it("draws the chart only when asked", () => {
    render({ text: FULL });
    expect(container.querySelector('[data-testid="task-chart"]')).toBeNull();

    render({ text: FULL, chart: true });
    const chart = container.querySelector(
      '[data-testid="task-chart"]',
    ) as Element;
    expect(chart).not.toBeNull();
    expect(texts('[data-testid="task-label"]', chart)).toEqual([
      "Today",
      "Change",
    ]);
    const decided = [
      ...container.querySelectorAll('[data-testid="task-label"]'),
    ].find((el) => el.textContent === "Decided") as Element;
    expect(decided).toBeDefined();
    expect(chart.contains(decided)).toBe(false);
  });

  it("marks only the Change box with the accent", () => {
    render({ text: FULL, chart: true });
    const boxes = container.querySelectorAll(
      '[data-testid="task-chart"] > .border',
    );
    expect(
      [...boxes].map((b) => b.classList.contains("border-accent")),
    ).toEqual([false, true]);
  });

  it("draws no chart when another part sits between", () => {
    render({
      text: "Today it waits. Decided: no cap. Change: go.",
      chart: true,
    });
    expect(container.querySelector('[data-testid="task-chart"]')).toBeNull();
    expect(texts('[data-testid="task-label"]')).toEqual([
      "Today",
      "Decided",
      "Change",
    ]);
  });

  it("dims labels, marks and boxes of a done task", () => {
    render({ text: FULL, done: true, chart: true });
    const labels = [
      ...container.querySelectorAll('[data-testid="task-label"]'),
    ];
    const marks = [
      ...container.querySelectorAll('[data-testid="choice-mark"]'),
    ];
    expect(labels.length).toBeGreaterThan(0);
    expect(marks.length).toBeGreaterThan(0);
    for (const el of [...labels, ...marks]) {
      expect(el.classList.contains("text-ink-dim")).toBe(true);
    }
    for (const el of container.querySelectorAll("*")) {
      expect(el.classList.contains("text-accent")).toBe(false);
      expect(el.classList.contains("border-accent")).toBe(false);
    }
  });

  it("renders nothing for empty text", () => {
    render({ text: "" });
    expect(container.innerHTML).toBe("");
  });

  it("lets a long path wrap", () => {
    render({ text: FULL });
    const points = [
      ...container.querySelectorAll('[data-testid="task-point"]'),
    ];
    expect(points.length).toBeGreaterThan(0);
    for (const point of points) {
      expect(point.classList.contains("min-w-0")).toBe(true);
      expect(point.classList.contains("break-words")).toBe(true);
    }
  });
});
