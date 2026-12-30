import { describe, expect, it, vi } from "vitest";
import { createModelListCache } from "../../src/main/model-list-cache";

type Lists = Partial<Record<string, string[]>>;

const memoryStore = (initial: Lists = {}) => ({
  read: vi.fn(async (): Promise<Lists> => initial),
  write: vi.fn<(lists: Lists) => Promise<void>>(async () => undefined),
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("createModelListCache", () => {
  it("loads once within the ttl", async () => {
    let t = 0;
    const load = vi.fn(async () => ["m1"]);
    const { get } = createModelListCache(load, memoryStore(), 60_000, () => t);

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
    const { get } = createModelListCache(load, memoryStore(), 60_000, () => t);

    expect(await get("a")).toEqual(["m1"]);
    t = 60_000;
    expect(await get("a")).toEqual(["m2"]);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("keys are separate", async () => {
    const load = vi.fn(async (key: string) => [key]);
    const { get } = createModelListCache(load, memoryStore(), 60_000, () => 0);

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
    const { get } = createModelListCache(load, memoryStore(), 60_000, () => t);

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
    const { get } = createModelListCache(load, memoryStore(), 60_000, () => 0);

    const p1 = get("a");
    const p2 = get("a");
    expect(load).toHaveBeenCalledTimes(1);

    resolve(["m1"]);
    expect(await Promise.all([p1, p2])).toEqual([["m1"], ["m1"]]);
  });

  it("saved answers from the store and never loads", async () => {
    const load = vi.fn(async () => ["new"]);
    const { saved } = createModelListCache(load, memoryStore({ a: ["m1"] }));

    expect(await saved("a")).toEqual(["m1"]);
    expect(await saved("b")).toEqual([]);
    expect(load).not.toHaveBeenCalled();
  });

  it("refresh loads again inside the ttl, and get then uses it", async () => {
    const load = vi
      .fn<() => Promise<string[]>>()
      .mockResolvedValueOnce(["m1"])
      .mockResolvedValueOnce(["m2"]);
    const { get, refresh } = createModelListCache(
      load,
      memoryStore(),
      60_000,
      () => 0,
    );

    expect(await get("a")).toEqual(["m1"]);
    expect(await refresh("a")).toEqual(["m2"]);
    expect(await get("a")).toEqual(["m2"]);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("refresh joins a load in progress", async () => {
    const pending = deferred<string[]>();
    const load = vi.fn(() => pending.promise);
    const { get, refresh } = createModelListCache(load, memoryStore());

    const calls = [refresh("a"), refresh("a"), get("a")];
    expect(load).toHaveBeenCalledTimes(1);

    pending.resolve(["m1"]);
    expect(await Promise.all(calls)).toEqual([["m1"], ["m1"], ["m1"]]);
  });

  it.each([
    ["an empty", () => Promise.resolve<string[]>([])],
    ["a rejected", () => Promise.reject<string[]>(new Error("offline"))],
  ])(
    "%s load answers the saved list and is not kept",
    async (_name, failure) => {
      const load = vi
        .fn<() => Promise<string[]>>()
        .mockImplementationOnce(failure)
        .mockResolvedValueOnce(["new"]);
      const store = memoryStore({ a: ["old"] });
      const { get } = createModelListCache(load, store, 60_000, () => 0);

      expect(await get("a")).toEqual(["old"]);
      expect(store.write).not.toHaveBeenCalled();
      expect(await get("a")).toEqual(["new"]);
    },
  );

  it("writes only when the list differs", async () => {
    const load = vi
      .fn<() => Promise<string[]>>()
      .mockResolvedValueOnce(["m1"])
      .mockResolvedValueOnce(["m2"]);
    const store = memoryStore({ a: ["m1"], b: ["x"] });
    const { refresh, saved } = createModelListCache(load, store);

    await refresh("a");
    expect(store.write).not.toHaveBeenCalled();
    await refresh("a");
    await vi.waitFor(() => expect(store.write).toHaveBeenCalledTimes(1));
    expect(store.write).toHaveBeenCalledWith({ a: ["m2"], b: ["x"] });
    expect(await saved("a")).toEqual(["m2"]);
  });

  it("a load that ends before the store is read keeps the other lists", async () => {
    const stored = deferred<Lists>();
    const store = memoryStore();
    store.read.mockReturnValue(stored.promise);
    const { refresh } = createModelListCache(async () => ["m1"], store);

    const refreshed = refresh("a");
    await new Promise((r) => setTimeout(r, 0));
    expect(store.write).not.toHaveBeenCalled();

    stored.resolve({ b: ["x"] });
    await refreshed;
    await vi.waitFor(() =>
      expect(store.write).toHaveBeenCalledWith({ a: ["m1"], b: ["x"] }),
    );
  });

  it("a failed write does not reject", async () => {
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const store = memoryStore();
    store.write.mockRejectedValue(new Error("disk full"));
    const { refresh } = createModelListCache(async () => ["m1"], store);

    expect(await refresh("a")).toEqual(["m1"]);
    await vi.waitFor(() => expect(error).toHaveBeenCalled());
    error.mockRestore();
  });

  it("reads the store once, and an unreadable one counts as empty", async () => {
    const store = memoryStore();
    store.read.mockRejectedValue(new Error("locked"));
    const { saved, refresh } = createModelListCache(async () => ["m1"], store);

    expect(await saved("a")).toEqual([]);
    expect(await refresh("a")).toEqual(["m1"]);
    expect(await saved("a")).toEqual(["m1"]);
    expect(store.read).toHaveBeenCalledTimes(1);
  });
});
