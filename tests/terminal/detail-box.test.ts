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
      offsetX: 0,
      offsetY: 0,
      room: 860,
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

  it("applies offsets", () => {
    expect(
      detailBox(panel(900, 60), { width: 340, offsetX: 100, offsetY: 50 }, vp),
    ).toMatchObject({
      left: 440,
      top: 110,
      offsetX: 100,
      offsetY: 50,
      maxHeight: 870,
    });
  });

  it("chooses the side with the offset counted", () => {
    expect(
      detailBox(panel(400, 60), { width: 340, offsetX: 30 }, vp).side,
    ).toBe("right");
  });

  it("clamps a stale offset on screen", () => {
    expect(
      detailBox(panel(900, 60), { width: 340, offsetY: -100 }, vp),
    ).toMatchObject({
      top: 20,
      offsetY: -40,
    });
    expect(
      detailBox(panel(900, 60), { width: 340, height: 300, offsetY: 900 }, vp),
    ).toMatchObject({
      top: 680,
      offsetY: 620,
    });
  });

  it("clamps a stale offsetX", () => {
    expect(
      detailBox(panel(400, 60), { width: 340, offsetX: 500 }, vp, "left"),
    ).toMatchObject({
      width: 280,
      offsetX: 80,
    });
  });

  it("keeps a huge or tiny box at the top gap", () => {
    const huge = detailBox(panel(900, 60), { width: 340, height: 5000 }, vp);
    expect(huge.top).toBe(20);
    expect(huge.height).toBe(huge.maxHeight);

    const tiny = detailBox(
      panel(900, 60),
      { width: 340, height: 300 },
      { width: 1600, height: 30 },
    );
    expect(tiny.top).toBe(20);
    expect(tiny.maxHeight).toBe(0);
    expect(tiny.height).toBe(0);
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
    });
    expect(
      stepSize({ width: 290, height: 215 }, "ArrowUp", "right", 215),
    ).toEqual({
      width: 290,
      height: 200,
    });
  });

  it("keeps offsets", () => {
    expect(
      stepSize(
        { width: 340, offsetX: 30, offsetY: -10 },
        "ArrowLeft",
        "left",
        300,
      ),
    ).toEqual({
      width: 360,
      offsetX: 30,
      offsetY: -10,
    });
    expect(
      stepSize(
        { width: 340, height: 300, offsetY: -10 },
        "ArrowDown",
        "left",
        300,
      ),
    ).toEqual({
      width: 340,
      height: 320,
      offsetY: -10,
    });
  });
});

describe("dragSize", () => {
  const s = { width: 340, height: 300, renderedHeight: 300 };
  const L = { room: 860, topRoom: 40 };

  it("widens from the outer edge only", () => {
    expect(dragSize(s, -50, 30, "left", "w", L)).toEqual({
      width: 390,
      height: 300,
    });
    expect(dragSize(s, 50, 0, "right", "e", L)).toEqual({
      width: 390,
      height: 300,
    });
  });

  it("moves the inner edge with the offset", () => {
    expect(dragSize(s, -30, 0, "left", "e", L)).toEqual({
      width: 310,
      height: 300,
      offsetX: 30,
    });
    expect(dragSize({ ...s, offsetX: 50 }, 30, 0, "left", "e", L)).toEqual({
      width: 370,
      height: 300,
      offsetX: 20,
    });
    expect(dragSize(s, 30, 0, "right", "w", L)).toEqual({
      width: 310,
      height: 300,
      offsetX: 30,
    });
  });

  it("moves the top with the offset", () => {
    expect(dragSize(s, 0, -30, "left", "n", L)).toEqual({
      width: 340,
      height: 330,
      offsetY: -30,
    });
  });

  it("holds the opposite edge at the limits", () => {
    expect(dragSize(s, 30, 0, "left", "e", L)).toEqual({
      width: 340,
      height: 300,
    });
    expect(dragSize(s, -100, 0, "left", "e", L)).toEqual({
      width: 280,
      height: 300,
      offsetX: 60,
    });
    expect(dragSize(s, 0, -100, "left", "n", L)).toEqual({
      width: 340,
      height: 340,
      offsetY: -40,
    });
    expect(dragSize(s, 0, 200, "left", "n", L)).toEqual({
      width: 340,
      height: 200,
      offsetY: 100,
    });
    expect(dragSize(s, -900, 0, "left", "w", L).width).toBe(860);
  });

  it("masks the other axis", () => {
    expect(
      dragSize({ width: 340, renderedHeight: 250 }, 0, 20, "left", "e", L),
    ).toEqual({ width: 340 });
    expect(dragSize(s, 40, 10, "left", "s", L)).toEqual({
      width: 340,
      height: 310,
    });
  });

  it("a tiny north drag moves the top only", () => {
    expect(
      dragSize({ width: 340, renderedHeight: 250 }, 0, 3, "left", "n", L),
    ).toEqual({
      width: 340,
      offsetY: 3,
    });
    expect(
      dragSize({ width: 340, renderedHeight: 250 }, 0, 20, "left", "n", L),
    ).toEqual({
      width: 340,
      height: 230,
      offsetY: 20,
    });
  });

  it("keeps the south deadzone", () => {
    expect(
      dragSize({ width: 340, renderedHeight: 250 }, 0, 5, "left", "s", L),
    ).toEqual({ width: 340 });
    expect(
      dragSize({ width: 340, renderedHeight: 250 }, -20, 5, "left", "sw", L),
    ).toEqual({ width: 360 });
  });
});

describe("a box shorter than its maximum", () => {
  const L = { room: 860, topRoom: 40 };
  const s = { width: 340, height: 906, renderedHeight: 300 };
  const line = { width: 340, height: 906, renderedHeight: 120 };

  it("growing keeps the maximum, shrinking lowers it", () => {
    expect(dragSize(s, 0, 50, "left", "s", L).height).toBe(906);
    expect(dragSize(s, 0, -50, "left", "s", L).height).toBe(250);
    expect(dragSize(s, 0, 50, "left", "n", L)).toMatchObject({
      height: 250,
      offsetY: 50,
    });
  });

  it("a width drag keeps it, also with a small vertical slip", () => {
    expect(dragSize(s, -50, 0, "left", "w", L).height).toBe(906);
    expect(dragSize(s, -50, -3, "left", "sw", L)).toEqual({
      width: 390,
      height: 906,
    });
  });

  it("a box under 200 px cannot lower it", () => {
    expect(dragSize(line, 0, -30, "left", "s", L).height).toBe(906);
    expect(dragSize(line, 0, 30, "left", "n", L)).toEqual({
      width: 340,
      height: 906,
    });
    expect(
      stepSize({ width: 340, height: 906 }, "ArrowUp", "left", 120).height,
    ).toBe(906);
  });
});
