import { describe, expect, it } from "vitest";
import {
  approvedDocClose,
  docKindOf,
  docPreviewId,
  docWriteOf,
  notePathOf,
} from "../../src/renderer/ui/ask-doc";
import type { AskDocs } from "../../src/renderer/ui/ask-doc";
import type { PreviewTarget } from "../../src/renderer/preview/preview-target";
import type { ToolEvent } from "../../src/shared/types";

function event(
  tool: ToolEvent["tool"],
  phase: ToolEvent["phase"],
  nodeId: string,
): ToolEvent {
  return {
    sessionId: "s",
    workspaceId: "w",
    sessionKey: "k",
    phase,
    tool,
    nodeIds: [nodeId],
    ts: 1,
  };
}

describe("docKindOf", () => {
  it("matches spec and plan headers regardless of case and padding", () => {
    expect(docKindOf("Spec")).toBe("spec");
    expect(docKindOf(" spec ")).toBe("spec");
    expect(docKindOf("PLAN")).toBe("plan");
  });

  it("reads the <kind> gate form", () => {
    expect(docKindOf("Spec gate")).toBe("spec");
    expect(docKindOf(" PLAN GATE ")).toBe("plan");
    expect(docKindOf("Spec review")).toBeNull();
    expect(docKindOf("Specs gate")).toBeNull();
    expect(docKindOf("gate")).toBeNull();
  });

  it("reads the release note header and its gate form", () => {
    expect(docKindOf("Release note")).toBe("release");
    expect(docKindOf("release note gate")).toBe("release");
    expect(docKindOf(" RELEASE NOTE ")).toBe("release");
    expect(docKindOf("Release")).toBeNull();
    expect(docKindOf("Plan gate")).toBe("plan");
  });

  it("rejects other headers", () => {
    expect(docKindOf("Specs")).toBeNull();
    expect(docKindOf("")).toBeNull();
    expect(docKindOf("Close signal")).toBeNull();
  });
});

describe("docWriteOf in a code workspace", () => {
  const id = "docs/superpowers/specs/2026-10-27-a-design.md";

  it("recognises a post Write of a spec", () => {
    expect(docWriteOf(event("Write", "post", id), false)).toEqual({
      kind: "spec",
      nodeId: id,
    });
  });

  it("accepts an upper-case .md extension", () => {
    const upper = "docs/superpowers/specs/A.MD";
    expect(docWriteOf(event("Write", "post", upper), false)?.nodeId).toBe(
      upper,
    );
  });

  it("recognises a post Edit of a plan", () => {
    const planId = "docs/superpowers/plans/p.md";
    expect(docWriteOf(event("Edit", "post", planId), false)).toEqual({
      kind: "plan",
      nodeId: planId,
    });
  });

  it("ignores pre events and reads", () => {
    expect(docWriteOf(event("Write", "pre", id), false)).toBeNull();
    expect(docWriteOf(event("Read", "post", id), false)).toBeNull();
  });

  it("ignores nested folders and non-markdown files", () => {
    expect(
      docWriteOf(
        event("Write", "post", "docs/superpowers/specs/sub/a.md"),
        false,
      ),
    ).toBeNull();
    expect(
      docWriteOf(event("Write", "post", "docs/superpowers/specs/a.ts"), false),
    ).toBeNull();
  });
});

describe("docWriteOf in a vault workspace", () => {
  it("accepts an extensionless id whose name holds dots", () => {
    const id = "docs/superpowers/specs/2026-09-01-v0.4.4-a-design";
    expect(docWriteOf(event("Write", "post", id), true)).toEqual({
      kind: "spec",
      nodeId: id,
    });
  });
});

describe("docPreviewId", () => {
  it("re-adds the worktree folder the event id dropped", () => {
    expect(docPreviewId("docs/superpowers/plans/p.md", "t1")).toBe(
      ".worktrees/t1/docs/superpowers/plans/p.md",
    );
  });

  it("leaves the id alone outside a worktree", () => {
    expect(docPreviewId("docs/superpowers/plans/p.md", null)).toBe(
      "docs/superpowers/plans/p.md",
    );
  });
});

describe("notePathOf", () => {
  it.each([
    [
      String.raw`Note at C:\Users\s\AppData\Local\Temp\rn-0.7.0.md. Approve?`,
      String.raw`C:\Users\s\AppData\Local\Temp\rn-0.7.0.md`,
    ],
    ["see C:/tmp/rn.md", "C:/tmp/rn.md"],
    ["see (C:/tmp/rn.md), ok", "C:/tmp/rn.md"],
    ["file /tmp/rn.txt", "/tmp/rn.txt"],
    ["no path here", null],
    ["repo D:/data/x/CHANGELOG.md and note C:/tmp/rn.md", "C:/tmp/rn.md"],
    ["C:/Temp/release note.md", null],
    ["see docs/changelog.md", null],
    ["see https://example.com/notes/x.md", null],
    ["note C:/tmp/rn.md then https://x.io/a.md", "C:/tmp/rn.md"],
    ["/tmp/rn.txt", "/tmp/rn.txt"],
  ])("finds the path in %j", (text, expected) => {
    expect(notePathOf(text)).toBe(expected);
  });
});

