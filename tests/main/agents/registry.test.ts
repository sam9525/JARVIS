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
    // each of these would stop the turn on a card with no Stop: ExitPlanMode
    // (a Yes lifts plan mode), AskUserQuestion and a non-allowlisted Bash
    const off = args.indexOf("--disallowedTools");
    expect(args.slice(off, off + 4)).toEqual([
      "--disallowedTools",
      "ExitPlanMode",
      "AskUserQuestion",
      "Bash",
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

describe("peer MCP config flag", () => {
  const CFG = "C:/userData/peer-mcp.json";
  const flag = (args: string[]) => {
    const i = args.indexOf("--mcp-config");
    return i === -1 ? null : args[i + 1];
  };

  it("a project session gets --mcp-config with the file path", () => {
    expect(flag(claudeCommand(false, "opus", "", false, CFG).args)).toBe(CFG);
  });

  it("puts it last, since --mcp-config takes every argument after it", () => {
    const args = claudeCommand(true, "opus", true, false, CFG).args;
    expect(args.slice(-5)).toEqual([
      "--allowedTools",
      "mcp__peer__jarvis_todo_add",
      "mcp__peer__jarvis_todo_chart",
      "--mcp-config",
      CFG,
    ]);
  });

  it("a read-only peer never gets it or the allowedTools flag", () => {
    const args = claudeCommand(false, "opus", false, true, CFG).args;
    expect(args).not.toContain("--mcp-config");
    expect(args).not.toContain("--allowedTools");
  });

  it("no config path means no flag", () => {
    const args = claudeCommand().args;
    expect(args).not.toContain("--mcp-config");
    expect(args).not.toContain("--allowedTools");
  });

  it("the claude adapter passes the path through, and drops it for a peer", async () => {
    const base = {
      dangerous: false,
      resume: false,
      forwardPath: "",
      hooksRoot: "",
    };
    const adapter = agentById("claude");
    const project = await adapter.command({ ...base, peerConfigPath: CFG });
    const peer = await adapter.command({
      ...base,
      readOnly: true,
      peerConfigPath: CFG,
    });
    expect(flag(project?.args ?? [])).toBe(CFG);
    expect(peer?.args).not.toContain("--mcp-config");
  });
});
