import { describe, expect, it } from "vitest";
import { buildReview, HUB_IMPORTERS } from "../../src/main/review-graph";
import type { VaultGraph } from "../../src/shared/types";

function makeGraph(
  nodes: string[],
  edges: Array<[string, string]>,
): VaultGraph {
  return {
    nodes: nodes.map((id) => ({ id, type: "note" })),
    edges: edges.map(([source, target]) => ({ source, target })),
  };
}

describe("buildReview", () => {
  it("lists unread importers", () => {
    const graph = makeGraph(
      ["a", "b", "c"],
      [
        ["b", "a"],
        ["c", "a"],
      ],
    );
    const r = buildReview(
      [{ id: "a", status: "modified" }],
      graph,
      new Set(["b"]),
    );
    expect(r.affectedTotal).toBe(2);
    expect(r.unreadTotal).toBe(1);
    expect(r.unread).toEqual([{ id: "c", imports: ["a"] }]);
    expect(r.noIndex).toBe(false);
    expect(r.noReads).toBe(false);
  });

  it("leaves tests out", () => {
    const graph = makeGraph(
      [
        "src/a.ts",
        "src/b.ts",
        "tests/a.test.ts",
        "test/a.ts",
        "src/__tests__/a.ts",
        "e2e/a.ts",
        "src/x.spec.ts",
      ],
      [
        ["src/b.ts", "src/a.ts"],
        ["tests/a.test.ts", "src/a.ts"],
        ["test/a.ts", "src/a.ts"],
        ["src/__tests__/a.ts", "src/a.ts"],
        ["e2e/a.ts", "src/a.ts"],
      ],
    );
    const r = buildReview(
      [
        { id: "src/a.ts", status: "modified" },
        { id: "src/x.spec.ts", status: "added" },
      ],
      graph,
      new Set(),
    );
    expect(r.changed).toEqual([{ id: "src/a.ts", status: "modified" }]);
    expect(r.changedTests).toBe(1);
    expect(r.affectedTotal).toBe(1);
    expect(r.unreadTotal).toBe(1);
    expect(r.unread).toEqual([{ id: "src/b.ts", imports: ["src/a.ts"] }]);
  });

  it("does not list a changed importer as affected", () => {
    const graph = makeGraph(
      ["a.ts", "b.ts", "c.ts"],
      [
        ["b.ts", "a.ts"],
        ["c.ts", "a.ts"],
      ],
    );
    const r = buildReview(
      [
        { id: "a.ts", status: "modified" },
        { id: "b.ts", status: "modified" },
      ],
      graph,
      new Set(),
    );
    expect(r.affectedTotal).toBe(1);
    expect(r.unreadTotal).toBe(1);
    expect(r.unread).toEqual([{ id: "c.ts", imports: ["a.ts"] }]);
  });

  it("ignores letter case when matching a read", () => {
    const graph = makeGraph(
      ["src/a.ts", "src/b.ts"],
      [["src/b.ts", "src/a.ts"]],
    );
    const r = buildReview(
      [{ id: "src/a.ts", status: "modified" }],
      graph,
      new Set(["SRC/B.ts"]),
    );
    expect(r.affectedTotal).toBe(1);
    expect(r.unreadTotal).toBe(0);
    expect(r.unread).toEqual([]);
  });

  it("folds a shared file", () => {
    const importers = Array.from(
      { length: HUB_IMPORTERS + 1 },
      (_, i) => `u${String(i).padStart(2, "0")}.ts`,
    );
    const edges: Array<[string, string]> = [
      ...importers.map((u): [string, string] => [u, "types.ts"]),
      [importers[0], "a.ts"],
    ];
    const graph = makeGraph(["types.ts", "a.ts", ...importers], edges);
    const r = buildReview(
      [
        { id: "types.ts", status: "modified" },
        { id: "a.ts", status: "modified" },
      ],
      graph,
      new Set(),
    );
    expect(r.hubs).toEqual([{ id: "types.ts", unread: 26 }]);
    expect(r.unread).toEqual([
      { id: importers[0], imports: ["a.ts", "types.ts"] },
    ]);
    expect(r.unreadTotal).toBe(26);

    const exact = importers.slice(0, HUB_IMPORTERS);
    const graphAtLimit = makeGraph(
      ["types.ts", ...exact],
      exact.map((u) => [u, "types.ts"]),
    );
    const rAtLimit = buildReview(
      [{ id: "types.ts", status: "modified" }],
      graphAtLimit,
      new Set(),
    );
    expect(rAtLimit.hubs).toEqual([]);
    expect(rAtLimit.unread).toHaveLength(HUB_IMPORTERS);
  });

  it("folds a shared file whose importers were partly read", () => {
    const importers = Array.from(
      { length: HUB_IMPORTERS + 1 },
      (_, i) => `u${i}.ts`,
    );
    const r = buildReview(
      [{ id: "types.ts", status: "modified" }],
      makeGraph(
        ["types.ts", ...importers],
        importers.map((u) => [u, "types.ts"]),
      ),
      new Set(importers.slice(0, 20)),
    );
    expect(r.hubs).toEqual([{ id: "types.ts", unread: 6 }]);
    expect(r.unread).toEqual([]);
    expect(r.unreadTotal).toBe(6);
  });

  it("counts a file once that imports two hubs", () => {
    const onlyH1 = Array.from({ length: HUB_IMPORTERS }, (_, i) => `a${i}.ts`);
    const onlyH2 = Array.from({ length: HUB_IMPORTERS }, (_, i) => `b${i}.ts`);
    const both = "shared.ts";
    const edges: Array<[string, string]> = [
      ...onlyH1.map((u): [string, string] => [u, "h1.ts"]),
      ...onlyH2.map((u): [string, string] => [u, "h2.ts"]),
      [both, "h1.ts"],
      [both, "h2.ts"],
    ];
    const graph = makeGraph(
      ["h1.ts", "h2.ts", both, ...onlyH1, ...onlyH2],
      edges,
    );
    const r = buildReview(
      [
        { id: "h1.ts", status: "modified" },
        { id: "h2.ts", status: "modified" },
      ],
      graph,
      new Set(),
    );
    expect(r.hubs).toHaveLength(2);
    expect(r.affectedTotal).toBe(HUB_IMPORTERS * 2 + 1);
    expect(r.unreadTotal).toBe(HUB_IMPORTERS * 2 + 1);
    expect(r.unread).toEqual([]);
  });

  it("keeps edges between shown files only", () => {
    const importers = Array.from(
      { length: HUB_IMPORTERS + 1 },
      (_, i) => `u${String(i).padStart(2, "0")}.ts`,
    );
    const edges: Array<[string, string]> = [
      ...importers.map((u): [string, string] => [u, "types.ts"]),
      [importers[0], "a.ts"],
      ["read.ts", "a.ts"],
      ["a.ts", "types.ts"],
      ["unrelated.ts", "other.ts"],
    ];
    const graph = makeGraph(
      ["types.ts", "a.ts", "read.ts", "unrelated.ts", "other.ts", ...importers],
      edges,
    );
    const r = buildReview(
      [
        { id: "types.ts", status: "modified" },
        { id: "a.ts", status: "modified" },
      ],
      graph,
      new Set(["read.ts"]),
    );
    expect(r.edges).toEqual(
      expect.arrayContaining([
        { source: importers[0], target: "a.ts" },
        { source: importers[0], target: "types.ts" },
        { source: "a.ts", target: "types.ts" },
      ]),
    );
    expect(r.edges).toHaveLength(3);
  });

  it("counts a repeated edge once", () => {
    const graph = makeGraph(
      ["a.ts", "b.ts"],
      [
        ["b.ts", "a.ts"],
        ["b.ts", "a.ts"],
      ],
    );
    const r = buildReview(
      [{ id: "a.ts", status: "modified" }],
      graph,
      new Set(),
    );
    expect(r.affectedTotal).toBe(1);
    expect(r.unreadTotal).toBe(1);
    expect(r.unread).toEqual([{ id: "b.ts", imports: ["a.ts"] }]);
    expect(r.edges).toEqual([{ source: "b.ts", target: "a.ts" }]);
  });

  it("says when there is no index", () => {
    const r = buildReview(
      [
        { id: "a.ts", status: "modified" },
        { id: "a.test.ts", status: "modified" },
      ],
      null,
      new Set(["b.ts"]),
    );
    expect(r.noIndex).toBe(true);
    expect(r.affectedTotal).toBe(0);
    expect(r.unreadTotal).toBe(0);
    expect(r.unread).toEqual([]);
    expect(r.hubs).toEqual([]);
    expect(r.edges).toEqual([]);
    expect(r.changed).toEqual([{ id: "a.ts", status: "modified" }]);
    expect(r.changedTests).toBe(1);
  });

  it("says when nothing was read", () => {
    const graph = makeGraph(["a.ts", "b.ts"], [["b.ts", "a.ts"]]);
    const r = buildReview(
      [{ id: "a.ts", status: "modified" }],
      graph,
      new Set(),
    );
    expect(r.noReads).toBe(true);
  });

  it("sorts unread by number of imports descending then by id", () => {
    const graph = makeGraph(
      ["a.ts", "b.ts", "z.ts", "m.ts", "c.ts"],
      [
        ["z.ts", "a.ts"],
        ["z.ts", "b.ts"],
        ["m.ts", "a.ts"],
        ["c.ts", "a.ts"],
      ],
    );
    const r = buildReview(
      [
        { id: "a.ts", status: "modified" },
        { id: "b.ts", status: "modified" },
      ],
      graph,
      new Set(),
    );
    expect(r.unread).toEqual([
      { id: "z.ts", imports: ["a.ts", "b.ts"] },
      { id: "c.ts", imports: ["a.ts"] },
      { id: "m.ts", imports: ["a.ts"] },
    ]);
  });
});
