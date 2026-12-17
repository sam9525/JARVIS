import { describe, expect, it } from "vitest";
import { agentById } from "../../../src/main/agents";

describe("agent registry", () => {
  it("codex has no trust read but can trust a root", () => {
    expect(agentById("codex").trusted).toBeUndefined();
    expect(agentById("codex").trustRoot).toBeTypeOf("function");
  });
});
