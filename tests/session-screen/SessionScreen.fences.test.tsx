// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SessionScreen from "../../src/renderer/session-screen/SessionScreen";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      disconnect = vi.fn();
    },
  );
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function show(markdown: string) {
  await act(async () => {
    root.render(
      <SessionScreen
        sessionKey="s"
        items={[{ kind: "text", id: "t", markdown } as any]}
        status={{ kind: "idle", call: "" }}
        onAskAnswer={vi.fn()}
        onWrite={vi.fn()}
        onShowRaw={vi.fn()}
        footer={null}
      />,
    );
  });
}

describe("assistant text code fences", () => {
  it("renders a ts fence as numbered rows", async () => {
    await show("intro\n\n```ts\nconst a = 1;\nconst b = 2;\n```");
    expect(host.querySelectorAll('[data-row="code"]')).toHaveLength(2);
  });

  it("renders a diff fence as coloured rows", async () => {
    await show("```diff\n@@ -1,1 +1,1 @@\n-old\n+new\n```");
    expect(host.querySelector('[data-row="add"]')).not.toBeNull();
    expect(host.querySelector('[data-row="del"]')).not.toBeNull();
  });

  it("leaves text without a fence as prose", async () => {
    await show("just words");
    expect(host.querySelector("[data-row]")).toBeNull();
    expect(host.textContent).toContain("just words");
  });
});

describe("diff fence, open in git panel", () => {
  it("opens Working changes from a diff fence", async () => {
    const onOpenGit = vi.fn();
    await act(async () => {
      root.render(
        <SessionScreen
          sessionKey="s"
          items={[
            {
              kind: "text",
              id: "t",
              markdown: "```diff\n@@ -1,1 +1,1 @@\n-old\n+new\n```",
            } as any,
          ]}
          status={{ kind: "idle", call: "" }}
          onAskAnswer={vi.fn()}
          onOpenGit={onOpenGit}
          onWrite={vi.fn()}
          onShowRaw={vi.fn()}
          footer={null}
        />,
      );
    });
    const open = [...host.querySelectorAll("button")].find(
      (b) => b.textContent === "OPEN IN GIT PANEL",
    );
    expect(open).toBeDefined();
    await act(async () => open?.click());
    expect(onOpenGit).toHaveBeenCalledWith({ kind: "working" });
  });

  it("gives a plain code fence no git button", async () => {
    await show("```ts\nconst a = 1;\n```");
    expect(host.textContent).not.toContain("OPEN IN GIT PANEL");
  });
});
