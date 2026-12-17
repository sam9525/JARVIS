import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { MAX_HOLD_MS, whenQuiet } from "../../src/renderer/voice/when-quiet";

describe("whenQuiet", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("runs at once when not busy", () => {
    const run = vi.fn();
    whenQuiet(() => false, run);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("waits until busy reads false", () => {
    const run = vi.fn();
    let reads = 0;
    // initial check plus two polls read busy; the third poll reads quiet
    whenQuiet(() => ++reads <= 3, run);
    vi.advanceTimersByTime(500);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(MAX_HOLD_MS);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("releases at maxHoldMs even if still busy", () => {
    const run = vi.fn();
    whenQuiet(() => true, run);
    vi.advanceTimersByTime(MAX_HOLD_MS - 1);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("cancel stops it", () => {
    const run = vi.fn();
    const cancel = whenQuiet(() => true, run);
    vi.advanceTimersByTime(500);
    cancel();
    vi.advanceTimersByTime(MAX_HOLD_MS);
    expect(run).not.toHaveBeenCalled();
  });
});
