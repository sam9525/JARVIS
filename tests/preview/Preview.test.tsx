// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import Preview from "../../src/renderer/preview/Preview";
import { renderMermaidBlocks } from "../../src/renderer/preview/mermaid-blocks";
import type { Workspace } from "../../src/shared/types";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("../../src/renderer/preview/code-highlight", async (orig) => ({
  ...(await orig<typeof import("../../src/renderer/preview/code-highlight")>()),
  highlightCode: async (code: string, path: string, changes: any) => {
    const lines = code
      .split("\n")
      .map((l) => `<span class="line">${l}</span>`)
      .join("\n");
    return `<pre data-path="${path}" data-added="${changes.added.join(",")}">${lines}</pre>`;
  },
}));

vi.mock("../../src/renderer/preview/mermaid-blocks", () => ({
  renderMermaidBlocks: vi.fn(async () => undefined),
}));

const ws: Workspace = {
  id: "w",
  name: "w",
  rootPath: "/tmp/w",
  kind: "code",
  sourceId: "gitnexus",
};

// stable, as App memoizes it: a new function per render would re-read on its own
const resolveLink = () => null;
const noop = () => undefined;

let files: Record<string, string>;
let added: number[];
let root: Root;
let container: HTMLDivElement;
const scrollTo = vi.fn();

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

const show = (nodeId: string, revision: number) =>
  act(() => {
    root.render(
      <Preview
        nodeId={nodeId}
        revision={revision}
        workspace={ws}
        resolveLink={resolveLink}
        onNavigate={noop}
        onClose={noop}
      />,
    );
  });

beforeEach(() => {
  vi.mocked(renderMermaidBlocks)
    .mockReset()
    .mockImplementation(async () => undefined);
  files = { "a.ts": "old text", "b.ts": "other file" };
  added = [];
  (window as any).jarvis = {
    readNote: vi.fn(async (_ws: string, id: string) => files[id] ?? null),
    readFile: vi.fn(async (p: string) => files[p] ?? null),
    lineChanges: vi.fn(async () => ({ added, modified: [], removedAfter: [] })),
  };
  // jsdom has no layout, so it ships no scrollTo
  Element.prototype.scrollTo = scrollTo as any;
  scrollTo.mockClear();
  container = document.createElement("div");
  act(() => {
    root = createRoot(container);
  });
});

afterEach(() => act(() => root.unmount()));

describe("Preview refresh", () => {
  it("re-reads the file and its markers when revision changes", async () => {
    show("a.ts", 0);
    await flush();
    expect(container.textContent).toContain("old text");

    files["a.ts"] = "new text";
    added = [3];
    show("a.ts", 1);
    await flush();
    expect(container.textContent).toContain("new text");
    expect(container.querySelector("pre")?.dataset.added).toBe("3");
  });

  it("keeps the scroll place on a re-read, and resets it for a new file", async () => {
    show("a.ts", 0);
    await flush();
    expect(scrollTo).toHaveBeenCalledTimes(1);

    show("a.ts", 1);
    await flush();
    expect(scrollTo).toHaveBeenCalledTimes(1);

    show("b.ts", 1);
    await flush();
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });
});

