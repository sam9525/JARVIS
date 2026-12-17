import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SUBMIT_CONFIRM_MS,
  SUBMIT_RETRIES,
  confirmSubmit,
} from "../../src/main/submit-confirm";

describe("confirmSubmit", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = (canPress = true, pressResult = true) => {
    let answer!: (submitted: boolean) => void;
    const submitted = new Promise<boolean>((r) => (answer = r));
    const pressEnter = vi.fn(() => pressResult);
    const out: { value?: boolean } = {};
    void confirmSubmit({
      submitted,
      canPress: () => canPress,
      pressEnter,
    }).then((v) => (out.value = v));
    return { answer, pressEnter, out };
  };

  it("resolves true without pressing when the submit lands in the first window", async () => {
    const { answer, pressEnter, out } = setup();
    await vi.advanceTimersByTimeAsync(SUBMIT_CONFIRM_MS - 1);
    answer(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(out.value).toBe(true);
    expect(pressEnter).not.toHaveBeenCalled();
  });

  it("presses once per window, then gives up after the last window", async () => {
    const { pressEnter, out } = setup();
    await vi.advanceTimersByTimeAsync(SUBMIT_CONFIRM_MS);
    expect(pressEnter).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(SUBMIT_CONFIRM_MS);
    expect(pressEnter).toHaveBeenCalledTimes(SUBMIT_RETRIES);
    expect(out.value).toBeUndefined();
    await vi.advanceTimersByTimeAsync(SUBMIT_CONFIRM_MS);
    expect(pressEnter).toHaveBeenCalledTimes(SUBMIT_RETRIES);
    expect(out.value).toBe(false);
  });

  it("resolves true after one retry when the submit arrives then", async () => {
    const { answer, pressEnter, out } = setup();
    await vi.advanceTimersByTimeAsync(SUBMIT_CONFIRM_MS + 10);
    answer(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(out.value).toBe(true);
    expect(pressEnter).toHaveBeenCalledTimes(1);
  });

  it("never presses when canPress is false, and still resolves false after the full wait", async () => {
    const { pressEnter, out } = setup(false);
    await vi.advanceTimersByTimeAsync(SUBMIT_CONFIRM_MS * (SUBMIT_RETRIES + 1));
    expect(pressEnter).not.toHaveBeenCalled();
    expect(out.value).toBe(false);
  });

  it("resolves false at once when the session ended", async () => {
    const { answer, pressEnter, out } = setup();
    answer(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(out.value).toBe(false);
    expect(pressEnter).not.toHaveBeenCalled();
  });

  it("resolves false at once when the PTY is gone", async () => {
    const { pressEnter, out } = setup(true, false);
    await vi.advanceTimersByTimeAsync(SUBMIT_CONFIRM_MS);
    expect(out.value).toBe(false);
    expect(pressEnter).toHaveBeenCalledTimes(1);
  });
});
