// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { markRenderedLine } from "../../src/renderer/preview/line-mark";

const HTML =
  '<h1 data-line="1">T</h1>' +
  '<ul data-line="3"><li data-line="3">a</li><li data-line="5">b</li></ul>' +
  '<table data-line="7" data-row-line="7"><thead><tr><th>h</th></tr></thead>' +
  "<tbody><tr><td>r1</td></tr><tr><td>r2</td></tr></tbody></table>" +
  '<pre data-line="12" data-code-line="13"><code>a &lt; b\n\nlast\n</code></pre>' +
  '<table data-line="18"><tbody><tr><td>raw</td></tr></tbody></table>';

function makeRoot(html = HTML): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root;
}

describe("markRenderedLine", () => {
  it("marks a heading, also from the blank line after it", () => {
    const root = makeRoot();
    const h1 = root.querySelector("h1");
    for (const line of [1, 2]) {
      const marked = markRenderedLine(root, line);
      expect(marked).toBe(h1);
      expect(marked?.classList.contains("line-target")).toBe(true);
    }
  });

  it("marks the list item that holds the line", () => {
    const root = makeRoot();
    const items = root.querySelectorAll("li");
    const first = markRenderedLine(root, 4);
    expect(first).toBe(items[0]);
    expect(first?.classList.contains("line-target")).toBe(true);

    const second = markRenderedLine(root, 5);
    expect(second).toBe(items[1]);
    expect(second?.classList.contains("line-target")).toBe(true);
  });

  it("marks one table row", () => {
    const root = makeRoot();
    const rows = root.querySelector("table")!.rows;
    const cases: [number, HTMLTableRowElement][] = [
      [7, rows[0]],
      [9, rows[1]],
      [10, rows[2]],
    ];
    for (const [line, row] of cases) {
      const marked = markRenderedLine(root, line);
      expect(marked).toBe(row);
      expect(marked?.classList.contains("line-target")).toBe(true);
    }
  });

  it("marks the whole table for its dashed line and the line after it", () => {
    const root = makeRoot();
    const table = root.querySelectorAll("table")[0];
    for (const line of [8, 11]) {
      const marked = markRenderedLine(root, line);
      expect(marked).toBe(table);
      expect(marked?.classList.contains("line-target")).toBe(true);
    }
  });

  it("marks one code line", () => {
    const root = makeRoot();
    const first = markRenderedLine(root, 13);
    expect(first?.tagName).toBe("SPAN");
    expect(first?.textContent).toBe("a < b\n");
    expect(first?.classList.contains("line-target")).toBe(true);

    const last = markRenderedLine(root, 15);
    expect(last?.tagName).toBe("SPAN");
    expect(last?.textContent).toBe("last\n");
    expect(last?.classList.contains("line-target")).toBe(true);
  });

  it("marks an empty code line", () => {
    const root = makeRoot();
    const marked = markRenderedLine(root, 14);
    expect(marked?.tagName).toBe("SPAN");
    expect(marked?.textContent).toBe("\n");
    expect(marked?.classList.contains("line-target")).toBe(true);
  });

  it("marks the whole block for a fence", () => {
    const root = makeRoot();
    const pre = root.querySelector("pre");
    for (const line of [12, 16]) {
      const marked = markRenderedLine(root, line);
      expect(marked).toBe(pre);
      expect(marked?.classList.contains("line-target")).toBe(true);
    }
  });

  it("marks a raw html table whole", () => {
    const root = makeRoot();
    const rawTable = root.querySelectorAll("table")[1];
    const marked = markRenderedLine(root, 19);
    expect(marked).toBe(rawTable);
    expect(marked?.classList.contains("line-target")).toBe(true);
  });

  it("returns null before the first block", () => {
    const root = makeRoot();
    expect(markRenderedLine(root, 0)).toBeNull();
    expect(root.querySelector(".line-target")).toBeNull();
  });

  it("moves the mark and restores the code", () => {
    const root = makeRoot();
    markRenderedLine(root, 13);
    markRenderedLine(root, 1);

    expect(root.querySelectorAll(".line-target")).toHaveLength(1);
    const code = root.querySelector("pre > code")!;
    expect(code.querySelector("span")).toBeNull();
    expect(code.textContent).toBe("a < b\n\nlast\n");
    expect(code.childNodes).toHaveLength(1);
  });
});