describe("Preview note source view", () => {
  const vault: Workspace = { ...ws, kind: "vault", sourceId: "vault" };

  const showNote = (nodeId = "notes/a", onClose = noop) =>
    act(() => {
      root.render(
        <Preview
          nodeId={nodeId}
          revision={0}
          workspace={vault}
          resolveLink={resolveLink}
          onNavigate={noop}
          onClose={onClose}
        />,
      );
    });

  const clickView = (label: string) => {
    const button = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === label,
    );
    act(() => button?.click());
  };

  it("shows a note rendered by default and remembers the toggle across opens", async () => {
    files["notes/a"] = "# Title";
    added = [1];
    showNote();
    await flush();
    expect(container.querySelector("h1")?.textContent).toBe("Title");
    expect(container.querySelector(".code-preview")).toBeNull();

    clickView("Source");
    await flush();
    const pre = container.querySelector(".code-preview pre");
    expect(pre?.textContent).toBe("# Title");
    expect((pre as HTMLElement).dataset.added).toBe("1");
    expect((pre as HTMLElement).dataset.path).toBe("notes/a.md");

    act(() => root.unmount());
    root = createRoot(container);
    showNote();
    await flush();
    expect(container.querySelector(".code-preview pre")).not.toBeNull();

    // leaves the session default at Rendered for any later test
    clickView("Rendered");
    await flush();
  });

  it("runs the mermaid pass on the rendered note", async () => {
    files["notes/a"] = "# Title";
    showNote();
    await flush();
    expect(renderMermaidBlocks).toHaveBeenCalledTimes(1);
    const [el, isStale] = vi.mocked(renderMermaidBlocks).mock.calls[0];
    expect(el).toBe(container.querySelector(".preview-body"));
    expect(typeof isStale).toBe("function");
  });

  it("skips the mermaid pass in the Source view", async () => {
    files["notes/a"] = "# Title";
    showNote();
    await flush();
    const calls = vi.mocked(renderMermaidBlocks).mock.calls.length;
    clickView("Source");
    await flush();
    expect(vi.mocked(renderMermaidBlocks).mock.calls.length).toBe(calls);
    clickView("Rendered");
  });

  it("marks the pass stale when the note changes", async () => {
    files["notes/a"] = "# Title";
    files["notes/b"] = "# Other";
    showNote();
    await flush();
    const isStale = vi.mocked(renderMermaidBlocks).mock.calls[0][1];
    expect(isStale()).toBe(false);
    showNote("notes/b");
    await flush();
    expect(isStale()).toBe(true);
  });

  // mirror the real module: blocks are collected before any await
  const findBlocks = (el: HTMLElement) => {
    const blocks = [...el.querySelectorAll("pre > code.language-mermaid")];
    if (blocks.length === 0) throw new Error("no mermaid block in the note");
    return blocks;
  };
  const drawDiagrams = (blocks: Element[]) =>
    blocks.forEach((code) => {
      const diagram = document.createElement("div");
      diagram.className = "mermaid-diagram";
      code.parentElement?.replaceWith(diagram);
    });

  describe("with a mermaid block", () => {
    beforeEach(() => {
      files["notes/a"] = "# T\n\n```mermaid\nflowchart TD\n  A-->B\n```\n";
    });

    it("keeps a drawn diagram when the preview re-renders", async () => {
      vi.mocked(renderMermaidBlocks).mockImplementation(async (el) =>
        drawDiagrams(findBlocks(el)),
      );
      showNote();
      await flush();
      expect(
        container.querySelector(".preview-body .mermaid-diagram"),
      ).not.toBeNull();
      showNote("notes/a", () => undefined);
      await flush();
      expect(container.querySelector(".mermaid-diagram")).not.toBeNull();
      expect(container.querySelector("code.language-mermaid")).toBeNull();
    });

    it("keeps the block in place while mermaid is still drawing", async () => {
      let resolve: () => void = noop;
      const promise = new Promise<void>((r) => (resolve = r));
      vi.mocked(renderMermaidBlocks).mockImplementation(async (el) => {
        const blocks = findBlocks(el);
        await promise;
        drawDiagrams(blocks);
      });
      showNote();
      await flush();
      showNote("notes/a", () => undefined);
      await flush();
      resolve();
      await flush();
      expect(
        container.querySelector(".preview-body .mermaid-diagram"),
      ).not.toBeNull();
    });

    it("draws the diagram again after Source and back", async () => {
      vi.mocked(renderMermaidBlocks).mockImplementation(async (el) => {
        if (el.querySelector("pre > code.language-mermaid"))
          drawDiagrams(findBlocks(el));
      });
      showNote();
      await flush();
      clickView("Source");
      await flush();
      const calls = vi.mocked(renderMermaidBlocks).mock.calls.length;
      clickView("Rendered");
      await flush();
      const all = vi.mocked(renderMermaidBlocks).mock.calls;
      expect(all.length).toBeGreaterThan(calls);
      expect(all[all.length - 1][0]).toBe(
        container.querySelector(".preview-body"),
      );
      expect(container.querySelector(".mermaid-diagram")).not.toBeNull();
    });
  });
});

