import { describe, expect, it, vi } from "vitest";
import { createModelListCache } from "../../src/main/model-list-cache";

describe("createModelListCache", () => {
  it("loads once within the ttl", async () => {
    let t = 0;
    const load = vi.fn(async () => ["m1"]);
    const { get } = createModelListCache(load, 60_000, () => t);

    const first = await get("a");
    t = 59_999;
    const second = await get("a");

    expect(load).toHaveBeenCalledTimes(1);
    expect(first).toEqual(["m1"]);
    expect(second).toBe(first);
  });

  it("loads again after the ttl", async () => {
    let t = 0;
    const load = vi
      .fn<() => Promise<string[]>>()
      .mockResolvedValueOnce(["m1"])
      .mockResolvedValueOnce(["m2"]);
    const { get } = createModelListCache(load, 60_000, () => t);

    expect(await get("a")).toEqual(["m1"]);
    t = 60_000;
    expect(await get("a")).toEqual(["m2"]);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("keys are separate", async () => {
    const load = vi.fn(async (key: string) => [key]);
    const { get } = createModelListCache(load, 60_000, () => 0);

    expect(await get("a")).toEqual(["a"]);
    expect(await get("b")).toEqual(["b"]);
    expect(load).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenCalledWith("a");
    expect(load).toHaveBeenCalledWith("b");
  });

  it("an empty list is not kept", async () => {
    let t = 0;
    const load = vi
      .fn<() => Promise<string[]>>()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(["m1"]);
    const { get } = createModelListCache(load, 60_000, () => t);

    expect(await get("a")).toEqual([]);
    t = 1;
    expect(await get("a")).toEqual(["m1"]);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("concurrent gets share one load", async () => {
    let resolve!: (list: string[]) => void;
    const load = vi.fn(
      () =>
        new Promise<string[]>((r) => {
          resolve = r;
        }),
    );
    const { get } = createModelListCache(load, 60_000, () => 0);

    const p1 = get("a");
    const p2 = get("a");
    expect(load).toHaveBeenCalledTimes(1);

    resolve(["m1"]);
    expect(await Promise.all([p1, p2])).toEqual([["m1"], ["m1"]]);
  });
});
