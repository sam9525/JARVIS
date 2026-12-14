import { describe, expect, it } from "vitest";
import {
  detailBox,
  dragSize,
  stepSize,
} from "../../src/renderer/terminal/detail-box";

const panel = (left: number, top: number, w = 400) => ({
  left,
  right: left + w,
  top,
});

const vp = { width: 1600, height: 1000 };

describe("detailBox", () => {
  it("places the box to the left of the panel when there is room", () => {
    expect(detailBox(panel(900, 60), { width: 340 }, vp)).toEqual({
      side: "left",
      left: 540,
      top: 60,
      width: 340,
      maxHeight: 920,
    });
  });

  it("flips to the right when there is not enough room on the left", () => {
    expect(detailBox(panel(120, 60), { width: 340 }, vp)).toMatchObject({
      side: "right",
      left: 540,
    });
  });

  it("lifts the box when the panel sits near the bottom of the viewport", () => {
    expect(detailBox(panel(900, 900), { width: 340 }, vp)).toMatchObject({
      top: 660,
      maxHeight: 320,
    });
  });

  it("clamps a stored width larger than the window", () => {
    const box = detailBox(
      panel(560, 60),
      { width: 1200 },
      { width: 1000, height: 800 },
    );
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.left + box.width).toBeLessThanOrEqual(1000);
  });

  it("never goes below zero room", () => {
    const box = detailBox(
      { left: 30, right: 970, top: 60 },
      { width: 340 },
      { width: 1000, height: 800 },
    );
    expect(box.width).toBe(0);
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.left).toBeLessThanOrEqual(1000);
  });

  it("a locked side with no room stays on screen", () => {
    const box = detailBox(
      { left: 100, right: 990, top: 60 },
      { width: 340 },
      { width: 1000, height: 800 },
      "right",
    );
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.left + box.width).toBeLessThanOrEqual(1000);
  });

  it("a short window never gives a negative height", () => {
    const box = detailBox(
      panel(900, 60),
      { width: 340, height: 300 },
      { width: 1600, height: 30 },
    );
    expect(box.maxHeight).toBe(0);
    expect(box.height).toBe(0);
  });

  it("keeps the locked side even when the opposite side has more room", () => {
    expect(detailBox(panel(120, 60), { width: 340 }, vp, "left").side).toBe(
      "left",
    );
  });

  it("clamps a stored height and omits height when unset", () => {
    const tall = detailBox(panel(900, 60), { width: 340, height: 5000 }, vp);
    expect(tall.height).toBe(tall.maxHeight);

    const short = detailBox(panel(900, 60), { width: 340, height: 50 }, vp);
    expect(short.height).toBe(200);

    const auto = detailBox(panel(900, 60), { width: 340 }, vp);
    expect(auto.height).toBeUndefined();
    expect("height" in auto).toBe(false);
  });
});

describe("stepSize", () => {
  it("widens toward the outer side and narrows toward the panel", () => {
    expect(stepSize({ width: 340 }, "ArrowLeft", "left", 300)).toEqual({
      width: 360,
    });
    expect(stepSize({ width: 340 }, "ArrowRight", "left", 300)).toEqual({
      width: 320,
    });
    expect(stepSize({ width: 340 }, "ArrowRight", "right", 300)).toEqual({
      width: 360,
    });
  });

  it("adjusts height from renderedHeight or stored height and floors at minimum", () => {
    expect(stepSize({ width: 340 }, "ArrowDown", "left", 300)).toEqual({
      width: 340,
      height: 320,
    });
    expect(
      stepSize({ width: 290, height: 205 }, "ArrowUp", "right", 205),
    ).toEqual({
      width: 290,
      height: 200,
    });
  });
});

describe("dragSize", () => {
  it("widens toward the outer side, resizes vertically, floors width, and applies vertical deadzone only while auto", () => {
    expect(
      dragSize({ width: 340, renderedHeight: 300 }, -50, 0, "left"),
    ).toEqual({ width: 390 });
    expect(
      dragSize({ width: 340, renderedHeight: 300 }, 0, 40, "right"),
    ).toEqual({ width: 340, height: 340 });
    expect(
      dragSize({ width: 300, renderedHeight: 300 }, 100, 0, "left").width,
    ).toBe(280);
    expect(
      dragSize({ width: 340, renderedHeight: 300 }, -50, 5, "left"),
    ).toEqual({ width: 390 });
    expect(
      dragSize({ width: 340, height: 300, renderedHeight: 300 }, 0, 5, "left"),
    ).toEqual({ width: 340, height: 305 });
  });
});