describe("approvedDocClose", () => {
  const docs = {
    spec: "docs/superpowers/specs/a.md",
    plan: "docs/superpowers/plans/a.md",
  };
  const spec = { workspaceId: "d:/r", nodeId: docs.spec };
  const yes = (header: string, label: string) => [{ header, label }];

  it("closes on Spec → Approve for that session's spec", () => {
    expect(approvedDocClose(yes("Spec", "Approve"), docs, "d:/r", spec)).toBe(
      true,
    );
  });

  it("closes on Spec gate → Approve", () => {
    expect(
      approvedDocClose(yes("Spec gate", "Approve"), docs, "d:/r", spec),
    ).toBe(true);
  });

  it("closes on plan → Approve (Recommended)", () => {
    expect(
      approvedDocClose(yes("plan", "Approve (Recommended)"), docs, "d:/r", {
        workspaceId: "d:/r",
        nodeId: docs.plan,
      }),
    ).toBe(true);
  });

  it.each([
    ["Review in browser", yes("Spec", "Review in browser"), docs, "d:/r", spec],
    ["another header", yes("Other", "Approve"), docs, "d:/r", spec],
    ["no answers", [], docs, "d:/r", spec],
    ["no preview", yes("Spec", "Approve"), docs, "d:/r", null],
    [
      "a different file",
      yes("Spec", "Approve"),
      docs,
      "d:/r",
      { workspaceId: "d:/r", nodeId: "src/a.ts" },
    ],
    ["a different workspace", yes("Spec", "Approve"), docs, "d:/other", spec],
    [
      "no doc of that kind",
      yes("Spec", "Approve"),
      { plan: docs.plan },
      "d:/r",
      spec,
    ],
    ["no docs at all", yes("Spec", "Approve"), undefined, "d:/r", spec],
  ])("keeps it for %s", (_name, answers, d, ws, preview) => {
    expect(approvedDocClose(answers, d, ws, preview)).toBe(false);
  });
});

describe("approvedDocClose for a release note", () => {
  const docs = { release: "C:/tmp/rn.md" };
  const yes = (label: string) => [{ header: "Release note", label }];

  it("closes the path preview of the note on Approve", () => {
    expect(
      approvedDocClose(yes("Approve"), docs, "d:/r", { path: "C:/tmp/rn.md" }),
    ).toBe(true);
  });

  it.each([
    ["Edit", yes("Edit"), { path: "C:/tmp/rn.md" }],
    ["another file", yes("Approve"), { path: "C:/tmp/other.md" }],
    [
      "a node preview",
      yes("Approve"),
      { workspaceId: "d:/r", nodeId: "C:/tmp/rn.md" },
    ],
  ])("keeps it for %s", (_name, answers, preview) => {
    expect(approvedDocClose(answers, docs, "d:/r", preview)).toBe(false);
  });

  it("never lets a spec approval close a path preview", () => {
    expect(
      approvedDocClose(
        [{ header: "Spec", label: "Approve" }],
        { spec: "C:/tmp/rn.md" },
        "d:/r",
        { path: "C:/tmp/rn.md" },
      ),
    ).toBe(false);
  });
});

describe("approvedDocClose for a review findings answer", () => {
  const docs = {
    spec: "docs/superpowers/specs/a.md",
    plan: "docs/superpowers/plans/a.md",
  };
  const at = (nodeId: string, workspaceId = "d:/r") => ({
    workspaceId,
    nodeId,
  });
  const close = (
    headers: string[],
    d: AskDocs | undefined,
    preview: PreviewTarget | null,
  ) => approvedDocClose([], d, "d:/r", preview, headers);

  it.each([
    ["the spec", ["Review findings"], docs, at(docs.spec)],
    ["the plan", ["Review findings"], docs, at(docs.plan)],
    ["another case and padding", [" review FINDINGS "], docs, at(docs.spec)],
    ["mixed headers", ["Spec", "Review findings"], docs, at(docs.spec)],
    [
      "a worktree id",
      ["Review findings"],
      { spec: ".worktrees/x/docs/superpowers/specs/a.md" },
      at(".worktrees/x/docs/superpowers/specs/a.md"),
    ],
  ])("closes %s", (_n, headers, d, preview) => {
    expect(close(headers, d, preview)).toBe(true);
  });

  it.each([
    ["another file", ["Review findings"], docs, at("src/a.ts")],
    ["another workspace", ["Review findings"], docs, at(docs.spec, "d:/other")],
    [
      "only a plan recorded",
      ["Review findings"],
      { plan: docs.plan },
      at(docs.spec),
    ],
    ["no docs", ["Review findings"], undefined, at(docs.spec)],
    ["a path target", ["Review findings"], docs, { path: "C:/tmp/rn.md" }],
    ["no preview", ["Review findings"], docs, null],
    ["no findings header", ["Spec"], docs, at(docs.spec)],
  ])("keeps %s", (_n, headers, d, preview) => {
    expect(close(headers, d, preview)).toBe(false);
  });
});
