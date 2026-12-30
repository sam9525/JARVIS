/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-empty-function */
import { describe, it, expect, vi } from "vitest";
import Inbox from "../../src/renderer/terminal/Inbox";
import type { Workspace, WorkspaceStatus } from "../../src/shared/types";

const workspaces: Workspace[] = [
  {
    id: "w1",
    name: "web-app",
    rootPath: "D:\\web",
    kind: "code",
    sourceId: "gitnexus",
  },
  {
    id: "w2",
    name: "api",
    rootPath: "D:\\api",
    kind: "code",
    sourceId: "gitnexus",
  },
  {
    id: "w3",
    name: "vault",
    rootPath: "D:\\vault",
    kind: "vault",
    sourceId: "vault",
  },
];

const status = (over: Partial<WorkspaceStatus>): WorkspaceStatus => ({
  workspaceId: "w1",
  kind: "idle",
  call: "",
  since: 0,
  reads: 0,
  edits: 0,
  sessions: [],
  ...over,
});

let currentTree: any = null;

function render(el: any) {
  if (typeof el.type === "function") {
    currentTree = el.type(el.props);
  } else {
    currentTree = el;
  }
}

function walk(node: any, fn: (n: any) => boolean): any {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = walk(item, fn);
      if (found) return found;
    }
    return null;
  }
  if (fn(node)) return node;
  const children = node.props?.children;
  if (Array.isArray(children)) {
    for (const child of children) {
      const found = walk(child, fn);
      if (found) return found;
    }
  } else if (children && typeof children === "object") {
    return walk(children, fn);
  }
  return null;
}

const screen = {
  getByTestId(testId: string) {
    const found = walk(
      currentTree,
      (n) => n.props && n.props["data-testid"] === testId,
    );
    if (!found)
      throw new Error(`Element with data-testid="${testId}" not found`);
    return {
      className: found.props.className ?? "",
      props: found.props,
    };
  },
  queryByTestId(testId: string) {
    const found = walk(
      currentTree,
      (n) => n.props && n.props["data-testid"] === testId,
    );
    if (!found) return null;
    return {
      className: found.props.className ?? "",
      props: found.props,
    };
  },
};

describe("Inbox", () => {
  it("shows a row only for workspaces with a live session", () => {
    render(
      <Inbox
        workspaces={workspaces}
        statuses={[
          status({ workspaceId: "w1", kind: "idle", message: "done" }),
          status({ workspaceId: "w2", kind: "none" }),
        ]}
        activeId="w1"
        onDismiss={() => {}}
        onSelect={() => {}}
      />,
    );
    expect(screen.queryByTestId("inbox-row-w1")).not.toBeNull();
    expect(screen.queryByTestId("inbox-row-w2")).toBeNull(); // kind none
    expect(screen.queryByTestId("inbox-row-w3")).toBeNull(); // absent from statuses
  });

  it("previews the message for an idle row", () => {
    render(
      <Inbox
        workspaces={workspaces}
        statuses={[
          status({ workspaceId: "w1", kind: "idle", message: "Pick A or B?" }),
        ]}
        activeId={null}
        onDismiss={() => {}}
        onSelect={() => {}}
      />,
    );
    expect(screen.getByTestId("inbox-preview-w1").props.children).toBe(
      "Pick A or B?",
    );
  });

  it("previews the call line for a working row", () => {
    render(
      <Inbox
        workspaces={workspaces}
        statuses={[
          status({ workspaceId: "w1", kind: "working", call: 'Grep("x")' }),
        ]}
        activeId={null}
        onDismiss={() => {}}
        onSelect={() => {}}
      />,
    );
    expect(screen.getByTestId("inbox-preview-w1").props.children).toBe(
      'Grep("x")',
    );
  });

  it("previews a working row's message only when it has no call", () => {
    const previewOf = (call: string) => {
      render(
        <Inbox
          workspaces={workspaces}
          statuses={[status({ kind: "working", call, message: "Tests run." })]}
          activeId={null}
          onDismiss={() => {}}
          onSelect={() => {}}
        />,
      );
      return screen.getByTestId("inbox-preview-w1").props.children;
    };
    expect(previewOf("")).toBe("Tests run.");
    expect(previewOf("Bash(npm test)")).toBe("Bash(npm test)");
  });

  it("calls onSelect with the workspace when a row is clicked", () => {
    let picked: Workspace | null = null;
    render(
      <Inbox
        workspaces={workspaces}
        statuses={[status({ workspaceId: "w1", kind: "idle", message: "m" })]}
        activeId={null}
        onDismiss={() => {}}
        onSelect={(ws) => {
          picked = ws;
        }}
      />,
    );
    screen.getByTestId("inbox-row-w1").props.onClick();
    // through its own type: TS cannot see the assignment inside onSelect
    expect((picked as Workspace | null)?.id).toBe("w1");
  });

  it("labels a delegated turn and omits the label otherwise", () => {
    render(
      <Inbox
        workspaces={workspaces}
        statuses={[
          status({
            workspaceId: "w1",
            kind: "working",
            call: "Bash(npm test)",
            delegatedBy: "JARVIS",
          }),
          status({ workspaceId: "w2", kind: "working", call: "Read(a.ts)" }),
        ]}
        activeId={null}
        onDismiss={() => {}}
        onSelect={() => {}}
      />,
    );
    const tag = screen.getByTestId("inbox-delegated-w1");
    expect((tag.props.children as unknown[]).join("")).toBe(
      "↳ delegated by JARVIS",
    );
    expect(screen.queryByTestId("inbox-delegated-w2")).toBeNull();
  });

  it("gives the main agent no row, idle or asking", () => {
    const fleet: Workspace[] = [
      {
        id: "self",
        name: "JARVIS",
        rootPath: "D:\\main",
        kind: "vault",
        sourceId: "vault",
        isSelf: true,
      },
      {
        id: "w1",
        name: "web-app",
        rootPath: "D:\\web",
        kind: "code",
        sourceId: "gitnexus",
      },
    ];

    render(
      <Inbox
        workspaces={fleet}
        statuses={[
          status({
            workspaceId: "self",
            kind: "idle",
            message: "a long summary",
          }),
          status({
            workspaceId: "w1",
            kind: "idle",
            message: "done",
          }),
        ]}
        activeId={null}
        onDismiss={() => {}}
        onSelect={() => {}}
      />,
    );
    expect(screen.queryByTestId("inbox-row-self")).toBeNull();
    expect(screen.queryByTestId("inbox-row-w1")).not.toBeNull();

    render(
      <Inbox
        workspaces={fleet}
        statuses={[
          status({
            workspaceId: "self",
            kind: "asking",
            call: "AskUserQuestion",
          }),
          status({
            workspaceId: "w1",
            kind: "idle",
            message: "done",
          }),
        ]}
        activeId={null}
        onDismiss={() => {}}
        onSelect={() => {}}
      />,
    );
    expect(screen.queryByTestId("inbox-row-self")).toBeNull();
    expect(screen.queryByTestId("inbox-row-w1")).not.toBeNull();
  });

  it("truncates every row's preview", () => {
    render(
      <Inbox
        workspaces={workspaces}
        statuses={[
          status({
            workspaceId: "w1",
            kind: "idle",
            message: "a long summary",
          }),
        ]}
        activeId={null}
        onDismiss={() => {}}
        onSelect={() => {}}
      />,
    );
    expect(screen.getByTestId("inbox-preview-w1").className).toContain(
      "truncate",
    );
  });
});