describe("Preview of a path", () => {
  const showPath = (path: string, onClose = noop) =>
    act(() => {
      root.render(<Preview path={path} revision={0} onClose={onClose} />);
    });
  const clickView = (label: string) => {
    const button = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === label,
    );
    act(() => button?.click());
  };

  it("reads through readFile and renders markdown without line changes", async () => {
    files["C:/x/rules/git-merge.md"] = "# Merge";
    showPath("C:/x/rules/git-merge.md");
    await flush();
    expect((window as any).jarvis.readFile).toHaveBeenCalledWith(
      "C:/x/rules/git-merge.md",
    );
    expect((window as any).jarvis.readNote).not.toHaveBeenCalled();
    expect((window as any).jarvis.lineChanges).not.toHaveBeenCalled();
    expect(container.querySelector("h1")?.textContent).toBe("Merge");
    clickView("Source");
    await flush();
    expect(container.textContent).toContain("# Merge");
    clickView("Rendered");
    await flush();
  });

  it("shows the full path as a line, and a workspace target shows none", async () => {
    files["C:/x/rules/git-merge.md"] = "# Merge";
    showPath("C:/x/rules/git-merge.md");
    await flush();
    expect(
      container.querySelector('[data-testid="preview-path"]')?.textContent,
    ).toBe("C:/x/rules/git-merge.md");
    show("a.ts", 0);
    await flush();
    expect(container.querySelector('[data-testid="preview-path"]')).toBeNull();
  });

  it("shows a non-markdown path as code", async () => {
    files["C:/x/a.ts"] = "const a = 1;";
    showPath("C:/x/a.ts");
    await flush();
    const pre = container.querySelector(".code-preview pre") as HTMLElement;
    expect(pre.dataset.path).toBe("C:/x/a.ts");
    expect(container.textContent).not.toContain("Rendered");
  });

  it("says so when the file cannot be read", async () => {
    showPath("C:/x/missing.md");
    await flush();
    expect(container.textContent).toContain("file not found");
  });

  it("closes on Escape", async () => {
    const onClose = vi.fn();
    showPath("C:/x/a.ts", onClose);
    await flush();
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(onClose).toHaveBeenCalled();
  });
});

const vaultWs: Workspace = { ...ws, kind: "vault", sourceId: "vault" };

const clickView = (label: string) => {
  const button = [...container.querySelectorAll("button")].find(
    (b) => b.textContent === label,
  );
  act(() => button?.click());
};

const remount = () => {
  act(() => root.unmount());
  root = createRoot(container);
};

const showSpec = (props: { pinned?: boolean; line?: number }, revision = 0) =>
  act(() => {
    root.render(
      <Preview
        nodeId="notes/spec"
        revision={revision}
        workspace={vaultWs}
        resolveLink={resolveLink}
        onNavigate={noop}
        onClose={noop}
        {...props}
      />,
    );
  });

