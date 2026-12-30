import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { waitQuiet } from "../../src/main/wait-quiet";

describe("waitQuiet", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const start = (msSinceOutput: () => number) => {
    const done = vi.fn();
    void waitQuiet(msSinceOutput, 1000, 20_000).then(done);
    return done;
  };

  it("waits the quiet time once even when the terminal is already quiet", async () => {
    const done = start(() => Infinity);
    await vi.advanceTimersByTimeAsync(999);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalled();
  });

  it("waits on until the last output is old enough", async () => {
    const lastOutput = Date.now() + 600;
    const done = start(() => Date.now() - lastOutput);
    await vi.advanceTimersByTimeAsync(1599);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalled();
  });

  it("gives up at the deadline while output keeps coming", async () => {
    const done = start(() => 0);
    await vi.advanceTimersByTimeAsync(19_999);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalled();
  });
});
