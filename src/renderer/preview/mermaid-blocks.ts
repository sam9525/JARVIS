import type { Mermaid, MermaidConfig } from "mermaid";

// Every diagram config that carries useMaxWidth (BaseDiagramConfig). Off, the
// SVG keeps its real width instead of width="100%" plus an inline max-width.
const FIXED_WIDTH_DIAGRAMS = [
  "flowchart",
  "swimlane",
  "agentflow",
  "sequence",
  "gantt",
  "journey",
  "timeline",
  "class",
  "state",
  "er",
  "pie",
  "quadrantChart",
  "xyChart",
  "requirement",
  "architecture",
  "mindmap",
  "ishikawa",
  "kanban",
  "gitGraph",
  "c4",
  "sankey",
  "packet",
  "block",
  "eventmodeling",
  "treeView",
  "radar",
  "usecase",
  "venn",
  "wardley-beta",
  "cynefin",
  "railroad",
] as const;

const MERMAID_CONFIG: MermaidConfig = {
  startOnLoad: false,
  securityLevel: "strict",
  theme: "dark",
  suppressErrorRendering: true,
  ...Object.fromEntries(
    FIXED_WIDTH_DIAGRAMS.map((name) => [name, { useMaxWidth: false }]),
  ),
};

// lazy singleton: mermaid is a large chunk, fetched on the first note that has
// a diagram block and reused after that
let mermaidPromise: Promise<Mermaid> | null = null;
let nextId = 0;

function getMermaid(): Promise<Mermaid> {
  if (!mermaidPromise) {
    mermaidPromise = import("mermaid")
      .then((m) => {
        m.default.initialize(MERMAID_CONFIG);
        return m.default;
      })
      .catch((err) => {
        // a rejection is not memoized, so a failed chunk load can be retried
        mermaidPromise = null;
        throw err;
      });
  }
  return mermaidPromise;
}

// Swaps each mermaid code block in `root` for its rendered SVG. A block that
// fails to render stays as code. `isStale` lets a note that changed mid-render
// drop its late results. Never throws.
export async function renderMermaidBlocks(
  root: HTMLElement,
  isStale: () => boolean,
): Promise<void> {
  const blocks = root.querySelectorAll("pre > code.language-mermaid");
  if (blocks.length === 0) return;

  let mermaid: Mermaid;
  try {
    mermaid = await getMermaid();
  } catch (err) {
    console.warn("mermaid failed to load", err);
    return;
  }

  for (const code of Array.from(blocks)) {
    if (isStale()) return;
    const id = `mermaid-${++nextId}`;
    try {
      const { svg } = await mermaid.render(id, code.textContent ?? "");
      if (isStale()) return;
      const diagram = document.createElement("div");
      diagram.className = "mermaid-diagram";
      diagram.innerHTML = svg;
      const pre = code.parentElement;
      const sourceLine = pre?.getAttribute("data-line");
      if (sourceLine !== null && sourceLine !== undefined) {
        diagram.setAttribute("data-line", sourceLine);
      }
      pre?.replaceWith(diagram);
    } catch (err) {
      // mermaid leaves its temp render node in the body when it throws
      document.getElementById("d" + id)?.remove();
      console.warn("mermaid block failed to render", err);
    }
  }
}
