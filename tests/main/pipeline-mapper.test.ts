import { describe, it, expect } from "vitest";
import {
  gateQuestion,
  nextPipeline,
  peerOpened,
  pipelineSignal,
  planKey,
  type PipelineSignal,
} from "../../src/main/pipeline-mapper";
import { buildWorkspaces } from "../../src/main/workspaces";
import type { RawHookEvent } from "../../src/main/event-mapper";
import type { Pipeline, PipelineStep } from "../../src/shared/types";

const workspaces = buildWorkspaces("D:\\vault", [
  { name: "proj", path: "D:\\proj" },
]);
const base: RawHookEvent = { session_id: "s1", cwd: "D:\\vault" };

function sig(extra: Partial<RawHookEvent>): PipelineSignal {
  const s = pipelineSignal({ ...base, ...extra }, workspaces);
  if (!s) throw new Error("no signal");
  return s;
}

const pipe = (step: PipelineStep, extra: Partial<Pipeline> = {}): Pipeline => ({
  sessionKey: "k",
  workspaceId: "w",
  sessionId: "s1",
  step,
  from: step,
  ts: 0,
  ...extra,
});

const skill = (name: string) =>
  sig({
    hook_event_name: "PreToolUse",
    tool_name: "Skill",
    tool_input: { skill: name },
  });

const gateAsk = (header: string, labels: string[]) =>
  sig({
    hook_event_name: "PreToolUse",
    tool_name: "AskUserQuestion",
    tool_input: {
      questions: [
        {
          question: "Q?",
          header,
          multiSelect: false,
          options: labels.map((label) => ({ label, description: "" })),
        },
      ],
    },
  });

const answered = (header: string, labels: string[], answer: string) =>
  sig({
    hook_event_name: "PostToolUse",
    tool_name: "AskUserQuestion",
    tool_input: {
      questions: [
        {
          question: "Q?",
          header,
          multiSelect: false,
          options: labels.map((label) => ({ label, description: "" })),
        },
      ],
      answers: { "Q?": answer },
    },
  });

const bash = (command: string) =>
  sig({
    hook_event_name: "PreToolUse",
    tool_name: "Bash",
    tool_input: { command },
  });

const file = (tool: string, file_path: string) =>
  sig({
    hook_event_name: "PreToolUse",
    tool_name: tool,
    tool_input: { file_path },
  });

const step = (r: ReturnType<typeof nextPipeline>) =>
  r && r !== "clear" ? r.step : r;

describe("pipelineSignal", () => {
  it("is null without a session id or a workspace", () => {
    expect(pipelineSignal({ cwd: "D:\\vault" }, workspaces)).toBeNull();
    expect(
      pipelineSignal({ session_id: "s1", cwd: "C:\\elsewhere" }, workspaces),
    ).toBeNull();
  });

  it("is untagged without jarvis_session", () => {
    expect(sig({}).tagged).toBe(false);
  });

  it("is tagged when jarvis_session equals the resolved key", () => {
    const s = sig({ jarvis_session: "d:/vault#tab 2" });
    expect(s.key).toBe("d:/vault#tab 2");
    expect(s.tagged).toBe(true);
  });
});

