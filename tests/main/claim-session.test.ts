import { describe, expect, it } from "vitest";
import { claimSession } from "../../src/main/claim-session";
import { createSessionRegistry } from "../../src/main/sessions";

function registryWithLive(workspaceId: string, labels: string[]) {
  const reg = createSessionRegistry();
  for (const label of labels)
    reg.add({
      key: `${workspaceId}#${label}`,
      workspaceId,
      label,
      cwd: "D:\\repo",
      worktree: true,
      delegated: false,
    });
  return reg;
}

const ORDER = ["first", "second", "third", "fourth", "fifth", "sixth"];

describe("claimSession", () => {
  it("claims a fifth session in one workspace", () => {
    const reg = registryWithLive("w", ORDER.slice(0, 4));
    const claim = claimSession(reg, "w", {}, []);
    expect(claim.launching).toBe(false);
    expect(claim.key.startsWith("w#")).toBe(true);
    expect(reg.reserved("w").map((r) => r.key)).toContain(claim.key);
  });

  it("claims a twelfth", () => {
    const taken = Array.from({ length: 11 }, (_, i) => `s${i}`);
    const folders = ["first"];
    const reg = registryWithLive("w", taken);
    const claim = claimSession(reg, "w", {}, folders);
    expect(claim.launching).toBe(false);
    expect(claim.key.startsWith("w#")).toBe(true);
    expect([...taken, ...folders]).not.toContain(claim.label);
    expect(reg.reserved("w").map((r) => r.key)).toContain(claim.key);
  });

  it("a key already launching is a no-op", () => {
    const reg = createSessionRegistry();
    const first = claimSession(reg, "w", { label: "rev" }, []);
    const second = claimSession(reg, "w", { label: "rev" }, []);
    expect(first.launching).toBe(false);
    expect(second.launching).toBe(true);
    expect(second.key).toBe(first.key);
  });

  it("unique picks a free label", () => {
    const reg = registryWithLive("w", ["rev"]);
    const claim = claimSession(reg, "w", { label: "rev", unique: true }, []);
    expect(claim.label).toBe("rev-2");
  });
});
