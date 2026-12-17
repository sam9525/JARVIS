import { describe, expect, it } from "vitest";
import { createSubmitWait } from "../../src/main/submit-wait";

const track = (p: Promise<boolean>) => {
  const out: { value?: boolean } = {};
  void p.then((v) => (out.value = v));
  return out;
};

describe("createSubmitWait", () => {
  it("resolves true when the expected key is seen", async () => {
    const wait = createSubmitWait();
    const p = wait.expect("a");
    wait.seen("a");
    expect(await p).toBe(true);
  });

  it("ignores a submit seen before expect", async () => {
    const wait = createSubmitWait();
    wait.seen("a");
    const out = track(wait.expect("a"));
    await Promise.resolve();
    expect(out.value).toBeUndefined();
  });

  it("resolves false when the session is forgotten", async () => {
    const wait = createSubmitWait();
    const p = wait.expect("a");
    wait.forget("a");
    expect(await p).toBe(false);
  });

  it("resolves the first waiter false when a second expect replaces it", async () => {
    const wait = createSubmitWait();
    const first = wait.expect("a");
    const second = wait.expect("a");
    expect(await first).toBe(false);
    wait.seen("a");
    expect(await second).toBe(true);
  });

  it("leaves the waiter pending when another key is seen", async () => {
    const wait = createSubmitWait();
    const out = track(wait.expect("a"));
    wait.seen("b");
    await Promise.resolve();
    expect(out.value).toBeUndefined();
  });
});
