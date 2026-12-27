// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Review, ReviewResult } from "../../src/shared/review";
import type { Pipeline } from "../../src/shared/types";

const graphCalls: any[] = [];

vi.mock("../../src/renderer/graph/Graph", () => ({
  default: (props: any) => {
    graphCalls.push(props);
    return (
      <div data-testid="mock-graph">
        {props.graph.nodes.map((n: { id: string }) => (
          <button
            key={n.id}
            type="button"
            data-testid="graph-node"
            data-node-id={n.id}
            onClick={() => props.onNodeClick(n.id)}
          >
            {n.id}
          </button>
        ))}
      </div>
    );
  },
}));

import ReviewPanel from "../../src/renderer/review/ReviewPanel";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const makeReview = (over: Partial<Review> = {}): Review => ({
  branch: "feature/x",
  folder: "D:/app/.worktrees/x",
  changed: [{ id: "src/main/orchestrate.ts", status: "modified" }],
  changedTests: 0,
  affectedTotal: 1,
  unreadTotal: 1,
  unread: [
    { id: "src/main/idle-close.ts", imports: ["src/main/orchestrate.ts"] },
  ],
  hubs: [],
  edges: [
    { source: "src/main/idle-close.ts", target: "src/main/orchestrate.ts" },
  ],
  checks: "",
  noReads: false,
  noIndex: false,
  ...over,
});

const makePipeline = (over: Partial<Pipeline> = {}): Pipeline => ({
  workspaceId: "repo",
  sessionKey: "repo#1",
  sessionId: "s1",
  step: "manual-check",
  from: "spec",
  ts: 100,
  ...over,
});

let root: Root;
let container: HTMLDivElement;
let pipelineListener: ((p: Pipeline[]) => void) | null;
let jarvis: {
  getReview: ReturnType<typeof vi.fn>;
  getPipelines: ReturnType<typeof vi.fn>;
  onPipelines: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  graphCalls.length = 0;
  pipelineListener = null;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      disconnect = vi.fn();
    },
  );
  jarvis = {
    getReview: vi.fn(async () => ({ ok: true, review: makeReview() })),
    getPipelines: vi.fn(async () => [makePipeline()]),
    onPipelines: vi.fn((cb: (p: Pipeline[]) => void) => {
      pipelineListener = cb;
      return () => {
        if (pipelineListener === cb) pipelineListener = null;
      };
    }),
  };
  (window as any).jarvis = jarvis;

  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function renderPanel(
  sessionKey = "repo#1",
  onOpenFile: (path: string) => void = vi.fn(),
) {
  await act(async () => {
    root.render(
      <ReviewPanel sessionKey={sessionKey} onOpenFile={onOpenFile} />,
    );
  });
  await flush();
  return onOpenFile;
}

