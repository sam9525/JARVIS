import { describe, it, expect } from "vitest";
import { reconcileWorkspaces } from "../../src/main/workspace-reconcile";
import type { Workspace } from "../../src/shared/types";

const ws = (id: string, over: Partial<Workspace> = {}): Workspace => ({
  id,
  name: id,
  rootPath: id,
  kind: "code",
  sourceId: "gitnexus",
  ...over,
});

const vault = ws("d:/vault", { kind: "vault", sourceId: "vault" });
const never = () => false;

describe("reconcileWorkspaces", () => {
  it("adds a new registry repo", () => {
    const a = ws("d:/a");
    const b = ws("d:/b");
    const live = [vault, a];
    expect(reconcileWorkspaces(live, [vault, a, b], never)).toBe(true);
    expect(live.map((w) => w.id)).toEqual([vault.id, a.id, b.id]);
  });

  it("keeps the array identity", () => {
    const live = [vault, ws("d:/a")];
    const ref = live;
    reconcileWorkspaces(live, [vault, ws("d:/a"), ws("d:/b")], never);
    expect(live).toBe(ref);
    expect(live).toHaveLength(3);
  });

  it("renames in place", () => {
    const origA = ws("d:/a");
    const live = [vault, origA];
    const changed = reconcileWorkspaces(
      live,
      [vault, ws("d:/a", { name: "a2" })],
      never,
    );
    expect(changed).toBe(true);
    expect(live[1]).toBe(origA);
    expect(origA.name).toBe("a2");
  });

  it("counts a sourceId change as a change", () => {
    const a = ws("d:/a");
    const live = [vault, a];
    expect(
      reconcileWorkspaces(
        live,
        [vault, ws("d:/a", { sourceId: "graphify" })],
        never,
      ),
    ).toBe(true);
    expect(a.sourceId).toBe("graphify");
  });

  it("removes a repo gone from the registry", () => {
    const a = ws("d:/a");
    const live = [vault, a, ws("d:/b")];
    expect(reconcileWorkspaces(live, [vault, a], never)).toBe(true);
    expect(live.map((w) => w.id)).toEqual([vault.id, a.id]);
  });

  it("keeps a busy repo", () => {
    const a = ws("d:/a");
    const b = ws("d:/b");
    const live = [vault, a, b];
    reconcileWorkspaces(live, [vault, a], (id) => id === b.id);
    expect(live).toContain(b);
    expect(reconcileWorkspaces(live, [vault, a], never)).toBe(true);
    expect(live).not.toContain(b);
  });

  it("never removes vault, isSelf or scratch", () => {
    const self = ws("d:/self", { isSelf: true });
    const scratch = ws("d:/scratch", { isScratch: true });
    const live = [vault, self, scratch];
    expect(reconcileWorkspaces(live, [], never)).toBe(false);
    expect(live).toEqual([vault, self, scratch]);
  });

  it("reports no change", () => {
    const live = [vault, ws("d:/a")];
    const fresh = [vault, ws("d:/a")];
    expect(reconcileWorkspaces(live, fresh, never)).toBe(false);
    reconcileWorkspaces(live, fresh, never);
    expect(live).toHaveLength(2);
  });
});
