// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import ProposedSection from "../../src/renderer/todos/ProposedSection";
import type { TodoProposal } from "../../src/shared/types";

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

const PROPOSAL: TodoProposal = {
  id: "p1",
  workspaceId: "ws-jarvis",
  workspace: "JARVIS",
  tab: "main",
  text: "Show closed tabs in Fleet view",
  proposedAt: 0,
};

const render = (
  props: Partial<React.ComponentProps<typeof ProposedSection>> = {},
) => {
  const onAnswer = vi.fn();
  const onFold = vi.fn();
  act(() =>
    root.render(
      <ProposedSection
        proposals={[PROPOSAL]}
        folded={false}
        onFold={onFold}
        errors={{}}
        busy={new Set()}
        onAnswer={onAnswer}
        {...props}
      />,
    ),
  );
  return { onAnswer, onFold };
};
const $ = (sel: string) => container.querySelector(sel) as HTMLButtonElement;

describe("ProposedSection", () => {
  it("renders nothing for an empty list", () => {
    render({ proposals: [] });
    expect(container.innerHTML).toBe("");
  });

  it("shows the header with the count and a card with its source and text", () => {
    render();
    expect(container.textContent).toContain("PROPOSED");
    expect(container.textContent).toContain("1");
    expect(container.textContent).toContain("JARVIS · main");
    expect(container.textContent).toContain("Show closed tabs in Fleet view");
  });

  it("shows the title above the full text", () => {
    render({ proposals: [{ ...PROPOSAL, title: "Closed tabs" }] });
    expect($('[data-testid="proposal-title"]').textContent).toBe("Closed tabs");
    expect(container.textContent).toContain("Show closed tabs in Fleet view");
  });

  it("has no title element for a proposal without a title", () => {
    render();
    expect($('[data-testid="proposal-title"]')).toBeNull();
  });

  it("Add answers yes", () => {
    const { onAnswer } = render();
    act(() => $('[data-testid="proposal-add"]').click());
    expect(onAnswer).toHaveBeenCalledWith("p1", true);
  });

  it("Reject answers no", () => {
    const { onAnswer } = render();
    act(() => $('[data-testid="proposal-reject"]').click());
    expect(onAnswer).toHaveBeenCalledWith("p1", false);
  });

  it("disables both buttons while the answer is in flight", () => {
    render({ busy: new Set(["p1"]) });
    expect($('[data-testid="proposal-add"]').disabled).toBe(true);
    expect($('[data-testid="proposal-reject"]').disabled).toBe(true);
  });

  it("shows the error for its card", () => {
    render({ errors: { p1: "duplicate: already on the list" } });
    expect(container.textContent).toContain("duplicate: already on the list");
  });

  it("folded hides the cards and the header folds it", () => {
    const { onFold } = render({ folded: true });
    expect($('[data-testid="proposal-add"]')).toBeNull();
    expect(container.textContent).not.toContain("Show closed tabs");
    act(() => (container.querySelector("button") as HTMLElement).click());
    expect(onFold).toHaveBeenCalledTimes(1);
  });

  it("shows a labelled proposal as points without the chart", () => {
    render({
      proposals: [{ ...PROPOSAL, text: "Today it waits. Change: go." }],
    });
    const points = [
      ...container.querySelectorAll('[data-testid="task-point"]'),
    ];
    expect(points.map((el) => el.textContent)).toEqual(["it waits.", "go."]);
    expect(container.querySelector('[data-testid="task-chart"]')).toBeNull();
  });
});