describe("nextPipeline", () => {
  it("ignores a skill or gate header named like an Object prototype key", () => {
    expect(nextPipeline(undefined, skill("constructor"), 1)).toBeUndefined();
    expect(
      nextPipeline(undefined, gateAsk("toString", ["a", "b"]), 1),
    ).toBeUndefined();
  });

  it("clears on a new non-compact SessionStart", () => {
    const r = nextPipeline(
      pipe("build"),
      sig({
        hook_event_name: "SessionStart",
        source: "startup",
        session_id: "s2",
      }),
      1,
    );
    expect(r).toBe("clear");
  });

  it("keeps the row on a compact SessionStart", () => {
    const r = nextPipeline(
      pipe("build"),
      sig({ hook_event_name: "SessionStart", source: "compact" }),
      1,
    );
    expect(r).toBeUndefined();
  });

  it("clears when another session's event maps to no step", () => {
    const r = nextPipeline(
      pipe("build"),
      sig({ session_id: "s2", hook_event_name: "Stop" }),
      1,
    );
    expect(r).toBe("clear");
  });

  it("starts a new pipeline when another session's event maps to a step", () => {
    const r = nextPipeline(
      pipe("build", { plan: "docs/superpowers/plans/a.md" }),
      {
        ...skill("superpowers:brainstorming"),
        raw: { ...skill("brainstorming").raw, session_id: "s2" },
      },
      7,
    );
    expect(r).toMatchObject({
      step: "spec",
      from: "spec",
      sessionId: "s2",
      ts: 7,
    });
    expect((r as Pipeline).plan).toBeUndefined();
  });

  it("Spec skill creates a pipeline at spec", () => {
    const r = nextPipeline(undefined, skill("superpowers:brainstorming"), 3);
    expect(r).toMatchObject({
      step: "spec",
      from: "spec",
      ts: 3,
      sessionId: "s1",
      sessionKey: "d:/vault",
    });
  });

  it("bare skill name maps like the prefixed one", () => {
    expect(step(nextPipeline(undefined, skill("writing-plans"), 1))).toBe(
      "plan",
    );
  });

  it("Plan skill sets plan and clears the build binding", () => {
    const r = nextPipeline(
      pipe("build", {
        plan: "docs/superpowers/plans/a.md",
        planLocked: true,
        build: { done: 1, total: 2 },
        buildStartedAt: 4,
      }),
      skill("writing-plans"),
      9,
    ) as Pipeline;
    expect(r.step).toBe("plan");
    expect(r.plan).toBeUndefined();
    expect(r.planLocked).toBeUndefined();
    expect(r.build).toBeUndefined();
    expect(r.buildStartedAt).toBeUndefined();
    expect(r.from).toBe("plan");
  });

  it("going back lowers from", () => {
    const r = nextPipeline(
      pipe("build"),
      skill("writing-plans"),
      1,
    ) as Pipeline;
    expect(r.from).toBe("plan");
  });

  it("Build skill sets the clock and locks the plan once", () => {
    const first = nextPipeline(
      pipe("plan"),
      skill("executing-plans"),
      5,
    ) as Pipeline;
    expect(first).toMatchObject({
      step: "build",
      buildStartedAt: 5,
      planLocked: true,
    });
    const again = nextPipeline(first, skill("executing-plans"), 99) as Pipeline;
    expect(again.buildStartedAt).toBe(5);
  });

  it("approve then skill sets the build clock once", () => {
    const gate = nextPipeline(
      pipe("plan-gate"),
      answered("Plan", ["Approve", "Review in browser"], "Approve"),
      1,
    ) as Pipeline;
    expect(gate.step).toBe("build");
    const r = nextPipeline(gate, skill("executing-plans"), 5) as Pipeline;
    expect(r.buildStartedAt).toBe(1);
  });

  it("question gates map to their steps", () => {
    expect(
      step(
        nextPipeline(
          pipe("spec"),
          gateAsk("Spec", ["Approve", "Review in browser"]),
          1,
        ),
      ),
    ).toBe("spec-gate");
    expect(
      step(
        nextPipeline(
          pipe("plan"),
          gateAsk("Plan", ["Approve", "Review in browser"]),
          1,
        ),
      ),
    ).toBe("plan-gate");
    expect(
      step(
        nextPipeline(
          pipe("build"),
          gateAsk("Manual check", ["Checked, merge", "Merge, check later"]),
          1,
        ),
      ),
    ).toBe("manual-check");
  });

  it("first seen at the Plan gate", () => {
    const r = nextPipeline(
      undefined,
      gateAsk("Plan", ["Approve", "Review in browser"]),
      1,
    );
    expect(r).toMatchObject({ step: "plan-gate", from: "plan-gate" });
  });

  it("a Spec header with other options is not the gate", () => {
    expect(
      nextPipeline(pipe("spec"), gateAsk("Spec", ["Yes", "No"]), 1),
    ).toBeUndefined();
  });

  it("Spec gate Approve goes to plan", () => {
    const r = nextPipeline(
      pipe("spec-gate"),
      answered("Spec", ["Approve", "Review in browser"], "Approve"),
      1,
    );
    expect(step(r)).toBe("plan");
  });

  it("a non-Approve answer keeps the gate", () => {
    const r = nextPipeline(
      pipe("spec-gate"),
      answered("Spec", ["Approve", "Review in browser"], "Review in browser"),
      1,
    );
    expect(r).toBeUndefined();
  });

  it("git merge --ff-only at manual-check goes to merge", () => {
    expect(
      step(
        nextPipeline(
          pipe("manual-check"),
          bash("git merge --ff-only feature/x"),
          1,
        ),
      ),
    ).toBe("merge");
  });

  it("worktree form", () => {
    expect(
      step(
        nextPipeline(
          pipe("manual-check"),
          bash("git -C D:/repo merge --ff-only feature/x"),
          1,
        ),
      ),
    ).toBe("merge");
    expect(
      step(
        nextPipeline(
          pipe("manual-check"),
          bash('git -C "D:/my repo" merge --ff-only feature/x'),
          1,
        ),
      ),
    ).toBe("merge");
  });

  it("a worktree detaching after its manual check waits at merge", () => {
    expect(
      step(nextPipeline(pipe("manual-check"), bash("git switch --detach"), 1)),
    ).toBe("merge");
  });

  it.each(["build", "plan-gate"] as const)(
    "detach at %s changes nothing",
    (s) => {
      expect(
        nextPipeline(pipe(s), bash("git switch --detach"), 1),
      ).toBeUndefined();
    },
  );

  it("a non-git merge text does not count", () => {
    expect(
      nextPipeline(
        pipe("manual-check"),
        bash('grep "merge --ff-only" notes.md'),
        1,
      ),
    ).toBeUndefined();
  });

  it("merge outside manual-check does not count", () => {
    expect(
      nextPipeline(pipe("build"), bash("git merge --ff-only feature/x"), 1),
    ).toBeUndefined();
  });

  it("refused merge stays at merge", () => {
    const p = nextPipeline(
      pipe("manual-check"),
      bash("git merge --ff-only feature/x"),
      1,
    ) as Pipeline;
    expect(p.step).toBe("merge");
    const r = nextPipeline(
      p,
      answered("Merge", ["Merge it", "Stop here"], "Stop here"),
      2,
    );
    expect(r).toBeUndefined();
  });

  it("Write or Read of a plan binds it, step unchanged", () => {
    const r = nextPipeline(
      pipe("plan"),
      file("Write", "D:\\R\\docs\\superpowers\\plans\\A.md"),
      1,
    ) as Pipeline;
    expect(r.plan).toBe("docs/superpowers/plans/a.md");
    expect(r.step).toBe("plan");
    const read = nextPipeline(
      pipe("plan-review"),
      file("Read", "D:/R/docs/superpowers/plans/b.md"),
      1,
    ) as Pipeline;
    expect(read.plan).toBe("docs/superpowers/plans/b.md");
  });

  it("a plan file with no pipeline does nothing", () => {
    expect(
      nextPipeline(
        undefined,
        file("Write", "D:/R/docs/superpowers/plans/a.md"),
        1,
      ),
    ).toBeUndefined();
  });

  it("locked plan ignores later plan Reads", () => {
    const locked = pipe("build", {
      plan: "docs/superpowers/plans/a.md",
      planLocked: true,
    });
    expect(
      nextPipeline(locked, file("Read", "D:/R/docs/superpowers/plans/b.md"), 1),
    ).toBeUndefined();
  });

  it("anything else is no change", () => {
    expect(
      nextPipeline(pipe("build"), sig({ hook_event_name: "Stop" }), 1),
    ).toBeUndefined();
  });
});

describe("peerOpened", () => {
  it("moves spec and plan to their review steps", () => {
    expect(peerOpened(pipe("spec"), 4)).toMatchObject({
      step: "spec-review",
      ts: 4,
    });
    expect(peerOpened(pipe("plan"), 4)?.step).toBe("plan-review");
  });
  it("ignores other steps and no pipeline", () => {
    expect(peerOpened(pipe("build"), 4)).toBeUndefined();
    expect(peerOpened(undefined, 4)).toBeUndefined();
  });
});

describe("planKey", () => {
  it("normalises and cuts at docs/superpowers/plans/", () => {
    expect(planKey("D:\\R\\docs\\superpowers\\plans\\A.md")).toBe(
      "docs/superpowers/plans/a.md",
    );
    expect(planKey("D:/R/src/a.ts")).toBeUndefined();
  });
});

describe("gateQuestion", () => {
  it("returns undefined when the header matches and the options differ", () => {
    expect(
      gateQuestion(gateAsk("Manual check", ["Yes", "No"]).raw),
    ).toBeUndefined();
  });
});
