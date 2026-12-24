import { describe, expect, it, vi } from "vitest";
import { createTitledTodoOps } from "../../src/main/titled-todo-ops";
import { createTodoStore } from "../../src/main/todos";

const DAY = "2026-12-24";
const ADD = { kind: "add", text: "Fix the ring", project: "My App" } as const;
const PLAIN = `- [ ] Fix the ring @My-App ${DAY}`;
const TITLED = `- [ ] **Ring** Fix the ring @My-App ${DAY}`;

const setup = () => {
  const io = {
    file: "",
    read: async () => io.file,
    write: async (next: string) => {
      io.file = next;
    },
  };
  let answer!: (title: string | null) => void;
  let fail!: (err: Error) => void;
  const suggest = vi.fn<(text: string) => Promise<string | null>>(
    () =>
      new Promise((resolve, reject) => {
        answer = resolve;
        fail = reject;
      }),
  );
  const onTitled = vi.fn();
  const store = createTodoStore(io, () => DAY);
  const apply = createTitledTodoOps({ store, suggest, onTitled });
  const land = async (title = "Ring") => {
    answer(title);
    await vi.waitFor(() => expect(onTitled).toHaveBeenCalled());
  };
  return {
    io,
    store,
    apply,
    suggest,
    onTitled,
    land,
    answer: (t: string | null) => answer(t),
    fail: (e: Error) => fail(e),
  };
};
const settle = () => new Promise((r) => setTimeout(r, 10));

describe("createTitledTodoOps", () => {
  it("saves at once and titles the task later", async () => {
    const t = setup();
    expect(await t.apply(ADD)).toEqual({ ok: true });
    expect(t.io.file).toBe(`${PLAIN}\n`);
    await t.store.apply({ kind: "add", text: "Next", project: null });
    await t.land();
    expect(t.io.file).toBe(`${TITLED}\n- [ ] Next ${DAY}\n`);
  });

  it("asks only for an add that is saved with no title", async () => {
    const t = setup();
    await t.apply({ ...ADD, title: "Own" });
    await t.apply({ ...ADD, text: "ends in @word", project: null });
    expect(t.suggest).not.toHaveBeenCalled();
    await t.apply({ ...ADD, title: "  " });
    expect(t.suggest).toHaveBeenCalledTimes(1);
  });

  it("keeps the working mark and drops the title of a reworded task", async () => {
    const working = setup();
    await working.apply(ADD);
    await working.apply({ kind: "work", line: 0, raw: PLAIN });
    await working.land();
    expect(working.io.file).toBe(`${TITLED.replace("[ ]", "[/]")}\n`);

    const reworded = setup();
    await reworded.apply(ADD);
    await reworded.apply({
      kind: "edit",
      line: 0,
      raw: PLAIN,
      text: "Fix the bezel",
      project: "My App",
    });
    reworded.answer("Ring");
    await settle();
    expect(reworded.io.file).toBe(`- [ ] Fix the bezel @My-App ${DAY}\n`);
    expect(reworded.onTitled).not.toHaveBeenCalled();
  });

  it("accepts an op that still names the untitled line", async () => {
    const t = setup();
    await t.apply(ADD);
    await t.land();
    expect(
      await t.apply({
        kind: "edit",
        line: 0,
        raw: PLAIN,
        text: "Fix the ring now",
        project: "My App",
      }),
    ).toEqual({ ok: true });
    expect(t.io.file).toBe(`- [ ] **Ring** Fix the ring now @My-App ${DAY}\n`);

    const gone = setup();
    await gone.apply(ADD);
    await gone.land();
    expect(await gone.apply({ kind: "delete", line: 0, raw: PLAIN })).toEqual({
      ok: true,
    });
    expect(gone.io.file).toBe("");
  });

  it("moves another task onto the line that got a title", async () => {
    const t = setup();
    await t.apply(ADD);
    await t.store.apply({ kind: "add", text: "Next", project: "My App" });
    await t.land();
    const next = `- [ ] Next @My-App ${DAY}`;
    expect(
      await t.apply({
        kind: "move",
        line: 1,
        raw: next,
        toLine: 0,
        toRaw: PLAIN,
      }),
    ).toEqual({ ok: true });
    expect(t.io.file).toBe(`${next}\n${TITLED}\n`);
  });

  it("moves the task that got a title from its old line", async () => {
    const t = setup();
    await t.apply(ADD);
    await t.store.apply({ kind: "add", text: "Next", project: "My App" });
    await t.land();
    const next = `- [ ] Next @My-App ${DAY}`;
    expect(
      await t.apply({
        kind: "move",
        line: 0,
        raw: PLAIN,
        toLine: 1,
        toRaw: next,
      }),
    ).toEqual({ ok: true });
    expect(t.io.file).toBe(`${next}\n${TITLED}\n`);
  });

  it("still refuses an unrelated stale op", async () => {
    const t = setup();
    await t.apply(ADD);
    await t.land();
    expect(
      await t.apply({ kind: "toggle", line: 0, raw: "- [ ] Other" }),
    ).toEqual({ ok: false, error: "stale" });
  });

  it("drops the title of a deleted task", async () => {
    const t = setup();
    await t.apply(ADD);
    await t.apply({ kind: "delete", line: 0, raw: PLAIN });
    t.answer("Ring");
    await settle();
    expect(t.io.file).toBe("");
    expect(t.onTitled).not.toHaveBeenCalled();
  });

  it("logs a title the disk refuses and keeps the task", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const t = setup();
    await t.apply(ADD);
    t.io.write = async () => {
      throw new Error("disk busy");
    };
    t.answer("Ring");
    await settle();
    expect(t.io.file).toBe(`${PLAIN}\n`);
    expect(t.onTitled).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });

  it("leaves the task untitled when the suggestion is null or fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const none = setup();
    await none.apply(ADD);
    none.answer(null);
    const failed = setup();
    expect(await failed.apply(ADD)).toEqual({ ok: true });
    failed.fail(new Error("x"));
    await settle();
    expect(none.io.file).toBe(`${PLAIN}\n`);
    expect(failed.io.file).toBe(`${PLAIN}\n`);
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });
});
