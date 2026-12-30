// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { initialize, render } = vi.hoisted(() => ({
  initialize: vi.fn(),
  render: vi.fn(),
}));

vi.mock("mermaid", () => ({ default: { initialize, render } }));

import { renderMermaidBlocks } from "../../src/renderer/preview/mermaid-blocks";

const BLOCK =
  '<pre><code class="language-mermaid">flowchart TD\n A--&gt;B</code></pre>';

function makeRoot(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root;
}

describe("renderMermaidBlocks", () => {
  beforeEach(() => {
    initialize.mockReset();
    render.mockReset();
    render.mockResolvedValue({ svg: "<svg data-x='1'></svg>" });
    vi.spyOn(console, "warn").mockReturnValue(undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does nothing without a mermaid block", async () => {
    const root = makeRoot('<pre><code class="language-ts">x</code></pre>');
    const before = root.innerHTML;
    await renderMermaidBlocks(root, () => false);
    expect(initialize).not.toHaveBeenCalled();
    expect(render).not.toHaveBeenCalled();
    expect(root.innerHTML).toBe(before);
  });

  it("turns a mermaid block into a diagram", async () => {
    const root = makeRoot(BLOCK);
    await renderMermaidBlocks(root, () => false);
    expect(root.querySelector(".mermaid-diagram svg")).not.toBeNull();
    expect(root.querySelector("pre")).toBeNull();
    expect(render).toHaveBeenCalledWith(
      expect.stringMatching(/^mermaid-\d+$/),
      "flowchart TD\n A-->B",
    );
    expect(initialize).toHaveBeenCalledWith(
      expect.objectContaining({
        startOnLoad: false,
        securityLevel: "strict",
        theme: "dark",
        suppressErrorRendering: true,
        flowchart: { useMaxWidth: false },
        sequence: { useMaxWidth: false },
      }),
    );
  });

  it("keeps a failed block as code and removes the temp node", async () => {
    let failedId = "";
    render.mockImplementationOnce(async (id: string) => {
      failedId = id;
      const temp = document.createElement("div");
      temp.id = "d" + id;
      document.body.appendChild(temp);
      throw new Error("parse error");
    });
    const root = makeRoot(BLOCK + BLOCK);
    await renderMermaidBlocks(root, () => false);
    const pres = root.querySelectorAll("pre");
    expect(pres).toHaveLength(1);
    expect(pres[0].textContent).toBe("flowchart TD\n A-->B");
    expect(root.querySelectorAll(".mermaid-diagram")).toHaveLength(1);
    expect(document.getElementById("d" + failedId)).toBeNull();
  });

  it("leaves the block when the note went stale", async () => {
    const root = makeRoot(BLOCK);
    const stale = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    await renderMermaidBlocks(root, stale);
    expect(root.querySelector("pre")).not.toBeNull();
    expect(root.querySelector(".mermaid-diagram")).toBeNull();
  });

  it("keeps every block as code when mermaid fails to load, then retries", async () => {
    vi.resetModules();
    vi.doMock("mermaid", () => {
      throw new Error("chunk failed");
    });
    const { renderMermaidBlocks: fresh } =
      await import("../../src/renderer/preview/mermaid-blocks");
    const failed = makeRoot(BLOCK);
    await expect(fresh(failed, () => false)).resolves.toBeUndefined();
    expect(failed.querySelector("pre")).not.toBeNull();

    vi.doMock("mermaid", () => ({ default: { initialize, render } }));
    const retried = makeRoot(BLOCK);
    await fresh(retried, () => false);
    expect(retried.querySelector(".mermaid-diagram")).not.toBeNull();

    vi.doUnmock("mermaid");
    vi.resetModules();
  });

  it("keeps the source line on the diagram", async () => {
    const root = makeRoot(
      '<pre data-line="4" data-code-line="5"><code class="language-mermaid">flowchart TD\n A--&gt;B</code></pre>',
    );
    await renderMermaidBlocks(root, () => false);
    const diagram = root.querySelector(".mermaid-diagram");
    expect(diagram?.getAttribute("data-line")).toBe("4");
    expect(diagram?.hasAttribute("data-code-line")).toBe(false);
  });
});
