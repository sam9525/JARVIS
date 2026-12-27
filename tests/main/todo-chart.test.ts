import { afterEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseTodos } from "../../src/main/todos";
import type { ProposalStoreFs } from "../../src/main/todo-proposals";
import { chartPath, createChartStore } from "../../src/main/todo-chart";
import type { ProjectChart } from "../../src/shared/types";

const dirs: string[] = [];
function makeDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jc-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("chartPath", () => {
  it("places jarvis-todo-chart.json in userData", () => {
    expect(chartPath("/tmp/user")).toBe(
      path.join("/tmp/user", "jarvis-todo-chart.json"),
    );
  });
});

describe("createChartStore", () => {
  it("saves under the lowercased projectKey and survives a reload", () => {
    const file = chartPath(makeDir());
    const todos = parseTodos(
      "- [ ] Fix ring @My-App 2026-12-01\n- [ ] Add sound @My-App 2026-12-01\n",
    ).todos;
    const chart: ProjectChart = {
      groups: [{ label: "ring", reason: "Ring work" }],
      tasks: [
        { text: "Fix ring", title: "Fix ring", size: "mid", group: "ring" },
        { text: "Add sound", title: "Add sound", size: "low", group: "ring" },
      ],
      links: [
        {
          from: "Fix ring",
          to: "Add sound",
          kind: "waits",
          why: "Sound hooks into ring",
        },
      ],
    };

    const store1 = createChartStore(file);
    expect(store1.save("My App", chart, todos)).toEqual({ ok: true });

    const store2 = createChartStore(file);
    expect(store2.all()).toEqual({ "my-app": chart });
  });

  it("keeps untouched undone tasks, places working kept groups before new groups and other kept groups after, and drops emptied groups", () => {
    const file = chartPath(makeDir());
    const store = createChartStore(file);
    const todos = parseTodos(
      [
        "- [/] Work A @JARVIS 2026-12-01",
        "- [ ] Idle B @JARVIS 2026-12-01",
        "- [ ] Move C @JARVIS 2026-12-01",
        "- [ ] Fresh D @JARVIS 2026-12-02",
      ].join("\n"),
    ).todos;

    const first: ProjectChart = {
      groups: [
        { label: "idle-grp", reason: "Idle" },
        { label: "work-grp", reason: "Working" },
        { label: "old-grp", reason: "Will empty" },
      ],
      tasks: [
        { text: "Idle B", title: "Idle B", size: "low", group: "idle-grp" },
        { text: "Work A", title: "Work A", size: "mid", group: "work-grp" },
        { text: "Move C", title: "Move C", size: "low", group: "old-grp" },
      ],
      links: [],
    };
    expect(store.save("JARVIS", first, todos)).toEqual({ ok: true });

    const second: ProjectChart = {
      groups: [{ label: "new-grp", reason: "New" }],
      tasks: [
        { text: "Move C", title: "Move C", size: "hard", group: "new-grp" },
        { text: "Fresh D", title: "Fresh D", size: "mid", group: "new-grp" },
      ],
      links: [],
    };
    expect(store.save("JARVIS", second, todos)).toEqual({ ok: true });

    const saved = store.all().jarvis;
    expect(saved.groups.map((g) => g.label)).toEqual([
      "work-grp",
      "new-grp",
      "idle-grp",
    ]);
    expect(saved.tasks).toEqual([
      { text: "Work A", title: "Work A", size: "mid", group: "work-grp" },
      { text: "Move C", title: "Move C", size: "hard", group: "new-grp" },
      { text: "Fresh D", title: "Fresh D", size: "mid", group: "new-grp" },
      { text: "Idle B", title: "Idle B", size: "low", group: "idle-grp" },
    ]);
  });

  it("drops stored links touching tasks named in a save and replaces them with the new links", () => {
    const file = chartPath(makeDir());
    const store = createChartStore(file);
    const todos = parseTodos(
      [
        "- [ ] Task A @JARVIS 2026-12-01",
        "- [ ] Task B @JARVIS 2026-12-01",
        "- [ ] Task C @JARVIS 2026-12-01",
        "- [ ] Task D @JARVIS 2026-12-01",
      ].join("\n"),
    ).todos;

    const first: ProjectChart = {
      groups: [
        { label: "ab", reason: "AB" },
        { label: "cd", reason: "CD" },
      ],
      tasks: [
        { text: "Task A", title: "A", size: "low", group: "ab" },
        { text: "Task B", title: "B", size: "low", group: "ab" },
        { text: "Task C", title: "C", size: "low", group: "cd" },
        { text: "Task D", title: "D", size: "low", group: "cd" },
      ],
      links: [
        { from: "Task A", to: "Task B", kind: "waits", why: "A before B" },
        { from: "Task A", to: "Task C", kind: "same-code", why: "drop me" },
        { from: "Task C", to: "Task D", kind: "waits", why: "keep me" },
      ],
    };
    expect(store.save("JARVIS", first, todos)).toEqual({ ok: true });

    // Re-save A and B with reversed waits link and without the A-C link
    const second: ProjectChart = {
      groups: [{ label: "ab", reason: "AB reversed" }],
      tasks: [
        { text: "Task B", title: "B", size: "low", group: "ab" },
        { text: "Task A", title: "A", size: "low", group: "ab" },
      ],
      links: [
        { from: "Task B", to: "Task A", kind: "waits", why: "B before A" },
      ],
    };
    expect(store.save("JARVIS", second, todos)).toEqual({ ok: true });

    expect(store.all().jarvis.links).toEqual([
      { from: "Task C", to: "Task D", kind: "waits", why: "keep me" },
      { from: "Task B", to: "Task A", kind: "waits", why: "B before A" },
    ]);
  });

  it("refuses a new group whose label clashes case-insensitively with a kept group still holding tasks", () => {
    const file = chartPath(makeDir());
    const store = createChartStore(file);
    const todos = parseTodos(
      "- [ ] Task A @JARVIS 2026-12-01\n- [ ] Task B @JARVIS 2026-12-01\n",
    ).todos;

    const first: ProjectChart = {
      groups: [{ label: "ring", reason: "First" }],
      tasks: [{ text: "Task A", title: "A", size: "low", group: "ring" }],
      links: [],
    };
    expect(store.save("JARVIS", first, todos)).toEqual({ ok: true });
    const before = fs.readFileSync(file, "utf8");

    const second: ProjectChart = {
      groups: [{ label: "Ring", reason: "Clash" }],
      tasks: [{ text: "Task B", title: "B", size: "low", group: "Ring" }],
      links: [],
    };
    expect(store.save("JARVIS", second, todos)).toEqual({
      ok: false,
      error:
        'the chart already has a group "ring" with other tasks; use another label',
    });
    expect(fs.readFileSync(file, "utf8")).toBe(before);
  });

  it("drops done or deleted tasks and their links on the next save", () => {
    const file = chartPath(makeDir());
    const store = createChartStore(file);
    const todos1 = parseTodos(
      [
        "- [ ] Done task @JARVIS 2026-12-01",
        "- [ ] Deleted task @JARVIS 2026-12-01",
        "- [ ] Kept task @JARVIS 2026-12-01",
        "- [ ] New task @JARVIS 2026-12-02",
      ].join("\n"),
    ).todos;

    const first: ProjectChart = {
      groups: [
        { label: "gone", reason: "Gone" },
        { label: "stay", reason: "Stay" },
      ],
      tasks: [
        { text: "Done task", title: "Done", size: "low", group: "gone" },
        { text: "Deleted task", title: "Del", size: "low", group: "gone" },
        { text: "Kept task", title: "Kept", size: "mid", group: "stay" },
      ],
      links: [
        { from: "Done task", to: "Kept task", kind: "waits", why: "old" },
        {
          from: "Deleted task",
          to: "Kept task",
          kind: "same-code",
          why: "old",
        },
      ],
    };
    expect(store.save("JARVIS", first, todos1)).toEqual({ ok: true });

    const todos2 = parseTodos(
      [
        "- [x] Done task @JARVIS 2026-12-01",
        "- [ ] Kept task @JARVIS 2026-12-01",
        "- [ ] New task @JARVIS 2026-12-02",
      ].join("\n"),
    ).todos;

    const second: ProjectChart = {
      groups: [{ label: "fresh", reason: "Fresh" }],
      tasks: [{ text: "New task", title: "New", size: "low", group: "fresh" }],
      links: [],
    };
    expect(store.save("JARVIS", second, todos2)).toEqual({ ok: true });

    const saved = store.all().jarvis;
    expect(saved.groups.map((g) => g.label)).toEqual(["fresh", "stay"]);
    expect(saved.tasks.map((t) => t.text)).toEqual(["New task", "Kept task"]);
    expect(saved.links).toEqual([]);
  });

  it("reads missing files, broken JSON, and wrong-shape project entries safely, and handles EBUSY without writing", () => {
    const dir = makeDir();
    const file = chartPath(dir);
    const store = createChartStore(file);
    const todos = parseTodos("- [ ] Task A @JARVIS 2026-12-01\n").todos;
    const chart: ProjectChart = {
      groups: [{ label: "a", reason: "A" }],
      tasks: [{ text: "Task A", title: "A", size: "low", group: "a" }],
      links: [],
    };

    // Missing file reads as {}
    expect(store.all()).toEqual({});

    // Broken JSON reads as {} and allows save
    fs.writeFileSync(file, "{not valid json", "utf8");
    expect(store.all()).toEqual({});
    expect(store.save("JARVIS", chart, todos)).toEqual({ ok: true });
    expect(store.all()).toEqual({ jarvis: chart });

    // Wrong-shape project entries are dropped while valid entries survive
    fs.writeFileSync(
      file,
      JSON.stringify({
        jarvis: chart,
        broken: { groups: "nope", tasks: [], links: [] },
        nil: null,
      }),
      "utf8",
    );
    expect(store.all()).toEqual({ jarvis: chart });

    // EBUSY makes all() throw and save() fail without writing
    const writeSpy = vi.fn();
    const busyFs: ProposalStoreFs = {
      readFileSync: () => {
        throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
      },
      writeFileSync: writeSpy,
      renameSync: vi.fn(),
      rmSync: vi.fn(),
    };
    const busyStore = createChartStore(file, busyFs);
    expect(() => busyStore.all()).toThrow("EBUSY");
    expect(busyStore.save("JARVIS", chart, todos)).toEqual({
      ok: false,
      error: "the chart file cannot be read now; try again",
    });
    expect(
      busyStore.addTask(
        "JARVIS",
        "Task A",
        { title: "A", size: "low", links: [] },
        todos,
      ),
    ).toEqual({
      ok: false,
      error: "the chart file cannot be read now; try again",
    });
    expect(writeSpy).not.toHaveBeenCalled();
  });

  it("reports save failure on rename error and removes the temp file", () => {
    const dir = makeDir();
    const file = chartPath(dir);
    const todos = parseTodos("- [ ] Task A @JARVIS 2026-12-01\n").todos;
    const chart: ProjectChart = {
      groups: [{ label: "a", reason: "A" }],
      tasks: [{ text: "Task A", title: "A", size: "low", group: "a" }],
      links: [],
    };
    const fsImpl: ProposalStoreFs = {
      readFileSync: (p, enc) => fs.readFileSync(p, enc),
      writeFileSync: (p, data, enc) => fs.writeFileSync(p, data, enc),
      renameSync: () => {
        throw new Error("rename failed");
      },
      rmSync: (p, opts) => fs.rmSync(p, opts),
    };

    const store = createChartStore(file, fsImpl);
    expect(store.save("JARVIS", chart, todos)).toEqual({
      ok: false,
      error: "could not save the chart file",
    });
    expect(fs.readdirSync(dir).filter((n) => n.endsWith(".tmp"))).toEqual([]);
  });

  describe("addTask", () => {
    it("joins the group of its first same-code link as that group's last task, or null when none", () => {
      const file = chartPath(makeDir());
      const store = createChartStore(file);
      const todos = parseTodos(
        [
          "- [ ] Task A1 @JARVIS 2026-12-01",
          "- [ ] Task A2 @JARVIS 2026-12-01",
          "- [ ] Task B1 @JARVIS 2026-12-01",
          "- [ ] Joined task @JARVIS 2026-12-02",
          "- [ ] Lone task @JARVIS 2026-12-02",
        ].join("\n"),
      ).todos;

      const base: ProjectChart = {
        groups: [
          { label: "a", reason: "A" },
          { label: "b", reason: "B" },
        ],
        tasks: [
          { text: "Task A1", title: "A1", size: "low", group: "a" },
          { text: "Task A2", title: "A2", size: "low", group: "a" },
          { text: "Task B1", title: "B1", size: "low", group: "b" },
        ],
        links: [],
      };
      expect(store.save("JARVIS", base, todos)).toEqual({ ok: true });

      expect(
        store.addTask(
          "JARVIS",
          "Joined task",
          {
            title: "Joined",
            size: "mid",
            links: [
              {
                text: "Task A1",
                kind: "same-code",
                direction: null,
                why: "same file as A1",
              },
              {
                text: "Task B1",
                kind: "same-code",
                direction: null,
                why: "also touches B1",
              },
            ],
          },
          todos,
        ),
      ).toEqual({ ok: true });

      expect(
        store.addTask(
          "JARVIS",
          "Lone task",
          { title: "Lone", size: "hard", links: [] },
          todos,
        ),
      ).toEqual({ ok: true });

      const saved = store.all().jarvis;
      expect(saved.tasks.map((t) => [t.text, t.group])).toEqual([
        ["Task A1", "a"],
        ["Task A2", "a"],
        ["Joined task", "a"],
        ["Task B1", "b"],
        ["Lone task", null],
      ]);
    });

    it("stores after/before waits directions, keeps links to uncharted open tasks, and drops links to done tasks", () => {
      const file = chartPath(makeDir());
      const store = createChartStore(file);
      const todos = parseTodos(
        [
          "- [ ] Task A @JARVIS 2026-12-01",
          "- [ ] Task B @JARVIS 2026-12-01",
          "- [ ] Uncharted open @JARVIS 2026-12-01",
          "- [x] Done task @JARVIS 2026-12-01",
          "- [ ] New task @JARVIS 2026-12-02",
        ].join("\n"),
      ).todos;

      const base: ProjectChart = {
        groups: [
          { label: "a", reason: "A" },
          { label: "b", reason: "B" },
        ],
        tasks: [
          { text: "Task A", title: "A", size: "low", group: "a" },
          { text: "Task B", title: "B", size: "low", group: "b" },
        ],
        links: [],
      };
      expect(store.save("JARVIS", base, todos)).toEqual({ ok: true });

      expect(
        store.addTask(
          "JARVIS",
          "New task",
          {
            title: "New",
            size: "mid",
            links: [
              {
                text: "Task A",
                kind: "same-code",
                direction: null,
                why: "same code as A",
              },
              {
                text: "Task A",
                kind: "waits",
                direction: "after",
                why: "runs after A",
              },
              {
                text: "Task B",
                kind: "waits",
                direction: "before",
                why: "runs before B",
              },
              {
                text: "Uncharted open",
                kind: "waits",
                direction: "before",
                why: "uncharted comes last",
              },
              {
                text: "Done task",
                kind: "waits",
                direction: "after",
                why: "already done",
              },
            ],
          },
          todos,
        ),
      ).toEqual({ ok: true });

      expect(store.all().jarvis.links).toEqual([
        {
          from: "Task A",
          to: "New task",
          kind: "same-code",
          why: "same code as A",
        },
        {
          from: "Task A",
          to: "New task",
          kind: "waits",
          why: "runs after A",
        },
        {
          from: "New task",
          to: "Task B",
          kind: "waits",
          why: "runs before B",
        },
        {
          from: "New task",
          to: "Uncharted open",
          kind: "waits",
          why: "uncharted comes last",
        },
      ]);
    });

    it("drops waits links when from's group comes after to's (no group counts as last) or when they would form a circle", () => {
      const file = chartPath(makeDir());
      const store = createChartStore(file);
      const todos = parseTodos(
        [
          "- [ ] Task A @JARVIS 2026-12-01",
          "- [ ] Task B @JARVIS 2026-12-01",
          "- [ ] Task C @JARVIS 2026-12-01",
          "- [ ] Ungrouped @JARVIS 2026-12-02",
          "- [ ] In B @JARVIS 2026-12-02",
          "- [ ] Cycle maker @JARVIS 2026-12-02",
        ].join("\n"),
      ).todos;

      const base: ProjectChart = {
        groups: [
          { label: "a", reason: "A" },
          { label: "b", reason: "B" },
        ],
        tasks: [
          { text: "Task A", title: "A", size: "low", group: "a" },
          { text: "Task B", title: "B", size: "low", group: "b" },
          { text: "Task C", title: "C", size: "low", group: "b" },
        ],
        links: [
          { from: "Task B", to: "Task C", kind: "waits", why: "B before C" },
        ],
      };
      expect(store.save("JARVIS", base, todos)).toEqual({ ok: true });

      // Ungrouped (last) before A (group 0) -> from's group (last) > to's (0) -> dropped
      // Ungrouped (last) after A (group 0) -> from's group (0) < to's (last) -> kept
      expect(
        store.addTask(
          "JARVIS",
          "Ungrouped",
          {
            title: "Ungrouped",
            size: "low",
            links: [
              {
                text: "Task A",
                kind: "waits",
                direction: "before",
                why: "invalid order",
              },
              {
                text: "Task A",
                kind: "waits",
                direction: "after",
                why: "valid order",
              },
            ],
          },
          todos,
        ),
      ).toEqual({ ok: true });

      // In B (group 1) before A (group 0) -> from's group (1) > to's (0) -> dropped
      expect(
        store.addTask(
          "JARVIS",
          "In B",
          {
            title: "In B",
            size: "low",
            links: [
              {
                text: "Task B",
                kind: "same-code",
                direction: null,
                why: "joins b",
              },
              {
                text: "Task A",
                kind: "waits",
                direction: "before",
                why: "b cannot come before a",
              },
            ],
          },
          todos,
        ),
      ).toEqual({ ok: true });

      // Cycle maker joins b: after C (C -> Cycle maker) kept, then before B (Cycle maker -> B) would close B -> C -> Cycle maker -> B -> dropped
      expect(
        store.addTask(
          "JARVIS",
          "Cycle maker",
          {
            title: "Cycle",
            size: "low",
            links: [
              {
                text: "Task B",
                kind: "same-code",
                direction: null,
                why: "joins b",
              },
              {
                text: "Task C",
                kind: "waits",
                direction: "after",
                why: "after C",
              },
              {
                text: "Task B",
                kind: "waits",
                direction: "before",
                why: "would close circle",
              },
            ],
          },
          todos,
        ),
      ).toEqual({ ok: true });

      expect(store.all().jarvis.links).toEqual([
        { from: "Task B", to: "Task C", kind: "waits", why: "B before C" },
        { from: "Task A", to: "Ungrouped", kind: "waits", why: "valid order" },
        { from: "Task B", to: "In B", kind: "same-code", why: "joins b" },
        {
          from: "Task B",
          to: "Cycle maker",
          kind: "same-code",
          why: "joins b",
        },
        { from: "Task C", to: "Cycle maker", kind: "waits", why: "after C" },
      ]);
    });
  });

  describe("detailTask", () => {
    const setupBase = () => {
      const file = chartPath(makeDir());
      const store = createChartStore(file);
      const beforeTodos = parseTodos(
        [
          "- [ ] Task A @JARVIS 2026-12-01",
          "- [ ] Old @JARVIS 2026-12-01",
          "- [ ] Task B @JARVIS 2026-12-01",
        ].join("\n"),
      ).todos;
      const todos = parseTodos(
        [
          "- [ ] Task A @JARVIS 2026-12-01",
          "- [ ] New @JARVIS 2026-12-01",
          "- [ ] Task B @JARVIS 2026-12-01",
        ].join("\n"),
      ).todos;
      const base: ProjectChart = {
        groups: [
          { label: "a", reason: "A" },
          { label: "b", reason: "B" },
        ],
        tasks: [
          { text: "Task A", title: "A", size: "low", group: "a" },
          { text: "Old", title: "Old", size: "low", group: "b" },
          { text: "Task B", title: "B", size: "low", group: "b" },
        ],
        links: [
          { from: "Task A", to: "Old", kind: "waits", why: "A before Old" },
        ],
      };
      expect(store.save("JARVIS", base, beforeTodos)).toEqual({ ok: true });
      return { store, todos, beforeTodos };
    };

    it("keeps the group, place and links of the old text", () => {
      const { store, todos } = setupBase();
      expect(
        store.detailTask(
          "JARVIS",
          "Old",
          "New",
          { title: "N", size: "hard", links: [] },
          todos,
        ),
      ).toEqual({ ok: true });

      const saved = store.all().jarvis;
      expect(saved.tasks).toEqual([
        { text: "Task A", title: "A", size: "low", group: "a" },
        { text: "New", title: "N", size: "hard", group: "b" },
        { text: "Task B", title: "B", size: "low", group: "b" },
      ]);
      expect(saved.links).toEqual([
        { from: "Task A", to: "New", kind: "waits", why: "A before Old" },
      ]);
    });

    it("does not repeat a link it already has", () => {
      const { store, todos } = setupBase();
      expect(
        store.detailTask(
          "JARVIS",
          "Old",
          "New",
          {
            title: "N",
            size: "mid",
            links: [
              {
                text: "Task A",
                kind: "waits",
                direction: "after",
                why: "still after A",
              },
            ],
          },
          todos,
        ),
      ).toEqual({ ok: true });

      expect(store.all().jarvis.links).toEqual([
        { from: "Task A", to: "New", kind: "waits", why: "A before Old" },
      ]);
    });

    it("places an uncharted task like addTask", () => {
      const file1 = chartPath(makeDir());
      const store1 = createChartStore(file1);
      const todos = parseTodos(
        [
          "- [ ] Task A @JARVIS 2026-12-01",
          "- [ ] Task B @JARVIS 2026-12-01",
          "- [ ] New @JARVIS 2026-12-02",
        ].join("\n"),
      ).todos;
      const base: ProjectChart = {
        groups: [
          { label: "a", reason: "A" },
          { label: "b", reason: "B" },
        ],
        tasks: [
          { text: "Task A", title: "A", size: "low", group: "a" },
          { text: "Task B", title: "B", size: "low", group: "b" },
        ],
        links: [],
      };
      expect(store1.save("JARVIS", base, todos)).toEqual({ ok: true });

      expect(
        store1.detailTask(
          "JARVIS",
          "Old",
          "New",
          {
            title: "N",
            size: "mid",
            links: [
              {
                text: "Task A",
                kind: "same-code",
                direction: null,
                why: "same code as A",
              },
            ],
          },
          todos,
        ),
      ).toEqual({ ok: true });
      expect(store1.all().jarvis.tasks.map((t) => [t.text, t.group])).toEqual([
        ["Task A", "a"],
        ["New", "a"],
        ["Task B", "b"],
      ]);

      const file2 = chartPath(makeDir());
      const store2 = createChartStore(file2);
      expect(store2.save("JARVIS", base, todos)).toEqual({ ok: true });
      expect(
        store2.detailTask(
          "JARVIS",
          "Old",
          "New",
          { title: "N", size: "mid", links: [] },
          todos,
        ),
      ).toEqual({ ok: true });
      expect(store2.all().jarvis.tasks.map((t) => [t.text, t.group])).toEqual([
        ["Task A", "a"],
        ["Task B", "b"],
        ["New", null],
      ]);
    });

    it("keeps a group on a same-code link to another group", () => {
      const { store, todos } = setupBase();
      expect(
        store.detailTask(
          "JARVIS",
          "Old",
          "New",
          {
            title: "N",
            size: "mid",
            links: [
              {
                text: "Task A",
                kind: "same-code",
                direction: null,
                why: "shares file with A",
              },
            ],
          },
          todos,
        ),
      ).toEqual({ ok: true });

      const saved = store.all().jarvis;
      expect(saved.tasks.map((t) => [t.text, t.group])).toEqual([
        ["Task A", "a"],
        ["New", "b"],
        ["Task B", "b"],
      ]);
      expect(saved.links).toEqual([
        { from: "Task A", to: "New", kind: "waits", why: "A before Old" },
        {
          from: "Task A",
          to: "New",
          kind: "same-code",
          why: "shares file with A",
        },
      ]);
    });

    it("moves a task with no group into the group of its same-code link", () => {
      const file = chartPath(makeDir());
      const store = createChartStore(file);
      const beforeTodos = parseTodos(
        [
          "- [ ] Task A @JARVIS 2026-12-01",
          "- [ ] Task B @JARVIS 2026-12-01",
          "- [ ] Old @JARVIS 2026-12-01",
        ].join("\n"),
      ).todos;
      const todos = parseTodos(
        [
          "- [ ] Task A @JARVIS 2026-12-01",
          "- [ ] Task B @JARVIS 2026-12-01",
          "- [ ] New @JARVIS 2026-12-01",
        ].join("\n"),
      ).todos;
      const base: ProjectChart = {
        groups: [
          { label: "a", reason: "A" },
          { label: "b", reason: "B" },
        ],
        tasks: [
          { text: "Task A", title: "A", size: "low", group: "a" },
          { text: "Task B", title: "B", size: "low", group: "b" },
          { text: "Old", title: "Old", size: "low", group: null },
        ],
        links: [
          { from: "Task A", to: "Old", kind: "waits", why: "A before Old" },
        ],
      };
      expect(store.save("JARVIS", base, beforeTodos)).toEqual({ ok: true });

      expect(
        store.detailTask(
          "JARVIS",
          "Old",
          "New",
          {
            title: "N",
            size: "mid",
            links: [
              {
                text: "Task A",
                kind: "same-code",
                direction: null,
                why: "joins a",
              },
            ],
          },
          todos,
        ),
      ).toEqual({ ok: true });

      const saved = store.all().jarvis;
      expect(saved.tasks.map((t) => [t.text, t.group])).toEqual([
        ["Task A", "a"],
        ["New", "a"],
        ["Task B", "b"],
      ]);
      expect(saved.links).toEqual([
        { from: "Task A", to: "New", kind: "waits", why: "A before Old" },
        { from: "Task A", to: "New", kind: "same-code", why: "joins a" },
      ]);
    });

    it("does not repeat a same-code link saved the other way round", () => {
      const file = chartPath(makeDir());
      const store = createChartStore(file);
      const beforeTodos = parseTodos(
        [
          "- [ ] Task A @JARVIS 2026-12-01",
          "- [ ] Old @JARVIS 2026-12-01",
          "- [ ] Task B @JARVIS 2026-12-01",
        ].join("\n"),
      ).todos;
      const todos = parseTodos(
        [
          "- [ ] Task A @JARVIS 2026-12-01",
          "- [ ] New @JARVIS 2026-12-01",
          "- [ ] Task B @JARVIS 2026-12-01",
        ].join("\n"),
      ).todos;
      const base: ProjectChart = {
        groups: [
          { label: "a", reason: "A" },
          { label: "b", reason: "B" },
        ],
        tasks: [
          { text: "Task A", title: "A", size: "low", group: "a" },
          { text: "Old", title: "Old", size: "low", group: "b" },
          { text: "Task B", title: "B", size: "low", group: "b" },
        ],
        links: [
          { from: "Old", to: "Task A", kind: "same-code", why: "shared" },
        ],
      };
      expect(store.save("JARVIS", base, beforeTodos)).toEqual({ ok: true });

      expect(
        store.detailTask(
          "JARVIS",
          "Old",
          "New",
          {
            title: "N",
            size: "mid",
            links: [
              {
                text: "Task A",
                kind: "same-code",
                direction: null,
                why: "shared again",
              },
            ],
          },
          todos,
        ),
      ).toEqual({ ok: true });

      expect(store.all().jarvis.links).toEqual([
        { from: "New", to: "Task A", kind: "same-code", why: "shared" },
      ]);
    });

    it("leaves the old entry alone while an identical line is still open", () => {
      const { store } = setupBase();
      const bothTodos = parseTodos(
        [
          "- [ ] Task A @JARVIS 2026-12-01",
          "- [ ] Old @JARVIS 2026-12-01",
          "- [ ] Task B @JARVIS 2026-12-01",
          "- [ ] New @JARVIS 2026-12-01",
        ].join("\n"),
      ).todos;

      expect(
        store.detailTask(
          "JARVIS",
          "Old",
          "New",
          {
            title: "N",
            size: "hard",
            links: [
              {
                text: "Task A",
                kind: "same-code",
                direction: null,
                why: "joins a",
              },
            ],
          },
          bothTodos,
        ),
      ).toEqual({ ok: true });

      const saved = store.all().jarvis;
      expect(saved.tasks).toEqual([
        { text: "Task A", title: "A", size: "low", group: "a" },
        { text: "New", title: "N", size: "hard", group: "a" },
        { text: "Old", title: "Old", size: "low", group: "b" },
        { text: "Task B", title: "B", size: "low", group: "b" },
      ]);
      expect(saved.links).toEqual([
        { from: "Task A", to: "Old", kind: "waits", why: "A before Old" },
        { from: "Task A", to: "New", kind: "same-code", why: "joins a" },
      ]);
    });

    it("moves links of an uncharted task", () => {
      const file = chartPath(makeDir());
      const store = createChartStore(file);
      const beforeTodos = parseTodos(
        [
          "- [ ] Task A @JARVIS 2026-12-01",
          "- [ ] Task B @JARVIS 2026-12-01",
          "- [ ] Old @JARVIS 2026-12-01",
        ].join("\n"),
      ).todos;
      const todos = parseTodos(
        [
          "- [ ] Task A @JARVIS 2026-12-01",
          "- [ ] Task B @JARVIS 2026-12-01",
          "- [ ] New @JARVIS 2026-12-01",
        ].join("\n"),
      ).todos;
      const base: ProjectChart = {
        groups: [
          { label: "a", reason: "A" },
          { label: "b", reason: "B" },
        ],
        tasks: [
          { text: "Task A", title: "A", size: "low", group: "a" },
          { text: "Task B", title: "B", size: "low", group: "b" },
        ],
        links: [
          { from: "Task A", to: "Old", kind: "waits", why: "A before Old" },
        ],
      };
      expect(store.save("JARVIS", base, beforeTodos)).toEqual({ ok: true });

      expect(
        store.detailTask(
          "JARVIS",
          "Old",
          "New",
          { title: "N", size: "mid", links: [] },
          todos,
        ),
      ).toEqual({ ok: true });

      const saved = store.all().jarvis;
      expect(saved.tasks.map((t) => [t.text, t.group])).toEqual([
        ["Task A", "a"],
        ["Task B", "b"],
        ["New", null],
      ]);
      expect(saved.links).toEqual([
        { from: "Task A", to: "New", kind: "waits", why: "A before Old" },
      ]);
    });

    it("stays without a group when joining one would turn a waits link back", () => {
      const store = createChartStore(chartPath(makeDir()));
      const lines = (last: string) =>
        parseTodos(
          ["Task A", "Task B", last]
            .map((text) => `- [ ] ${text} @JARVIS 2026-12-01`)
            .join("\n"),
        ).todos;
      const base: ProjectChart = {
        groups: [{ label: "a", reason: "A" }],
        tasks: [
          { text: "Task A", title: "A", size: "low", group: "a" },
          { text: "Task B", title: "B", size: "low", group: null },
          { text: "Old", title: "Old", size: "low", group: null },
        ],
        links: [
          { from: "Task B", to: "Old", kind: "waits", why: "B before Old" },
        ],
      };
      expect(store.save("JARVIS", base, lines("Old"))).toEqual({ ok: true });

      expect(
        store.detailTask(
          "JARVIS",
          "Old",
          "New",
          {
            title: "N",
            size: "mid",
            links: [
              { text: "Task A", kind: "same-code", direction: null, why: "x" },
            ],
          },
          lines("New"),
        ),
      ).toEqual({ ok: true });

      const saved = store.all().jarvis;
      expect(saved.tasks.at(-1)).toEqual({
        text: "New",
        title: "N",
        size: "mid",
        group: null,
      });
      expect(saved.links).toHaveLength(2);
    });

    it("keeps an entry that is already under the new text", () => {
      const { store, todos } = setupBase();
      const info = { title: "N", size: "mid" as const, links: [] };
      store.detailTask("JARVIS", "Old", "New", info, todos);
      const before = store.all().jarvis;
      expect(store.detailTask("JARVIS", "Old", "New", info, todos)).toEqual({
        ok: true,
      });
      expect(store.all().jarvis).toEqual(before);
    });
  });
});
