import { describe, expect, it } from "vitest";
import { serial } from "../../src/main/serial";

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("serial", () => {
  it("starts the second run only after the first ends", async () => {
    const events: string[] = [];
    const first = deferred();
    let count = 0;

    const run = serial(async () => {
      const id = ++count;
      events.push(`start ${id}`);
      if (id === 1) await first.promise;
      events.push(`end ${id}`);
    });

    const p1 = run();
    const p2 = run();

    await Promise.resolve();
    expect(events).toEqual(["start 1"]);

    first.resolve();
    await Promise.all([p1, p2]);

    expect(events).toEqual(["start 1", "end 1", "start 2", "end 2"]);
  });

  it("runs the next call after a run rejects", async () => {
    let count = 0;
    const run = serial(async () => {
      count += 1;
      if (count === 1) throw new Error("boom");
    });

    const p1 = run();
    const p2 = run();

    await expect(p1).rejects.toThrow("boom");
    await expect(p2).resolves.toBeUndefined();
    expect(count).toBe(2);
  });
});
