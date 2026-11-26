// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import GitPanel from "../../src/renderer/git/GitPanel";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const commit = (hash: string, subject: string) => ({
  hash,
  short: hash.slice(0, 7),
  subject,
  author: "a",
  at: Date.now() - 3 * 3600_000,
  added: 4,
  removed: 1,
});

const DIFF = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,2 +1,2 @@
 keep
-old
+new
`;

let jarvis: any;
beforeEach(() => {
  jarvis = {
    gitLog: vi.fn(async () => ({
      ok: true,
      value: {
        branch: "develop",
        commits: [
          commit("aaaaaaa111", "fix: newest"),
          commit("bbbbbbb222", "feat: older"),
        ],
      },
    })),
    gitShow: vi.fn(async (_k: string, hash: string) => ({
      ok: true,
      value: { subject: `subject of ${hash}`, body: "", diff: DIFF },
    })),
    gitWorking: vi.fn(async () => ({
      ok: true,
      value: { diff: DIFF, untracked: ["n.txt"], files: 2 },
    })),
  };
  (window as any).jarvis = jarvis;
});

async function mount(el: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(el));
  await act(async () => undefined);
  return host;
}
const click = (el: Element) =>
  act(async () => {
    (el as HTMLElement).click();
  });
const button = (h: HTMLElement, label: string) =>
  [...h.querySelectorAll("button")].find(
    (b) => b.textContent === label,
  ) as HTMLElement;
const text = (h: HTMLElement) => h.textContent ?? "";

describe("GitPanel", () => {
  it("lists Working changes first, then commits, with the branch", async () => {
    const h = await mount(<GitPanel projectKey="p" session={null} />);
    expect(text(h)).toContain("develop");
    const rows = [
      ...h.querySelectorAll(
        '[data-testid="git-working"],[data-testid="git-commit"]',
      ),
    ].map((e) => e.textContent);
    expect(rows[0]).toContain("Working changes");
    expect(rows[1]).toContain("fix: newest");
    expect(rows[1]).toContain("aaaaaaa");
    expect(rows[1]).toContain("+4 −1");
    expect(h.querySelector('[data-row="add"]')).not.toBeNull();
  });

  it("opens a clicked commit's files and diff rows", async () => {
    const h = await mount(<GitPanel projectKey="p" session={null} />);
    await click(h.querySelectorAll('[data-testid="git-commit"]')[1]);
    expect(jarvis.gitShow).toHaveBeenCalledWith("p", "bbbbbbb222");
    expect(text(h)).toContain("subject of bbbbbbb222");
    expect(h.querySelector('[data-testid="git-chip"]')?.textContent).toContain(
      "a.ts +1 −1",
    );
    expect(h.querySelector('[data-row="del"]')).not.toBeNull();
  });

  it("selects the newest commit when the tree is clean", async () => {
    jarvis.gitWorking.mockResolvedValue({
      ok: true,
      value: { diff: "", untracked: [], files: 0 },
    });
    const h = await mount(<GitPanel projectKey="p" session={null} />);
    expect(jarvis.gitShow).toHaveBeenCalledWith("p", "aaaaaaa111");
    expect(text(h)).toContain("working tree clean");
  });

  it("This session asks gitLog for commits since the session began", async () => {
    const h = await mount(
      <GitPanel projectKey="p" session={{ key: "s1", since: 1234 }} />,
    );
    await click(button(h, "This session"));
    expect(jarvis.gitLog).toHaveBeenLastCalledWith("s1", {
      limit: 100,
      since: 1234,
    });
  });

  it("ignores This session when there is no active session", async () => {
    const h = await mount(<GitPanel projectKey="p" session={null} />);
    const before = jarvis.gitLog.mock.calls.length;
    await click(button(h, "This session"));
    expect(jarvis.gitLog.mock.calls.length).toBe(before);
    expect(
      h
        .querySelector('[data-testid="git-scope"]')
        ?.getAttribute("data-disabled"),
    ).toBe("1");
  });

  it("shows the error text for a folder that is not a repository", async () => {
    jarvis.gitLog.mockResolvedValue({
      ok: false,
      value: { branch: "", commits: [] },
      error: "not a git repository",
    });
    const h = await mount(<GitPanel projectKey="p" session={null} />);
    expect(h.querySelector('[data-testid="git-empty"]')?.textContent).toBe(
      "not a git repository",
    );
  });

  it("says when a session has no commits", async () => {
    jarvis.gitLog.mockResolvedValue({
      ok: true,
      value: { branch: "develop", commits: [] },
    });
    const h = await mount(
      <GitPanel projectKey="p" session={{ key: "s1", since: 1 }} />,
    );
    await click(button(h, "This session"));
    expect(text(h)).toContain("no commits in this session");
  });

  it("opens on the commit an open request names", async () => {
    await mount(
      <GitPanel
        projectKey="p"
        session={null}
        request={{ target: { kind: "commit", hash: "bbbbbbb" }, nonce: 1 }}
      />,
    );
    expect(jarvis.gitShow).toHaveBeenCalledWith("p", "bbbbbbb222");
    expect(jarvis.gitShow).not.toHaveBeenCalledWith("p", "aaaaaaa111");
  });

  it("refresh reloads the list", async () => {
    const h = await mount(<GitPanel projectKey="p" session={null} />);
    const before = jarvis.gitLog.mock.calls.length;
    await click(h.querySelector('[aria-label="Refresh"]') as Element);
    expect(jarvis.gitLog.mock.calls.length).toBe(before + 1);
  });
});
