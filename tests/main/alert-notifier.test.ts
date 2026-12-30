import { describe, expect, it, vi } from "vitest";
import {
  createAlertNotifier,
  type AlertNotification,
  type AlertWindow,
} from "../../src/main/alert-notifier";

interface FakeNotification extends AlertNotification {
  shows: number;
  closes: number;
  click(): void;
  fail(reason: string): void;
}

function makeHarness(
  options: {
    supported?: boolean;
    focused?: boolean;
    minimized?: boolean;
    destroyed?: boolean;
  } = {},
) {
  let destroyed = options.destroyed ?? false;
  const focused = options.focused ?? false;
  const minimized = options.minimized ?? false;
  const supported = options.supported ?? true;

  const calls: string[] = [];
  const created: FakeNotification[] = [];
  const isFocused = vi.fn(() => focused);
  const isMinimized = vi.fn(() => minimized);

  const window: AlertWindow = {
    isDestroyed: () => destroyed,
    isFocused,
    isMinimized,
    restore: () => {
      calls.push("restore");
    },
    show: () => {
      calls.push("show");
    },
    focus: () => {
      calls.push("focus");
    },
  };

  const create = vi.fn(() => {
    let clickCb: (() => void) | undefined;
    let failCb: ((reason: string) => void) | undefined;
    const note: FakeNotification = {
      shows: 0,
      closes: 0,
      onClick(cb) {
        clickCb = cb;
      },
      onFailed(cb) {
        failCb = cb;
      },
      show() {
        note.shows += 1;
      },
      close() {
        note.closes += 1;
      },
      click() {
        clickCb?.();
      },
      fail(reason) {
        failCb?.(reason);
      },
    };
    created.push(note);
    return note;
  });

  const openTab = vi.fn(() => {
    calls.push("openTab");
  });

  const logFailure = vi.fn();

  const notifier = createAlertNotifier({
    window,
    isSupported: () => supported,
    create,
    openTab,
    logFailure,
  });

  return {
    notifier,
    calls,
    created,
    create,
    openTab,
    logFailure,
    isFocused,
    isMinimized,
    destroy: () => {
      destroyed = true;
    },
  };
}

describe("createAlertNotifier", () => {
  it("shows an alert while the window is not focused", () => {
    const { notifier, create, created } = makeHarness();
    notifier.notify("ws", "ws#alerts", {
      title: "JARVIS · alerts",
      body: "Finished",
    });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({
      title: "JARVIS · alerts",
      body: "Finished",
    });
    expect(created[0].shows).toBe(1);
  });

  it("shows nothing while the window is focused", () => {
    const { notifier, create } = makeHarness({ focused: true });
    notifier.notify("ws", "ws#alerts", { title: "JARVIS", body: "Finished" });
    expect(create).not.toHaveBeenCalled();
  });

  it("shows nothing when alerts are not supported", () => {
    const { notifier, create } = makeHarness({ supported: false });
    notifier.notify("ws", "ws#alerts", { title: "JARVIS", body: "Finished" });
    expect(create).not.toHaveBeenCalled();
  });

  it("shows nothing once the window is destroyed", () => {
    const { notifier, create, isFocused } = makeHarness({ destroyed: true });
    notifier.notify("ws", "ws#alerts", { title: "JARVIS", body: "Finished" });
    expect(create).not.toHaveBeenCalled();
    expect(isFocused).not.toHaveBeenCalled();
  });

  it("closes a tab's previous alert when a new one comes", () => {
    const { notifier, created } = makeHarness();
    notifier.notify("ws", "ws#a", { title: "A", body: "First" });
    notifier.notify("ws", "ws#b", { title: "B", body: "Other" });
    notifier.notify("ws", "ws#a", { title: "A", body: "Second" });
    expect(created).toHaveLength(3);
    expect(created[0].closes).toBe(1);
    expect(created[1].closes).toBe(0);
    expect(created[2].closes).toBe(0);
  });

  it("brings the window forward and opens the tab on a click", () => {
    const { notifier, created, calls, openTab } = makeHarness();
    notifier.notify("ws", "ws#alerts", { title: "JARVIS", body: "Finished" });
    created[0].click();
    expect(calls).toEqual(["show", "focus", "openTab"]);
    expect(openTab).toHaveBeenCalledWith("ws", "ws#alerts");
  });

  it("restores a minimised window first", () => {
    const { notifier, created, calls, openTab } = makeHarness({
      minimized: true,
    });
    notifier.notify("ws", "ws#alerts", { title: "JARVIS", body: "Finished" });
    created[0].click();
    expect(calls).toEqual(["restore", "show", "focus", "openTab"]);
    expect(openTab).toHaveBeenCalledWith("ws", "ws#alerts");
  });

  it("does nothing on a click once the window is destroyed", () => {
    const { notifier, created, calls, openTab, isMinimized, destroy } =
      makeHarness();
    notifier.notify("ws", "ws#alerts", { title: "JARVIS", body: "Finished" });
    destroy();
    created[0].click();
    expect(calls).toEqual([]);
    expect(openTab).not.toHaveBeenCalled();
    expect(isMinimized).not.toHaveBeenCalled();
  });

  it("logs why an alert failed", () => {
    const { notifier, created, logFailure } = makeHarness();
    notifier.notify("ws", "ws#alerts", { title: "JARVIS", body: "Finished" });
    created[0].fail("unsigned");
    expect(logFailure).toHaveBeenCalledWith("unsigned");
  });
});
