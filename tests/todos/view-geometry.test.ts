import { describe, expect, it } from "vitest";
import { nextViewState } from "../../src/renderer/todos/view-geometry";
import { fittedView, TITLE_BAR_H } from "../../src/renderer/ui/panel-layout";

const vp = { width: 1600, height: 900 };
const prev = fittedView(380, 200, vp, 22);

describe("nextViewState", () => {
  it("a width change is stored and the view refits centred at that width", () => {
    const next = { ...prev, x: 50, w: 500 };
    const out = nextViewState(prev, next, 200, vp);
    expect(out.viewWidth).toBe(500);
    expect(out.state).toEqual(fittedView(500, 200, vp, prev.z));
    expect(out.state.x).toBe(Math.round((vp.width - 500) / 2));
  });

  it("a drag or height-only resize is applied as given and stores nothing", () => {
    const next = { ...prev, x: 50, h: prev.h + 40 };
    const out = nextViewState(prev, next, 200, vp);
    expect(out.viewWidth).toBeUndefined();
    expect(out.state).toBe(next);
  });

  it("keeps the content height in the refit", () => {
    const out = nextViewState(prev, { ...prev, w: 420 }, 300, vp);
    expect(out.state.h).toBe(300 + TITLE_BAR_H);
  });
});
