// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ToolRow from "../../src/renderer/session-screen/ToolRow";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const DIFF =
  "diff --git a/f.ts b/f.ts\n--- a/f.ts\n+++ b/f.ts\n@@ -1,1 +1,1 @@\n-old\n+new\n";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function open(item: object, onOpenGit = vi.fn()) {
  await act(async () => {
    root.render(<ToolRow item={item as any} onOpenGit={onOpenGit} />);
  });
  await act(async () => {
    host.querySelector("button")!.click();
  });
  return onOpenGit;
}

const bash = (command: string, text: string) => ({
  kind: "tool",
  id: "b",
  name: "Bash",
  input: { command },
  result: { isError: false, text },
});

describe("ToolRow code blocks", () => {
  it("renders an Edit patch as numbered wrapped rows", async () => {
    await open({
      kind: "tool",
      id: "e",
      name: "Edit",
      input: { file_path: "a.ts" },
      result: { isError: false, text: "", patch: ["-a", "+b"] },
    });
    expect(host.querySelectorAll("[data-row]")).toHaveLength(2);
    expect(host.querySelector(".overflow-x-auto")).toBeNull();
  });

  it("renders plain result text as numbered rows", async () => {
    await open(bash("ls", "one\ntwo"));
    expect(host.querySelectorAll('[data-row="code"]')).toHaveLength(2);
  });

  it("git diff renders coloured rows and opens the working view", async () => {
    const onOpenGit = await open(bash("git diff", DIFF));
    expect(host.querySelector('[data-row="add"]')).not.toBeNull();
    const link = [...host.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("OPEN IN GIT PANEL"),
    )!;
    await act(async () => link.click());
    expect(onOpenGit).toHaveBeenCalledWith({ kind: "working" });
  });

  it("git show <hash> opens that commit", async () => {
    const onOpenGit = await open(bash("git show abc1234", DIFF));
    const link = [...host.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("OPEN IN GIT PANEL"),
    )!;
    await act(async () => link.click());
    expect(onOpenGit).toHaveBeenCalledWith({
      kind: "commit",
      hash: "abc1234",
    });
  });
});
