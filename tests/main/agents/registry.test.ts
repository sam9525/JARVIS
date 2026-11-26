import { describe, expect, it } from "vitest";
import { AGENTS, agentById } from "../../../src/main/agents";
import { claudeCommand } from "../../../src/main/agents/claude";

describe("agent registry", () => {
  it("falls back to claude for an unknown or absent id", () => {
    expect(agentById(undefined).id).toBe("claude");
    expect(agentById("nope").id).toBe("claude");
    expect(AGENTS.map((a) => a.id)).toContain("claude");
  });

  it("claude normalize returns the same object in an array", () => {
    const raw = { a: 1 };
    const out = agentById("claude").normalize(raw);
    expect(out).toHaveLength(1);
    expect(out[0]).toBe(raw);
  });

  it("claude command wraps claudeCommand", async () => {
    const cmd = await agentById("claude").command({
      dangerous: true,
      model: "opus",
      resume: false,
      forwardPath: "x",
      hooksRoot: "",
    });
    expect(cmd).toEqual(claudeCommand(true, "opus", false));
  });

  it("a read-only claude review launches in plan mode on Sonnet", async () => {
    const cmd = await agentById("claude").command({
      dangerous: false,
      model: "sonnet",
      resume: false,
      readOnly: true,
      forwardPath: "x",
      hooksRoot: "",
    });
    const args = cmd?.args ?? [];
    const mode = args.indexOf("--permission-mode");
    expect(args.slice(mode, mode + 2)).toEqual(["--permission-mode", "plan"]);
    const model = args.indexOf("--model");
    expect(args.slice(model, model + 2)).toEqual(["--model", "sonnet"]);
    expect(args).not.toContain("--dangerously-skip-permissions");
    // ExitPlanMode would end the turn on an approval card, and a Yes there
    // lifts plan mode
    const off = args.indexOf("--disallowedTools");
    expect(args.slice(off, off + 2)).toEqual([
      "--disallowedTools",
      "ExitPlanMode",
    ]);
  });

  it("a plain claude launch has no permission mode", () => {
    expect(claudeCommand(false, "opus", false).args).not.toContain(
      "--permission-mode",
    );
  });

  it("finds antigravity", () => {
    expect(agentById("antigravity").id).toBe("antigravity");
  });

  it("finds codex, which supports only resume", () => {
    const codex = agentById("codex");
    expect(codex.id).toBe("codex");
    const enabled = Object.entries(codex.features)
      .filter(([, on]) => on)
      .map(([name]) => name);
    expect(enabled).toEqual(["resume"]);
  });
});