describe("Preview at a line", () => {
  const scrollIntoView = vi.fn();
  const showAt = (line: number, revision = 0) =>
    showSpec({ pinned: true, line }, revision);
  const paragraph = (text: string) =>
    [...container.querySelectorAll(".preview-body p")].find(
      (el) => el.textContent === text,
    );
  const sourceLine = (n: number) =>
    container.querySelectorAll(".code-preview .line")[n - 1];
  const marked = () => [...container.querySelectorAll(".line-target")];
  const pendingDiagrams = () => {
    let resolve: () => void = noop;
    const promise = new Promise<void>((r) => (resolve = r));
    vi.mocked(renderMermaidBlocks).mockImplementation(() => promise);
    return () => resolve();
  };

  beforeEach(() => {
    files["notes/spec"] = "# One\n\ntwo\n\nthree";
    Element.prototype.scrollIntoView = scrollIntoView as any;
    scrollIntoView.mockClear();
  });

  it("opens rendered, scrolls to the block and marks it", async () => {
    showAt(5);
    await flush();
    expect(container.querySelector(".preview-body")).not.toBeNull();
    const three = paragraph("three");
    expect(three?.classList.contains("line-target")).toBe(true);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(three);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("Source marks the exact line, and Rendered marks the block again", async () => {
    showAt(5);
    await flush();

    clickView("Source");
    await flush();
    expect(marked()).toEqual([sourceLine(5)]);
    expect(scrollIntoView.mock.contexts[1]).toBe(sourceLine(5));

    clickView("Rendered");
    await flush();
    expect(marked()).toEqual([paragraph("three")]);
    expect(scrollIntoView).toHaveBeenCalledTimes(3);
  });

  it("keeps the mark and the scroll place on a re-read", async () => {
    showAt(5);
    await flush();
    files["notes/spec"] = "# Changed\n\ntwo\n\nthree";
    showAt(5, 1);
    await flush();
    expect(container.querySelector("h1")?.textContent).toBe("Changed");
    expect(marked()).toEqual([paragraph("three")]);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("ignores a line past the end", async () => {
    files["notes/spec"] += "\n";
    showAt(6);
    await flush();
    expect(marked()).toEqual([]);
    clickView("Source");
    await flush();
    expect(marked()).toEqual([]);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("scrolls after the diagrams are drawn", async () => {
    const draw = pendingDiagrams();
    showAt(5);
    await flush();
    expect(scrollIntoView).not.toHaveBeenCalled();
    draw();
    await flush();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("a view switch drops a late diagram pass", async () => {
    const draw = pendingDiagrams();
    showAt(5);
    await flush();
    clickView("Source");
    await flush();
    draw();
    await flush();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(sourceLine(5));
  });

  it("scrolls a block taller than the panel to its top", async () => {
    const size = (name: string, value: number) =>
      Object.defineProperty(HTMLElement.prototype, name, {
        configurable: true,
        get: () => value,
      });
    try {
      size("clientHeight", 400);
      size("offsetHeight", 900);
      showAt(5);
      await flush();
      expect(scrollIntoView).toHaveBeenLastCalledWith({ block: "start" });

      remount();
      size("offsetHeight", 100);
      showAt(5);
      await flush();
      expect(scrollIntoView).toHaveBeenLastCalledWith({ block: "center" });
    } finally {
      delete (HTMLElement.prototype as any).clientHeight;
      delete (HTMLElement.prototype as any).offsetHeight;
    }
  });
});

describe("Preview of a pinned document", () => {
  const showPath = (pinned?: boolean) =>
    act(() => {
      root.render(
        <Preview
          path="C:/x/spec.md"
          revision={0}
          onClose={noop}
          pinned={pinned}
        />,
      );
    });
  const rendered = () => container.querySelector(".preview-body");

  beforeEach(() => {
    files["notes/spec"] = "# Spec";
    files["C:/x/spec.md"] = "# Spec";
  });

  it("opens rendered after Source was chosen on a graph note", async () => {
    showSpec({});
    await flush();
    clickView("Source");
    await flush();

    remount();
    showSpec({ pinned: true });
    await flush();
    expect(rendered()).not.toBeNull();

    remount();
    showPath(true);
    await flush();
    expect(rendered()).not.toBeNull();

    // leaves the session default at Rendered for any later test
    remount();
    showSpec({});
    await flush();
    clickView("Rendered");
    await flush();
  });

  it("its toggle does not change what a graph note opens in", async () => {
    showSpec({ pinned: true });
    await flush();
    clickView("Source");
    await flush();
    expect(rendered()).toBeNull();

    remount();
    showSpec({});
    await flush();
    expect(rendered()).not.toBeNull();
  });
});
