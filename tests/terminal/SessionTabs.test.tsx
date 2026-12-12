// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import SessionTabs from "../../src/renderer/terminal/SessionTabs";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

type Tab = React.ComponentProps<typeof SessionTabs>["tabs"][number];

const tab = (key: string, label: string, extra: Partial<Tab> = {}): Tab => ({
  key,
  label,
  kind: "idle",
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

const render = (props: Partial<React.ComponentProps<typeof SessionTabs>>) => {
  const all = {
    tabs: [tab("w", "main")],
    value: "w",
    onSelect: vi.fn(),
    ...props,
  };
  act(() => {
    root.render(<SessionTabs {...all} />);
  });
  return all;
};

const tabButtons = () =>
  Array.from(container.querySelectorAll<HTMLElement>("[data-tab]"));
const newButton = () =>
  container.querySelector<HTMLElement>('[data-testid="session-new"]');
const closeControl = (key: string) =>
  container.querySelector<HTMLElement>(`[data-close="${key}"]`);

describe("SessionTabs", () => {
  it("draws no top-level tab for a peer", () => {
    render({
      tabs: [
        tab("w", "main"),
        tab("w#a", "a"),
        tab("w#a-p", "p", { parent: "w#a" }),
      ],
      value: "w",
    });
    expect(container.querySelector('[data-tab="w#a-p"]')).toBeNull();
    expect(tabButtons().length).toBe(2);
  });

  it("shows one dot per peer on its parent, coloured by the peer's status", () => {
    render({
      tabs: [
        tab("w", "main"),
        tab("w#x", "x"),
        tab("w#p1", "p1", { parent: "w", kind: "working" }),
        tab("w#p2", "p2", { parent: "w", kind: "asking" }),
      ],
      value: "w",
    });
    const dots = container.querySelectorAll(
      '[data-tab="w"] [data-testid="peer-dot"]',
    );
    expect(dots.length).toBe(2);
    expect(dots[1].className).toContain("text-warm");
  });

  it("selects the parent in the strip while one of its peers is shown", () => {
    render({
      tabs: [
        tab("w", "main"),
        tab("w#a", "a"),
        tab("w#a-p", "p", { parent: "w#a" }),
      ],
      value: "w#a-p",
    });
    expect(
      container.querySelector('button[data-on="1"] [data-tab="w#a"]'),
    ).not.toBeNull();
  });

  it("returns to the parent when its tab is clicked while a peer is shown", () => {
    const onSelect = vi.fn();
    render({
      tabs: [
        tab("w", "main"),
        tab("w#a", "a"),
        tab("w#a-p", "p", { parent: "w#a" }),
      ],
      value: "w#a-p",
      onSelect,
    });
    act(() =>
      container
        .querySelector<HTMLElement>('[data-tab="w#a"]')
        ?.closest("button")
        ?.click(),
    );
    expect(onSelect).toHaveBeenCalledWith("w#a");
  });

  it("names the peer and its state on each peer dot", () => {
    render({
      tabs: [
        tab("w", "main"),
        tab("w#x", "x"),
        tab("w#p", "review-codex", { parent: "w", kind: "working" }),
      ],
      value: "w",
    });
    expect(
      container
        .querySelector('[data-testid="peer-dot"]')
        ?.getAttribute("title"),
    ).toBe("review-codex · working");
  });

  it("turns a parent amber when a hidden peer is asking", () => {
    render({
      tabs: [
        tab("w", "main"),
        tab("w#a", "a"),
        tab("w#a-p", "p", { parent: "w#a", kind: "asking" }),
      ],
      value: "w",
    });
    expect(container.querySelector('[data-tab="w#a"]')!.className).toContain(
      "text-warm",
    );
  });

  it("counts only top-level tabs: two tabs plus a peer still spell the state", () => {
    render({
      tabs: [
        tab("w", "main", { kind: "working" }),
        tab("w#a", "a"),
        tab("w#a-p", "p", { parent: "w#a" }),
      ],
      value: "w",
    });
    expect(container.textContent).toContain("· working");
  });

  it("shows the lone-session dot when the only other tab is a peer", () => {
    render({
      tabs: [tab("w", "main"), tab("w#p", "p", { parent: "w" })],
      value: "w",
    });
    expect(container.querySelector("[data-tab]")).toBeNull();
  });

  it("renders the labels in order", () => {
    render({
      tabs: [tab("w", "main"), tab("w#1", "1"), tab("w#2", "2")],
    });
    expect(tabButtons().map((b) => b.dataset.label)).toEqual([
      "main",
      "1",
      "2",
    ]);
  });

  it("shows + with one tab", () => {
    render({ tabs: [tab("w", "main")], onNew: vi.fn() });
    expect(newButton()).not.toBeNull();
  });

  it.each([4, 8])("shows + with %i tabs", (count) => {
    render({
      tabs: Array.from({ length: count }, (_, i) =>
        tab(i ? `w#${i}` : "w", i ? String(i) : "main"),
      ),
      onNew: vi.fn(),
    });
    expect(newButton()).not.toBeNull();
  });

  it("8 tabs keep the status dot", () => {
    render({
      tabs: Array.from({ length: 8 }, (_, i) =>
        tab(i ? `w#${i}` : "w", i ? String(i) : "main"),
      ),
      onNew: vi.fn(),
    });
    expect(
      container.querySelectorAll('[data-testid="session-dot"]'),
    ).toHaveLength(8);
  });

  it("offers no + without onNew", () => {
    render({ tabs: [tab("w", "main")] });
    expect(newButton()).toBeNull();
  });

  it("calls onNew from +", () => {
    const { onNew } = render({ tabs: [tab("w", "main")], onNew: vi.fn() });
    act(() => newButton()?.click());
    expect(onNew).toHaveBeenCalledTimes(1);
  });

  it("keeps + and the close mark from shrinking", () => {
    render({
      tabs: [tab("w", "main", { main: true }), tab("w#1", "1")],
      onNew: vi.fn(),
      onClose: vi.fn(),
    });
    expect(newButton()?.className).toContain("flex-none");
    expect(closeControl("w#1")?.className).toContain("flex-none");
  });

  it("selects a tab by its key", () => {
    const { onSelect } = render({ tabs: [tab("w", "main"), tab("w#1", "1")] });
    act(() => tabButtons()[1].click());
    expect(onSelect).toHaveBeenCalledWith("w#1");
  });

  it("closes a non-main tab without selecting it, and offers no close on main", () => {
    const onClose = vi.fn();
    const { onSelect } = render({
      tabs: [tab("w", "main", { main: true }), tab("w#1", "1")],
      onClose,
    });
    expect(closeControl("w")).toBeNull();
    act(() => closeControl("w#1")?.click());
    expect(onClose).toHaveBeenCalledWith("w#1");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("offers no close on the main agent tab either", () => {
    render({
      tabs: [tab("self", "MAIN AGENT", { main: true }), tab("s#1", "SCRATCH")],
      value: "self",
      onClose: vi.fn(),
    });
    expect(closeControl("self")).toBeNull();
    expect(closeControl("s#1")).not.toBeNull();
  });

  it("shows no tabs for a lone session, only its status dot", () => {
    render({ tabs: [tab("w", "main", { kind: "working" })], onNew: vi.fn() });
    expect(tabButtons()).toHaveLength(0);
    expect(
      container.querySelectorAll('[data-testid="session-dot"]'),
    ).toHaveLength(1);
    expect(newButton()).not.toBeNull();
  });

  it("spells out the state with two tabs and drops it with three", () => {
    render({ tabs: [tab("w", "main", { kind: "working" }), tab("w#1", "1")] });
    expect(container.textContent).toContain("· working");
    render({
      tabs: [
        tab("w", "main", { kind: "working" }),
        tab("w#1", "1"),
        tab("w#2", "2"),
      ],
    });
    expect(container.textContent).not.toContain("· working");
  });

  it("marks a tab opened while selected as new until another is selected", () => {
    render({ tabs: [tab("w", "main")], value: "w" });
    render({ tabs: [tab("w", "main"), tab("w#1", "1")], value: "w#1" });
    expect(container.textContent).toContain("· new");
    render({ tabs: [tab("w", "main"), tab("w#1", "1")], value: "w" });
    render({ tabs: [tab("w", "main"), tab("w#1", "1")], value: "w#1" });
    expect(container.textContent).not.toContain("· new");
  });

  it("marks nothing new on the first render", () => {
    render({ tabs: [tab("w", "main"), tab("w#1", "1")], value: "w#1" });
    expect(container.textContent).not.toContain("· new");
  });

  it("colours an unselected asking tab warm", () => {
    render({
      tabs: [tab("w", "main"), tab("w#1", "1", { kind: "asking" })],
      value: "w",
    });
    expect(tabButtons()[1].className).toContain("text-warm");
    expect(tabButtons()[0].className).not.toContain("text-warm");
  });

  it("drops hints when tabs get narrow", () => {
    render({
      tabs: [
        tab("w", "main"),
        tab("w#1", "1", { hint: "worktree" }),
        tab("w#2", "2"),
        tab("w#3", "3"),
      ],
    });
    expect(container.textContent).not.toContain("worktree");
  });

  it("shows a status dot per tab and a tab's hint", () => {
    render({
      tabs: [
        tab("w", "main", { kind: "working" }),
        tab("w#1", "1", { hint: "shared folder" }),
      ],
    });
    expect(
      container.querySelectorAll('[data-testid="session-dot"]'),
    ).toHaveLength(2);
    expect(container.textContent).toContain("shared folder");
  });
});

describe("SessionTabs double click", () => {
  const main = tab("w", "main");
  const peerOfMain = tab("w#r", "r", { parent: "w" });
  const other = tab("w#b", "b");
  const HINT = "Double-click: back to this tab's session";
  const dbl = (el: Element | null) =>
    act(() => {
      el?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
  const back = () =>
    container.querySelector<HTMLElement>('[data-testid="session-back"]');

  it("returns from a peer by the lone dot", () => {
    const onSelect = vi.fn();
    render({ tabs: [main, peerOfMain], value: "w#r", onSelect });
    expect(back()?.title).toBe(HINT);
    dbl(back());
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith("w");
  });

  it("returns from a peer by the parent tab's label", () => {
    const onSelect = vi.fn();
    render({ tabs: [main, peerOfMain, other], value: "w#r", onSelect });
    const label = container.querySelector<HTMLElement>('[data-tab="w"]');
    dbl(label);
    expect(onSelect).toHaveBeenLastCalledWith("w");
    expect(label?.title).toBe(HINT);
    expect(
      container.querySelector<HTMLElement>('[data-tab="w#b"]')?.title,
    ).toBe("");
  });

  it("leaves another tab's click and double click on that tab", () => {
    const onSelect = vi.fn();
    const tabs = [main, peerOfMain, other];
    render({ tabs, value: "w#r", onSelect });
    act(() => tabButtons()[1].click());
    render({ tabs, value: "w#b", onSelect });
    act(() => tabButtons()[1].click());
    dbl(tabButtons()[1]);
    expect(onSelect.mock.calls.length).toBeGreaterThan(0);
    for (const call of onSelect.mock.calls) expect(call[0]).toBe("w#b");
  });

  it("does not double click through the close mark", () => {
    const onSelect = vi.fn();
    render({
      tabs: [main, peerOfMain, other],
      value: "w#r",
      onClose: vi.fn(),
      onSelect,
    });
    dbl(closeControl("w#b"));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("does nothing when no peer is shown", () => {
    const onSelect = vi.fn();
    render({ tabs: [main, peerOfMain], value: "w", onSelect });
    dbl(back());
    expect(onSelect).not.toHaveBeenCalled();
    expect(back()?.getAttribute("title")).toBeNull();
  });

  it("does nothing when minimized", () => {
    const onSelect = vi.fn();
    render({ tabs: [main, peerOfMain], value: "w#r", fit: true, onSelect });
    dbl(back());
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("does nothing on the + button", () => {
    const onSelect = vi.fn();
    render({
      tabs: [main, peerOfMain],
      value: "w#r",
      onNew: vi.fn(),
      onSelect,
    });
    dbl(newButton());
    expect(onSelect).not.toHaveBeenCalled();
  });
});

describe("SessionTabs drag", () => {
  const overflowing = () => {
    const s = container.querySelector<HTMLElement>(
      '[data-testid="segmented-scroller"]',
    )!;
    for (const [k, v] of Object.entries({
      scrollWidth: 600,
      clientWidth: 200,
      scrollLeft: 0,
    }))
      Object.defineProperty(s, k, {
        configurable: true,
        writable: true,
        value: v,
      });
  };
  const fire = (type: string, target: EventTarget, clientX: number) =>
    act(() => {
      target.dispatchEvent(
        new MouseEvent(type, { bubbles: true, clientX, button: 0 }),
      );
    });
  const drag = (from: Element) => {
    fire("pointerdown", from, 100);
    fire("pointermove", window, 80);
    fire("pointerup", window, 80);
  };

  it("a drag from the close mark does not close the tab", () => {
    const onClose = vi.fn();
    render({
      tabs: [tab("w", "main"), tab("w#1", "1"), tab("w#2", "2")],
      onClose,
    });
    overflowing();
    const close = closeControl("w#1")!;
    drag(close);
    act(() => close.click());
    expect(onClose).not.toHaveBeenCalled();
  });

  it("a short press on the close mark still closes the tab", () => {
    const onClose = vi.fn();
    render({
      tabs: [tab("w", "main"), tab("w#1", "1"), tab("w#2", "2")],
      onClose,
    });
    overflowing();
    const close = closeControl("w#1")!;
    fire("pointerdown", close, 100);
    fire("pointermove", window, 98);
    fire("pointerup", window, 98);
    act(() => close.click());
    expect(onClose).toHaveBeenCalledWith("w#1");
  });

  it("a drag on the parent tab does not go back", () => {
    const onSelect = vi.fn();
    render({
      tabs: [
        tab("w", "main"),
        tab("w#a", "a"),
        tab("w#a-p", "p", { parent: "w#a" }),
      ],
      value: "w#a-p",
      onSelect,
    });
    overflowing();
    const label = container.querySelector<HTMLElement>('[data-tab="w#a"]')!;
    drag(label);
    act(() => {
      label.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect(onSelect).not.toHaveBeenCalled();
  });
});

describe("SessionTabs Codex mark", () => {
  const mark = (key: string) =>
    container.querySelector<HTMLElement>(
      `[data-tab="${key}"] [data-testid="codex-mark"]`,
    );

  it("marks a Codex tab right after its label", () => {
    render({
      tabs: [tab("w", "main"), tab("w#1", "1", { agent: "codex" })],
    });
    const m = mark("w#1");
    expect(m?.textContent).toBe("Codex");
    expect(m?.previousElementSibling?.textContent).toBe("1");
    expect(m?.className).toContain("border-ink-dim");
    expect(m?.className).toContain("text-ink-muted");
    expect(m?.className).toContain("tracking-[0.16em]");
    expect(m?.className).not.toContain("bloom");
  });

  it("marks an Antigravity tab with its own word in the same style", () => {
    render({
      tabs: [tab("w", "main"), tab("w#1", "1", { agent: "antigravity" })],
    });
    const m = mark("w#1");
    expect(m?.textContent).toBe("Antigravity");
    expect(m?.previousElementSibling?.textContent).toBe("1");
    expect(m?.className).toContain("border-ink-dim");
    expect(m?.className).toContain("text-ink-muted");
    expect(m?.className).toContain("tracking-[0.16em]");
    expect(mark("w")).toBeNull();
  });

  it("leaves a Claude tab unmarked", () => {
    render({
      tabs: [tab("w", "main"), tab("w#1", "1", { agent: "claude" })],
    });
    expect(mark("w")).toBeNull();
    expect(mark("w#1")).toBeNull();
  });

  it("redraws the mark when a tab's agent changes", () => {
    render({ tabs: [tab("w", "main"), tab("w#1", "1")] });
    expect(mark("w#1")).toBeNull();
    render({ tabs: [tab("w", "main"), tab("w#1", "1", { agent: "codex" })] });
    expect(mark("w#1")).not.toBeNull();
  });
});
