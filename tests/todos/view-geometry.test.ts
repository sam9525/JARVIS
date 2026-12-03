import { describe, expect, it } from "vitest";
import { nextViewState } from "../../src/renderer/todos/view-geometry";
import {
  BEZEL_INSET,
  fittedView,
  TITLE_BAR_H,
  TOP_INSET,
} from "../../src/renderer/ui/panel-layout";

const vp = { width: 1600, height: 900 };
const storedWidth = 380;
const fitted = fittedView(storedWidth, 200, vp, 22);

describe("nextViewState", () => {
  it("a width change is stored and the view refits at that width where it sits", () => {
    const next = { ...fitted, x: 50, w: 500 };
    const out = nextViewState(next, storedWidth, 200, vp);
    expect(out.viewWidth).toBe(500);
    expect(out.state.w).toBe(500);
    expect(out.state.x).toBe(50);
  });

  it("the release frame of an east-edge drag repeats the width and keeps its place and stays fitted", () => {
    const dragged = { ...fitted, w: 500, h: fitted.h + 90 };
    const first = nextViewState(dragged, storedWidth, 200, vp);
    const release = nextViewState(
      { ...fitted, w: 500, h: fitted.h + 90 },
      500,
      200,
      vp,
    );
    expect(first.viewWidth).toBe(500);
    expect(release.viewWidth).toBeUndefined();
    expect(release.state).toEqual(first.state);
    expect(release.state.h).toBe(fitted.h);
  });

  it("a move drag keeps the dropped position and stores nothing", () => {
    const out = nextViewState(
      { ...fitted, x: 50, y: 10 },
      storedWidth,
      200,
      vp,
    );
    expect(out.viewWidth).toBeUndefined();
    expect(out.state.x).toBe(50);
    expect(out.state.y).toBe(Math.max(10, TOP_INSET));
  });

  it("a height-only resize keeps the position and snaps to the fitted height", () => {
    const out = nextViewState(
      { ...fitted, x: 120, y: 80, h: fitted.h + 40 },
      storedWidth,
      200,
      vp,
    );
    expect(out.state.h).toBe(fitted.h);
    expect(out.state.x).toBe(120);
    expect(out.state.y).toBe(80);
  });

  it("a dragged view on a smaller window is clamped, not re-centred", () => {
    const small = { width: 800, height: 600 };
    const out = nextViewState(
      { ...fitted, x: 700, y: 100 },
      storedWidth,
      200,
      small,
    );
    expect(out.state.x).toBe(small.width - BEZEL_INSET - fitted.w);
  });

  it("keeps the content height in the refit", () => {
    const out = nextViewState({ ...fitted, w: 420 }, storedWidth, 300, vp);
    expect(out.state.h).toBe(300 + TITLE_BAR_H);
  });

  it("a collapsed view stays collapsed", () => {
    const out = nextViewState(
      { ...fitted, collapsed: true },
      storedWidth,
      200,
      vp,
    );
    expect(out.state.collapsed).toBe(true);
  });
});
