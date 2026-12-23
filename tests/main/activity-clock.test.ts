import { describe, it, expect } from "vitest";
import { createActivityClock } from "../../src/main/activity-clock";
import { PASTE_START, PASTE_END } from "../../src/main/pending-input";

function setup() {
  const live = new Set(["k"]);
  const time = { now: 1000 };
  const clock = createActivityClock(
    (key) => live.has(key),
    () => time.now,
  );
  clock.touch("k");
  time.now = 5000;
  return { live, time, clock };
}

describe("createActivityClock", () => {
  it("measures from the last touch", () => {
    expect(setup().clock.msSince("k")).toBe(4000);
  });

  it("reads a key it does not know as active", () => {
    expect(setup().clock.msSince("other")).toBe(0);
  });

  it.each(["a", "\r", "\x1b", `${PASTE_START}hi${PASTE_END}`])(
    "counts %j as typing",
    (data) => {
      const { clock } = setup();
      clock.typed("k", data);
      expect(clock.msSince("k")).toBe(0);
    },
  );

  it.each(["", "\x1b[I", "\x1b[O", "\x1b[A", "\x1b[<0;1;1M"])(
    "does not count %j as typing",
    (data) => {
      const { clock } = setup();
      clock.typed("k", data);
      expect(clock.msSince("k")).toBe(4000);
    },
  );

  it("counts work and a turn end, not an idle notice", () => {
    const { clock, time } = setup();
    clock.statusEvent({ sessionKey: "k", kind: "idle" });
    expect(clock.msSince("k")).toBe(4000);
    clock.statusEvent({ sessionKey: "k", kind: "working" });
    expect(clock.msSince("k")).toBe(0);
    time.now = 6000;
    clock.statusEvent({ sessionKey: "k", kind: "idle", ended: "finished" });
    expect(clock.msSince("k")).toBe(0);
  });

  it("a late event of a closed tab does not bring its entry back", () => {
    const { clock, live, time } = setup();
    live.delete("k");
    clock.forget("k");
    clock.touch("k");
    clock.typed("k", "a");
    clock.statusEvent({ sessionKey: "k", kind: "working" });
    time.now = 9000;
    expect(clock.msSince("k")).toBe(0);
  });

  it("restarts every known key when the PC wakes", () => {
    const { clock } = setup();
    clock.resumed();
    expect(clock.msSince("k")).toBe(0);
  });
});