describe("Inbox turn endings", () => {
  const rowFor = (over: Partial<WorkspaceStatus>) => {
    render(
      <Inbox
        workspaces={workspaces}
        statuses={[status({ workspaceId: "w1", kind: "idle", ...over })]}
        activeId={null}
        onDismiss={() => {}}
        onSelect={() => {}}
      />,
    );
    return currentTree;
  };
  const has = (tree: any, fn: (n: any) => boolean) => walk(tree, fn) !== null;

  it("shows an idle question with the asking dot and word", () => {
    const tree = rowFor({ ended: "question", message: "A or B?" });
    expect(
      has(tree, (n) => String(n.props?.className).includes("hud-glow-warm")),
    ).toBe(true);
    expect(has(tree, (n) => n.props?.children === "asking")).toBe(true);
    // the preview still reads the message: idle is the raw kind
    expect(screen.getByTestId("inbox-preview-w1").props.children).toBe(
      "A or B?",
    );
  });

  it("shows an idle error with the crashed dot and word", () => {
    const tree = rowFor({ ended: "failed", message: "boom" });
    expect(
      has(tree, (n) => String(n.props?.className).includes("bg-alarm")),
    ).toBe(true);
    expect(has(tree, (n) => n.props?.children === "crashed")).toBe(true);
  });
});

describe("Inbox close mark", () => {
  const draw = (
    over: Partial<WorkspaceStatus>,
    on: {
      onSelect?: (ws: Workspace) => void;
      onDismiss?: (ws: Workspace) => void;
    } = {},
  ) =>
    render(
      <Inbox
        workspaces={workspaces}
        statuses={[status(over)]}
        activeId={null}
        onSelect={on.onSelect ?? (() => {})}
        onDismiss={on.onDismiss ?? (() => {})}
      />,
    );

  it("gives a dismissed row no place in the list", () => {
    draw({ message: "done", dismissed: true });
    expect(screen.queryByTestId("inbox-row-w1")).toBeNull();
  });

  it.each(["idle", "crashed"] as const)("is on a %s row", (kind) => {
    draw({ kind });
    expect(screen.queryByTestId("inbox-close-w1")).not.toBeNull();
  });

  it.each([
    ["working", { kind: "working" as const }],
    ["asking", { kind: "asking" as const }],
    ["blocked", { kind: "blocked" as const }],
    [
      "idle with an open question",
      { kind: "idle" as const, ended: "question" as const },
    ],
  ])("is absent from a row that is %s", (_n, over) => {
    draw(over);
    expect(screen.queryByTestId("inbox-row-w1")).not.toBeNull();
    expect(screen.queryByTestId("inbox-close-w1")).toBeNull();
  });

  it("closes the row without opening it", () => {
    const onSelect = vi.fn();
    const onDismiss = vi.fn();
    draw({ message: "done" }, { onSelect, onDismiss });
    const close = screen.getByTestId("inbox-close-w1").props;
    expect(close["aria-label"]).toBe("Close web-app row");
    close.onClick();
    expect(onDismiss).toHaveBeenCalledWith(workspaces[0]);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("sits beside the row button, not inside it", () => {
    draw({ message: "done" });
    const row = screen.getByTestId("inbox-row-w1").props;
    expect(
      walk(row.children, (n) => n.props?.["data-testid"] === "inbox-close-w1"),
    ).toBeNull();
  });
});
