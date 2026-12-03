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
  branches: [] as string[],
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
      limit: 50,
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

  it("asks for the last 50 commits", async () => {
    await mount(<GitPanel projectKey="p" session={null} />);
    expect(jarvis.gitLog).toHaveBeenCalledWith("p", {
      limit: 50,
      allBranches: true,
    });
  });

  it("labels branch tips under the meta line, current branch first-class", async () => {
    jarvis.gitLog.mockResolvedValue({
      ok: true,
      value: {
        branch: "develop",
        commits: [
          {
            ...commit("aaaaaaa111", "fix: newest"),
            branches: ["develop", "feature/x"],
          },
          commit("bbbbbbb222", "feat: older"),
        ],
      },
    });
    const h = await mount(<GitPanel projectKey="p" session={null} />);
    const [tip, older] = [...h.querySelectorAll('[data-testid="git-commit"]')];
    const chips = [...tip.querySelectorAll('[data-testid="git-branch"]')];
    expect(chips.map((c) => c.textContent)).toEqual(["develop", "feature/x"]);
    expect(chips.map((c) => c.getAttribute("data-current"))).toEqual([
      "1",
      null,
    ]);
    expect(chips[1].getAttribute("title")).toBe("feature/x");
    expect(older.querySelector('[data-testid="git-branch-row"]')).toBeNull();
  });

  it("a detached HEAD marks no chip as current", async () => {
    jarvis.gitLog.mockResolvedValue({
      ok: true,
      value: {
        branch: "HEAD",
        commits: [
          { ...commit("aaaaaaa111", "fix: newest"), branches: ["develop"] },
        ],
      },
    });
    const h = await mount(<GitPanel projectKey="p" session={null} />);
    const chip = h.querySelector('[data-testid="git-branch"]') as Element;
    expect(chip.getAttribute("data-current")).toBeNull();
  });

  it("names a deleted file by its old path, never /dev/null", async () => {
    const gone = (name: string) => `diff --git a/${name} b/${name}
deleted file mode 100644
--- a/${name}
+++ /dev/null
@@ -1,1 +0,0 @@
-bye
`;
    jarvis.gitWorking.mockResolvedValue({
      ok: true,
      value: {
        diff: gone("src/gone.ts") + gone("src/gone2.ts"),
        untracked: [],
        files: 2,
      },
    });
    const h = await mount(<GitPanel projectKey="p" session={null} />);
    expect(text(h)).not.toContain("null");
    expect(text(h)).toContain("src/gone.ts (deleted)");
    expect(text(h)).toContain("src/gone2.ts (deleted)");
    expect(h.querySelectorAll('[data-testid="git-chip"]')).toHaveLength(2);
  });

  it("shows Working changes with the error when the working diff fails", async () => {
    jarvis.gitWorking.mockResolvedValue({
      ok: false,
      value: { diff: "", untracked: [], files: 0 },
      error: "git took too long",
    });
    const h = await mount(<GitPanel projectKey="p" session={null} />);
    expect(text(h)).not.toContain("working tree clean");
    const entry = h.querySelector('[data-testid="git-working"]');
    expect(entry).not.toBeNull();
    await click(entry as Element);
    expect(text(h)).toContain("git took too long");
  });

  it("caps a whole diff at 2 000 rows with one truncated row", async () => {
    const big = (name: string) => `diff --git a/${name} b/${name}
--- a/${name}
+++ b/${name}
@@ -1,1500 +1,1500 @@
${Array.from({ length: 1500 }, (_, i) => ` line ${i}`).join("\n")}
`;
    jarvis.gitWorking.mockResolvedValue({
      ok: true,
      value: {
        diff: big("a.ts") + big("b.ts") + big("c.ts"),
        untracked: [],
        files: 3,
      },
    });
    const h = await mount(<GitPanel projectKey="p" session={null} />);
    const rows = h.querySelectorAll(
      '[data-row="ctx"],[data-row="add"],[data-row="del"],[data-row="hunk"]',
    );
    expect(rows.length).toBe(2000);
    expect(h.querySelectorAll('[data-row="truncated"]')).toHaveLength(1);
  });

  it("opens a requested commit that is not in the loaded list", async () => {
    const h = await mount(
      <GitPanel
        projectKey="p"
        session={null}
        request={{ target: { kind: "commit", hash: "ccccccc333" }, nonce: 1 }}
      />,
    );
    expect(jarvis.gitShow).toHaveBeenCalledWith("p", "ccccccc333");
    expect(jarvis.gitShow).not.toHaveBeenCalledWith("p", "aaaaaaa111");
    expect(text(h)).toContain("subject of ccccccc333");
  });

  it("shows no line counts for a commit whose counts were not read", async () => {
    const uncounted: Record<string, unknown> = commit(
      "aaaaaaa111",
      "fix: newest",
    );
    delete uncounted.added;
    delete uncounted.removed;
    jarvis.gitLog.mockResolvedValue({
      ok: true,
      value: { branch: "develop", commits: [uncounted] },
    });
    const h = await mount(<GitPanel projectKey="p" session={null} />);
    const row =
      h.querySelector('[data-testid="git-commit"]')?.textContent ?? "";
    expect(row).not.toContain("+");
    expect(row).not.toContain("−");
  });

  it("explains what This session lists", async () => {
    const h = await mount(
      <GitPanel projectKey="p" session={{ key: "s1", since: 1 }} />,
    );
    expect(
      h.querySelector('[data-testid="git-scope"]')?.getAttribute("title"),
    ).toBe("commits since this session started");
  });
});
