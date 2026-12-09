// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ProgressProjectPicker from "../../src/renderer/progress/ProgressProjectPicker";
import type { Workspace } from "../../src/shared/types";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const ws = (over: Partial<Workspace> = {}): Workspace => ({
  id: "p",
  name: "proj",
  rootPath: "/p",
  kind: "code",
  sourceId: "gitnexus",
  ...over,
});

const a = ws({ id: "a", name: "A" });
const b = ws({ id: "b", name: "B" });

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

const mount = (node: React.ReactElement) => act(() => root.render(node));

const getSelect = (): HTMLSelectElement =>
  container.querySelector(
    '[data-testid="progress-project"]',
  ) as HTMLSelectElement;

describe("ProgressProjectPicker", () => {
  it("lists the projects in order and shows the value", () => {
    mount(
      <ProgressProjectPicker
        projects={[a, b]}
        value="b"
        onChange={() => undefined}
      />,
    );
    const select = getSelect();
    expect(select.tagName).toBe("SELECT");
    expect(select.getAttribute("aria-label")).toBe("Project");
    expect([...select.options].map((o) => o.textContent)).toEqual(["A", "B"]);
    expect(select.value).toBe("b");
  });

  it("reports the chosen id", () => {
    const onChange = vi.fn();
    mount(
      <ProgressProjectPicker projects={[a, b]} value="b" onChange={onChange} />,
    );
    const select = getSelect();
    act(() => {
      select.value = "a";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith("a");
  });

  it("keeps a press from reaching the title bar", () => {
    mount(
      <ProgressProjectPicker
        projects={[a, b]}
        value="b"
        onChange={() => undefined}
      />,
    );
    const parent = container.parentElement;
    if (!parent) throw new Error("expected container parent");
    const onPointerDown = vi.fn();
    parent.addEventListener("pointerdown", onPointerDown);
    try {
      const select = getSelect();
      act(() => {
        select.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      });
      expect(onPointerDown).not.toHaveBeenCalled();
    } finally {
      parent.removeEventListener("pointerdown", onPointerDown);
    }
  });

  it("shrinks and truncates instead of overflowing", () => {
    mount(
      <ProgressProjectPicker
        projects={[a, b]}
        value="b"
        onChange={() => undefined}
      />,
    );
    const select = getSelect();
    expect(select.className).toContain("min-w-0");
    expect(select.className).toContain("max-w-[140px]");
    expect(select.className).toContain("truncate");
  });
});