describe("ReviewPanel", () => {
  it("shows Loading until the review arrives", async () => {
    const pending = deferred<ReviewResult>();
    jarvis.getReview.mockReturnValueOnce(pending.promise);

    await act(async () => {
      root.render(<ReviewPanel sessionKey="repo#1" onOpenFile={vi.fn()} />);
    });
    expect(container.textContent).toContain("Loading");

    pending.resolve({ ok: true, review: makeReview() });
    await flush();
    expect(container.textContent).not.toContain("Loading");
    expect(container.textContent).toContain(
      "1 of 1 affected file was not read",
    );
  });

  it("lists each unread file with its folder and what it imports", async () => {
    await renderPanel();
    const row = [...container.querySelectorAll("button")].find(
      (b) => b.getAttribute("data-testid") !== "graph-node",
    );
    expect(row).toBeDefined();
    expect(row?.textContent).toContain("idle-close.ts");
    expect(row?.textContent).toContain("src/main · imports orchestrate.ts");
  });

  it("opens the build's copy from a row and from a node", async () => {
    const onOpenFile = vi.fn();
    await renderPanel("repo#1", onOpenFile);

    const row = [...container.querySelectorAll("button")].find(
      (b) =>
        b.getAttribute("data-testid") !== "graph-node" &&
        b.textContent?.includes("idle-close.ts"),
    ) as HTMLButtonElement;
    act(() => row.click());
    expect(onOpenFile).toHaveBeenCalledWith(
      "D:/app/.worktrees/x/src/main/idle-close.ts",
    );

    const node = container.querySelector(
      '[data-testid="graph-node"][data-node-id="src/main/idle-close.ts"]',
    ) as HTMLButtonElement;
    act(() => node.click());
    expect(onOpenFile).toHaveBeenCalledTimes(2);
    expect(onOpenFile).toHaveBeenLastCalledWith(
      "D:/app/.worktrees/x/src/main/idle-close.ts",
    );
  });

  it("does not open a deleted file", async () => {
    jarvis.getReview.mockResolvedValueOnce({
      ok: true,
      review: makeReview({
        changed: [{ id: "src/main/removed.ts", status: "deleted" }],
        unread: [],
        edges: [],
      }),
    });
    const onOpenFile = vi.fn();
    await renderPanel("repo#1", onOpenFile);

    const node = container.querySelector(
      '[data-testid="graph-node"][data-node-id="src/main/removed.ts"]',
    ) as HTMLButtonElement;
    expect(node).not.toBeNull();
    act(() => node.click());
    expect(onOpenFile).not.toHaveBeenCalled();
  });

  it("shows a shared file as one line", async () => {
    jarvis.getReview.mockResolvedValueOnce({
      ok: true,
      review: makeReview({
        hubs: [
          { id: "src/shared/types.ts", unread: 131 },
          { id: "src/shared/empty.ts", unread: 0 },
        ],
      }),
    });
    await renderPanel();

    expect(container.textContent).toContain(
      "types.ts: 131 unread files import it",
    );
    expect(container.textContent).not.toContain("empty.ts");
    const headings = [...container.querySelectorAll("h3")];
    expect(headings.map((h) => h.textContent)).toEqual([
      "Not read",
      "Check by hand",
    ]);
  });

  it("shows the checks as a list", async () => {
    jarvis.getReview.mockResolvedValueOnce({
      ok: true,
      review: makeReview({ checks: "- Open it\n- Close it" }),
    });
    await renderPanel();

    const items = [...container.querySelectorAll("li")].map((li) =>
      li.textContent?.trim(),
    );
    expect(items).toEqual(["Open it", "Close it"]);

    jarvis.getReview.mockResolvedValueOnce({
      ok: true,
      review: makeReview({ checks: "" }),
    });
    await renderPanel("repo#2");
    expect(container.textContent).toContain("No checks were listed.");
  });

  it("shows git's error", async () => {
    jarvis.getReview.mockResolvedValueOnce({
      ok: false,
      error: "fatal: not a git repository",
    });
    await renderPanel();
    expect(container.textContent).toContain("fatal: not a git repository");
  });

  it("asks again when its row changes at the manual check", async () => {
    await renderPanel("repo#1");
    expect(jarvis.getReview).toHaveBeenCalledTimes(1);

    // another key
    act(() => {
      pipelineListener?.([
        makePipeline({ sessionKey: "repo#2", step: "manual-check", ts: 200 }),
      ]);
    });
    await flush();
    expect(jarvis.getReview).toHaveBeenCalledTimes(1);

    // same ts
    act(() => {
      pipelineListener?.([
        makePipeline({ sessionKey: "repo#1", step: "manual-check", ts: 100 }),
      ]);
    });
    await flush();
    expect(jarvis.getReview).toHaveBeenCalledTimes(1);

    // step merge
    act(() => {
      pipelineListener?.([
        makePipeline({ sessionKey: "repo#1", step: "merge", ts: 200 }),
      ]);
    });
    await flush();
    expect(jarvis.getReview).toHaveBeenCalledTimes(1);

    // new ts at manual-check
    act(() => {
      pipelineListener?.([
        makePipeline({ sessionKey: "repo#1", step: "manual-check", ts: 200 }),
      ]);
    });
    await flush();
    expect(jarvis.getReview).toHaveBeenCalledTimes(2);
  });

  it("hands new highlights to an open graph", async () => {
    jarvis.getReview
      .mockResolvedValueOnce({
        ok: true,
        review: makeReview(),
      })
      .mockResolvedValueOnce({
        ok: true,
        review: makeReview({
          unreadTotal: 0,
          unread: [],
          edges: [],
        }),
      });

    await renderPanel("repo#1");
    const lastBefore = graphCalls[graphCalls.length - 1];
    expect(
      lastBefore.stateRef.current.impacted.has("src/main/idle-close.ts"),
    ).toBe(true);

    act(() => {
      pipelineListener?.([
        makePipeline({ sessionKey: "repo#1", step: "manual-check", ts: 200 }),
      ]);
    });
    await flush();

    const lastAfter = graphCalls[graphCalls.length - 1];
    expect(
      lastAfter.stateRef.current.impacted.has("src/main/idle-close.ts"),
    ).toBe(false);
  });

  it("keeps the same display and forces objects across renders", async () => {
    await renderPanel("repo#1");
    const first = graphCalls[graphCalls.length - 1];

    // force a re-render with a fresh callback prop
    await renderPanel("repo#1", vi.fn());
    const second = graphCalls[graphCalls.length - 1];

    expect(second.display).toBe(first.display);
    expect(second.forces).toBe(first.forces);
  });

  it("drops a late answer after the tab changes", async () => {
    const a = deferred<ReviewResult>();
    const b = deferred<ReviewResult>();
    jarvis.getReview
      .mockReturnValueOnce(a.promise)
      .mockReturnValueOnce(b.promise);

    await act(async () => {
      root.render(<ReviewPanel sessionKey="key-a" onOpenFile={vi.fn()} />);
    });
    await act(async () => {
      root.render(<ReviewPanel sessionKey="key-b" onOpenFile={vi.fn()} />);
    });

    b.resolve({
      ok: true,
      review: makeReview({ branch: "feature/b" }),
    });
    await flush();
    expect(container.textContent).toContain("feature/b");

    a.resolve({
      ok: true,
      review: makeReview({ branch: "feature/a" }),
    });
    await flush();
    expect(container.textContent).toContain("feature/b");
    expect(container.textContent).not.toContain("feature/a");
  });

  it("leaves the graph out when there is nothing to draw", async () => {
    jarvis.getReview.mockResolvedValueOnce({
      ok: true,
      review: makeReview({
        changed: [],
        changedTests: 0,
        affectedTotal: 0,
        unreadTotal: 0,
        unread: [],
        edges: [],
      }),
    });
    await renderPanel();
    expect(container.querySelector('[data-testid="mock-graph"]')).toBeNull();
  });
});
