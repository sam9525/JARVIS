import { beforeEach, describe, expect, it, vi } from "vitest";

const ensureHooks = vi.fn(async () => true);
vi.mock("../../../src/main/hook-install", async (orig) => ({
  ...(await orig<typeof import("../../../src/main/hook-install")>()),
  ensureHooks: (...args: unknown[]) => ensureHooks(...(args as [])),
}));
vi.mock("../../../src/main/mcp-install", () => ({
  ensureMcp: vi.fn(async () => true),
}));

import { claudeAdapter } from "../../../src/main/agents/claude";

const forwardPath = "C:\\app\\hook\\forward.mjs";
const rule = 'Bash(node "C:/app/hook/session-tail.mjs" *)';

async function allowFor(ws: Record<string, unknown>) {
  ensureHooks.mockClear();
  await claudeAdapter.prepare!({
    cwd: "C:/ws",
    ws,
    forwardPath,
    mcpPath: "C:/mcp.mjs",
  } as never);
  return (ensureHooks.mock.calls[0] as unknown[])[2];
}

describe("claude prepare allow rules", () => {
  beforeEach(() => ensureHooks.mockClear());

  it("gives the vault workspace the session-tail rule", async () => {
    expect(await allowFor({ kind: "vault" })).toEqual([rule]);
  });

  it("gives the main-agent workspace the session-tail rule", async () => {
    expect(await allowFor({ kind: "vault", isSelf: true })).toEqual([rule]);
  });

  it.each([
    ["code", { kind: "code" }],
    ["scratch vault", { kind: "vault", isScratch: true }],
  ])("gives the %s workspace no rule", async (_n, ws) => {
    expect(await allowFor(ws)).toEqual([]);
  });
});
