// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import CodeLines from "../../src/renderer/git/CodeLines";
import type { DiffLine } from "../../src/renderer/git/parse-diff";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function render(el: React.ReactElement): HTMLElement {
  const host = document.createElement("div");
  act(() => createRoot(host).render(el));
  return host;
}

describe("CodeLines", () => {
  it("renders one row per diff line with numbers and wrapping text cells", () => {
    const diff: DiffLine[] = [
      { kind: "hunk", text: "@@ -1 +1 @@" },
      { kind: "del", text: "a", oldNo: 1 },
      { kind: "add", text: "b", newNo: 1 },
    ];
    const host = render(<CodeLines diff={diff} />);
    expect(host.querySelectorAll("[data-row]")).toHaveLength(3);
    const del = host.querySelector('[data-row="del"]')!;
    expect(del.children[0].textContent).toBe("1");
    expect(del.children[2].textContent).toBe("-a");
    expect(del.children[2].className).toContain("whitespace-pre-wrap");
    expect(host.querySelector('[data-row="hunk"]')!.className).toContain(
      "col-span-full",
    );
  });

  it("numbers plain code from startLine", () => {
    const host = render(<CodeLines code={"x\ny\n"} startLine={7} />);
    const rows = host.querySelectorAll('[data-row="code"]');
    expect(rows).toHaveLength(2);
    expect(rows[1].children[0].textContent).toBe("8");
  });

  it("caps plain code and strips carriage returns", () => {
    const code = Array.from({ length: 2500 }, () => "x\r").join("\n");
    const host = render(<CodeLines code={code} />);
    expect(host.querySelectorAll('[data-row="code"]')).toHaveLength(2000);
    expect(host.querySelector('[data-row="truncated"]')).not.toBeNull();
    expect(
      host.querySelector('[data-row="code"]')?.children[1].textContent,
    ).toBe("x");
  });

  it("hides every gutter cell from assistive tech", () => {
    const diff: DiffLine[] = [
      { kind: "del", text: "a", oldNo: 1 },
      { kind: "add", text: "b", newNo: 1 },
    ];
    const host = render(<CodeLines diff={diff} />);
    for (const row of host.querySelectorAll(
      '[data-row="del"],[data-row="add"]',
    )) {
      expect(row.children[0].getAttribute("aria-hidden")).toBe("true");
      expect(row.children[1].getAttribute("aria-hidden")).toBe("true");
    }
  });

  it("caps a long diff at 2000 rows plus a truncated row", () => {
    const diff: DiffLine[] = Array.from({ length: 2500 }, (_, i) => ({
      kind: "ctx",
      text: "l",
      oldNo: i + 1,
      newNo: i + 1,
    }));
    const host = render(<CodeLines diff={diff} />);
    expect(host.querySelectorAll('[data-row="ctx"]')).toHaveLength(2000);
    expect(host.querySelector('[data-row="truncated"]')!.textContent).toBe(
      "diff truncated",
    );
  });
});
