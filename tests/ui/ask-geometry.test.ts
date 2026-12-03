import { describe, expect, it } from "vitest";
import { nextAskState } from "../../src/renderer/ui/ask-geometry";
import { TITLE_BAR_H } from "../../src/renderer/ui/panel-layout";

const vp = { width: 1600, height: 900 };
const current = { x: 300, y: 200, w: 400, h: 300, z: 30, collapsed: false };

describe("nextAskState", () => {
  it("fits the height to the content when the width changes", () => {
    const out = nextAskState({ ...current, w: 520 }, current, 250, vp);
    expect(out.w).toBe(520);
    expect(out.h).toBe(250 + TITLE_BAR_H);
  });

  it("leaves the height alone when only the position changes", () => {
    const moved = { ...current, x: 340 };
    expect(nextAskState(moved, current, 250, vp)).toBe(moved);
  });

  it("leaves a width change alone before the content has reported a height", () => {
    const wider = { ...current, w: 520 };
    expect(nextAskState(wider, current, 0, vp)).toBe(wider);
  });
});
