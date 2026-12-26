import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { withAskDocs, type AskDocFolders } from "../../src/main/ask-docs";
import type { AskPrompt } from "../../src/main/ask-mapper";

const W = ".worktrees/t1/docs/superpowers";

let base: string;
let root: string;
let cwd: string;
let at: AskDocFolders;

beforeEach(() => {
  base = mkdtempSync(path.join(tmpdir(), "ask-docs-"));
  root = path.join(base, "repo");
  cwd = path.join(root, ".worktrees", "t1");
  mkdirSync(cwd, { recursive: true });
  at = { cwd, root, vault: false };
});

afterEach(() => rmSync(base, { recursive: true, force: true }));

// seconds since the epoch, so a later number is a newer file
function file(folder: string, name: string, mtime = 1000): string {
  const full = path.join(folder, "docs", "superpowers", name);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, "x");
  utimesSync(full, mtime, mtime);
  return full;
}

function ask(
  header: string,
  question: string,
  options: string[] = [],
): AskPrompt {
  return {
    workspaceId: "w",
    sessionKey: "w#t1",
    sessionId: "s",
    fromApp: true,
    ts: 1,
    questions: [
      {
        header,
        question,
        multiSelect: false,
        options: options.map((description) => ({ label: "o", description })),
      },
    ],
  };
}

describe("withAskDocs", () => {
  it.each([
    ["forward slashes", () => "docs/superpowers/specs/a.md"],
    ["backslashes", () => "docs\\superpowers\\specs\\a.md"],
    ["an absolute path", () => path.join(cwd, "docs/superpowers/specs/a.md")],
  ])("names the file with %s", (_, written) => {
    file(cwd, "specs/a.md");
    const out = withAskDocs(ask("Spec", `Approve ${written()}?`), at);
    expect(out.namedDocs).toEqual({ spec: `${W}/specs/a.md` });
    expect(out.newestDocs).toBeUndefined();
  });

  it("falls back to the workspace root", () => {
    file(root, "specs/a.md");
    const p = ask("Spec", "Approve docs/superpowers/specs/a.md?");
    expect(withAskDocs(p, at).namedDocs?.spec).toBe(
      "docs/superpowers/specs/a.md",
    );
  });

  it("prefers the session's own copy of a named file", () => {
    file(root, "specs/a.md", 2000);
    file(cwd, "specs/a.md", 1000);
    const p = ask("Spec", "Approve docs/superpowers/specs/a.md?");
    expect(withAskDocs(p, at).namedDocs?.spec).toBe(`${W}/specs/a.md`);
  });

  it("offers the newest when the named file is gone", () => {
    file(cwd, "specs/old.md", 1000);
    file(cwd, "specs/new.md", 2000);
    const out = withAskDocs(
      ask("Spec", "Approve docs/superpowers/specs/gone.md?"),
      at,
    );
    expect(out.newestDocs).toEqual({ spec: `${W}/specs/new.md` });
    expect(out.namedDocs).toBeUndefined();
  });

  it("skips folders and other file types", () => {
    file(cwd, "specs/a.md", 1000);
    file(cwd, "specs/x.html", 2000);
    const folder = path.join(cwd, "docs/superpowers/specs/y.md");
    mkdirSync(folder);
    utimesSync(folder, 3000, 3000);
    const out = withAskDocs(ask("Spec", "Approve?"), at);
    expect(out.newestDocs?.spec).toBe(`${W}/specs/a.md`);
  });

  it("never takes the newest from the main folder", () => {
    file(root, "specs/a.md");
    const p = ask("Spec", "Approve?");
    expect(withAskDocs(p, at)).toBe(p);
  });

  it("strips .md in a vault", () => {
    file(root, "specs/a.md");
    const p = ask("Spec", "Approve docs/superpowers/specs/a.md?");
    const out = withAskDocs(p, { cwd: root, root, vault: true });
    expect(out.namedDocs?.spec).toBe("docs/superpowers/specs/a");
  });

  it("looks up only the kind a findings question names", () => {
    file(cwd, "specs/a.md");
    file(cwd, "plans/b.md");
    const out = withAskDocs(
      ask("Review findings", "Fix in docs/superpowers/specs/a.md?", [
        "See plan line 4.",
      ]),
      at,
    );
    expect(out.namedDocs).toEqual({ spec: `${W}/specs/a.md` });
    expect(out.newestDocs).toBeUndefined();
  });

  it("looks up the kind the findings cite", () => {
    file(cwd, "specs/a.md");
    file(cwd, "plans/b.md");
    const out = withAskDocs(
      ask("Review findings", "Which?", ["Now: x. See plan line 4."]),
      at,
    );
    expect(out.newestDocs).toEqual({ plan: `${W}/plans/b.md` });
  });

  it("gives a findings question with no kind nothing", () => {
    file(cwd, "specs/a.md");
    const p = ask("Review findings", "Which?", ["Fix none"]);
    expect(withAskDocs(p, at)).toBe(p);
  });

  it("checks every question in the call", () => {
    file(cwd, "specs/a.md");
    const p = ask("Other", "Which?");
    p.questions.push(...ask("Spec", "Approve?").questions);
    expect(withAskDocs(p, at).newestDocs?.spec).toBe(`${W}/specs/a.md`);
  });

  it("leaves other prompts alone", () => {
    file(cwd, "specs/a.md");
    const spec = ask("Spec", "Approve?");
    const others: AskPrompt[] = [
      ask("Other", "Approve docs/superpowers/specs/a.md?"),
      { ...spec, fromApp: undefined },
      { ...spec, source: "confirm" },
      { ...spec, questions: [] },
    ];
    for (const p of others) expect(withAskDocs(p, at)).toBe(p);
    expect(withAskDocs(spec, null)).toBe(spec);
  });

  it("does not throw on a missing folder", () => {
    const p = ask("Spec", "Approve docs/superpowers/specs/a.md?");
    expect(withAskDocs(p, at)).toBe(p);
  });

  it("gives nothing for a file outside the root", () => {
    const sibling = path.join(base, "other");
    file(sibling, "specs/a.md");
    const p = ask("Spec", "Approve docs/superpowers/specs/a.md?");
    expect(withAskDocs(p, { cwd: sibling, root, vault: false })).toBe(p);
    const unnamed = ask("Spec", "Approve?");
    expect(withAskDocs(unnamed, { cwd: sibling, root, vault: false })).toBe(
      unnamed,
    );
  });
});
