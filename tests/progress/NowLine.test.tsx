// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { describe, expect, it, beforeEach, afterEach } from "vitest";
import NowLine from "../../src/renderer/progress/NowLine";
import ProgressChips from "../../src/renderer/progress/ProgressChips";
import ProgressFlow from "../../src/renderer/progress/ProgressFlow";
import {
  progressRows,
  progressTabs,
} from "../../src/renderer/progress/progress-rows";
import type {
  Pipeline,
  SessionStatus,
  StatusKind,
  Workspace,
  WorkspaceStatus,
} from "../../src/shared/types";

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

const mount = (node: React.ReactElement) => act(() => root.render(node));
const line = (kind: StatusKind, call?: string): HTMLElement => {
  mount(<NowLine kind={kind} call={call} />);
  return container.firstElementChild as HTMLElement;
};
const word = (el: HTMLElement) =>
  (el.firstElementChild as HTMLElement).className;

describe("NowLine", () => {
  it("shows the state word and the call", () => {
    const el = line("working", "Edit(pipeline-store.ts)");
    expect(el.textContent).toBe("working · Edit(pipeline-store.ts)");
    expect(word(el)).toContain("text-accent");
    expect(el.getAttribute("title")).toBe(el.textContent);
  });

  it("shows the shared words", () => {
    expect(line("asking", "Spec").textContent).toContain("asking you");
    expect(line("blocked", "Bash(x)").textContent).toContain("needs approval");
    const crashed = line("crashed");
    expect(crashed.textContent).toBe("crashed");
    expect(word(crashed)).toContain("text-alarm");
  });

  it("shows only the state when there is no call", () => {
    const el = line("idle");
    expect(el.textContent).toBe("idle");
    expect(el.textContent).not.toContain("·");
    expect(el.hasAttribute("title")).toBe(false);
  });

  it("draws nothing for none", () => {
    mount(<NowLine kind="none" />);
    expect(container.firstElementChild).toBeNull();
  });

  it("truncates instead of wrapping", () => {
    const el = line("working", "Edit(a.ts)");
    expect(el.tagName).toBe("DIV");
    expect(el.className).toContain("min-w-0");
    expect(el.className).toContain("flex");
  });

  it("shows the task after the call", () => {
    mount(
      <NowLine
        kind="working"
        call="Edit(a.ts)"
        task={{ text: "Task 4: Parse part ids", guess: false }}
      />,
    );
    const el = container.firstElementChild as HTMLElement;
    expect(el.textContent).toBe(
      "working · Edit(a.ts) · Task 4: Parse part ids",
    );
    expect(el.getAttribute("title")).toBe(el.textContent);
  });

  it("marks a guessed task as next", () => {
    mount(<NowLine kind="idle" task={{ text: "Task 5: Wire", guess: true }} />);
    const el = container.firstElementChild as HTMLElement;
    expect(el.textContent).toBe("idle · next: Task 5: Wire");
    expect(el.getAttribute("title")).toBe(el.textContent);
  });

  it("draws nothing for none even with a task", () => {
    mount(<NowLine kind="none" task={{ text: "Task 1: A", guess: false }} />);
    expect(container.firstElementChild).toBeNull();
  });

  it("cuts the call before the task", () => {
    mount(
      <NowLine
        kind="working"
        call="Edit(a.ts)"
        task={{ text: "Task 4: P", guess: false }}
      />,
    );
    const el = container.firstElementChild as HTMLElement;
    const [, callEl, taskEl] = [...el.children] as HTMLElement[];
    for (const c of ["min-w-0", "truncate", "shrink-[100]"]) {
      expect(callEl.className).toContain(c);
    }
    expect(taskEl.className).toContain("min-w-0");
    expect(taskEl.className).toContain("truncate");
    expect(taskEl.className).not.toContain("shrink-[100]");
  });
});

const WS: Workspace = {
  id: "repo",
  name: "Repo",
  rootPath: "/r",
  kind: "code",
  sourceId: "gitnexus",
};

const session = (
  key: string,
  label: string,
  extra: Partial<SessionStatus> = {},
): SessionStatus => ({
  key,
  label,
  kind: "idle",
  live: true,
  call: "",
  since: 0,
  worktree: false,
  ...extra,
});

const status: WorkspaceStatus = {
  workspaceId: "repo",
  kind: "working",
  call: "",
  since: 0,
  reads: 0,
  edits: 0,
  sessions: [
    session("repo#1", "build", { kind: "working", call: "Edit(a.ts)" }),
    session("repo#2", "2", {
      kind: "working",
      call: "apply_patch(…)",
      agent: "codex",
    }),
  ],
};

const pipelines: Pipeline[] = [
  {
    workspaceId: "repo",
    sessionKey: "repo#1",
    sessionId: "s",
    step: "build",
    from: "spec",
    ts: 1,
  },
];

describe.each([
  ["ProgressChips", ProgressChips],
  ["ProgressFlow", ProgressFlow],
])("%s", (_name, View) => {
  it("both views draw the line under each row", () => {
    const rows = progressRows(progressTabs(WS, [status]), pipelines);
    mount(<View rows={rows} onReview={() => undefined} />);
    const els = [...container.querySelectorAll('[data-testid="progress-row"]')];
    const text = (key: string) =>
      els[rows.findIndex((r) => r.key === key)].textContent ?? "";
    expect(els).toHaveLength(3);
    expect(text("repo")).not.toContain("·");
    expect(text("repo#1")).toContain("working · Edit(a.ts)");
    expect(text("repo#2")).toContain("working · apply_patch(…)");
    expect(text("repo#2")).toContain("no pipeline");
  });

  it("shows the build task in its own row's line", () => {
    const withTask: Pipeline[] = [
      {
        ...pipelines[0],
        build: { done: 1, total: 3, task: { text: "Task 2: B", guess: false } },
      },
    ];
    const rows = progressRows(progressTabs(WS, [status]), withTask);
    mount(<View rows={rows} onReview={() => undefined} />);
    const els = [...container.querySelectorAll('[data-testid="progress-row"]')];
    const text = (key: string) =>
      els[rows.findIndex((r) => r.key === key)].textContent ?? "";
    expect(text("repo#1")).toContain("working · Edit(a.ts) · Task 2: B");
    expect(text("repo#2")).not.toContain("Task 2: B");
  });
});
