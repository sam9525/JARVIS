// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import SizeMark from "../../src/renderer/todos/SizeMark";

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

describe("SizeMark", () => {
  it.each([
    ["low", 1, "Size: low"],
    ["mid", 2, "Size: mid"],
    ["hard", 3, "Size: hard"],
    [null, 0, "No size yet"],
  ] as const)(
    "draws %s as %i filled bars and no word",
    (size, filled, label) => {
      act(() => root.render(<SizeMark size={size} />));
      const mark = container.querySelector('[role="img"]')!;
      expect(mark.children).toHaveLength(3);
      expect(mark.querySelectorAll(".bg-accent")).toHaveLength(filled);
      expect(mark.querySelectorAll(".border-ink-dim")).toHaveLength(
        size ? 0 : 3,
      );
      expect(
        [...mark.children].filter((bar) =>
          bar.classList.contains("border-accent/55"),
        ),
      ).toHaveLength(size ? 3 - filled : 0);
      expect(mark.getAttribute("aria-label")).toBe(label);
      expect(mark.getAttribute("title")).toBe(label);
      expect(mark.textContent).toBe("");
    },
  );
});
