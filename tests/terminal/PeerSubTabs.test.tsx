// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import PeerSubTabs from "../../src/renderer/terminal/PeerSubTabs";
import type { SessionTab } from "../../src/renderer/terminal/session-tabs";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const peer = (
  key: string,
  label: string,
  extra: Partial<SessionTab> = {},
): SessionTab => ({
  key,
  label,
  kind: "idle",
  workspaceId: "w",
  parent: "w#a",
  ...extra,
});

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

const render = (props: {
  peers: SessionTab[];
  value?: string;
  closable?: boolean;
}) => {
  const onSelect = vi.fn<(key: string) => void>();
  const onClose = vi.fn<(key: string) => void>();
  act(() => {
    root.render(
      <PeerSubTabs
        value="w#a"
        onSelect={onSelect}
        onClose={props.closable === false ? undefined : onClose}
        {...props}
      />,
    );
  });
  return { onSelect, onClose };
};

const sub = (k: string) =>
  container.querySelector<HTMLElement>(`[data-sub="${k}"]`)!;
const text = (k: string) => sub(k).textContent;

describe("PeerSubTabs", () => {
  it("renders nothing without peers", () => {
    render({ peers: [] });
    expect(container.innerHTML).toBe("");
  });

  it("draws one sub-tab per peer with its name, agent chip and state word", () => {
    render({
      peers: [
        peer("w#a-p1", "review-codex", { kind: "working", agent: "codex" }),
        peer("w#a-p2", "review-agy", { kind: "blocked", agent: "antigravity" }),
        peer("w#a-p3", "review-claude", { kind: "idle", done: true }),
      ],
    });
    expect(text("w#a-p1")).toContain("review-codex");
    expect(text("w#a-p1")).toContain("· working");
    expect(
      container.querySelector('[data-sub="w#a-p1"] [data-testid="codex-mark"]'),
    ).not.toBeNull();
    expect(text("w#a-p2")).toContain("· asking");
    expect(text("w#a-p3")).toContain("· done");
    expect(
      container.querySelector('[data-sub="w#a-p3"] [data-testid="codex-mark"]'),
    ).toBeNull();
  });

  it("words a crashed peer failed and an unfinished idle one idle", () => {
    render({
      peers: [
        peer("w#a-p1", "x", { kind: "crashed" }),
        peer("w#a-p2", "y", { kind: "idle" }),
      ],
    });
    expect(text("w#a-p1")).toContain("· failed");
    expect(text("w#a-p2")).toContain("· idle");
    expect(sub("w#a-p1").querySelector("[title]")!.getAttribute("title")).toBe(
      "failed",
    );
  });

  it("says usage limit and shows the reset on hover", () => {
    render({
      peers: [
        peer("w#a-p1", "x", {
          kind: "crashed",
          error: "usage_limit: 4:32 PM",
        }),
      ],
    });
    expect(text("w#a-p1")).toContain("· usage limit");
    expect(sub("w#a-p1").querySelector("[title]")!.getAttribute("title")).toBe(
      "Usage limit reached · resets 4:32 PM",
    );
  });

  it("updates when only the error changes", () => {
    render({
      peers: [peer("w#a-p1", "x", { kind: "crashed", error: "boom" })],
    });
    expect(text("w#a-p1")).toContain("· failed");
    render({
      peers: [peer("w#a-p1", "x", { kind: "crashed", error: "usage_limit" })],
    });
    expect(text("w#a-p1")).toContain("· usage limit");
  });

  it("fills the selected peer and none while the parent is selected", () => {
    const peers = [peer("w#a-p1", "x"), peer("w#a-p2", "y")];
    render({ peers, value: "w#a-p2" });
    expect(sub("w#a-p2").closest('[data-on="1"]')).not.toBeNull();
    expect(sub("w#a-p1").closest('[data-on="1"]')).toBeNull();
    render({ peers, value: "w#a" });
    expect(container.querySelector('[data-on="1"]')).toBeNull();
  });

  it("selects and closes a peer", () => {
    const props = render({ peers: [peer("w#a-p1", "x")] });
    act(() => sub("w#a-p1").click());
    expect(props.onSelect).toHaveBeenCalledWith("w#a-p1");
    props.onSelect.mockClear();
    act(() => container.querySelector<HTMLElement>("[data-close]")!.click());
    expect(props.onClose).toHaveBeenCalledWith("w#a-p1");
    expect(props.onSelect).not.toHaveBeenCalled();
  });

  it("turns an unselected asking peer's label amber", () => {
    render({
      peers: [peer("w#a-p1", "x", { kind: "asking" })],
      value: "w#a",
    });
    expect(sub("w#a-p1").className).toContain("text-warm");
  });
  it("draws no close control without onClose", () => {
    render({ peers: [peer("w#a-p1", "x")], closable: false });
    expect(container.querySelector("[data-close]")).toBeNull();
  });

  it("keeps the state word and close mark from shrinking", () => {
    render({ peers: [peer("w#a-p1", "x", { kind: "working" })] });
    const stateWord = [...sub("w#a-p1").querySelectorAll("span")].find((s) =>
      s.textContent?.startsWith("· "),
    );
    expect(stateWord?.className).toContain("flex-none");
    expect(
      container.querySelector<HTMLElement>("[data-close]")!.className,
    ).toContain("flex-none");
  });

  it("sizes its row to the strip buttons, with no fixed height", () => {
    render({ peers: [peer("w#a-r", "r")] });
    const row = container.firstElementChild as HTMLElement;
    expect(row.className).not.toMatch(/(^|\s)h-/);
  });
});
