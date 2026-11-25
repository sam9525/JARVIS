import { describe, expect, it } from "vitest";
import { nextViewState } from "../../src/renderer/todos/view-geometry";
import { fittedView, TITLE_BAR_H } from "../../src/renderer/ui/panel-layout";

const vp = { width: 1600, height: 900 };
const storedWidth = 380;
const fitted = fittedView(storedWidth, 200, vp, 22);

describe("nextViewState", () => {
  it("a width change is stored and the view refits centred at that width", () => {
    const next = { ...fitted, x: 50, w: 500 };
    const out = nextViewState(next, storedWidth, 200, vp);
    expect(out.viewWidth).toBe(500);
    expect(out.state).toEqual(fittedView(500, 200, vp, fitted.z));
    expect(out.state.x).toBe(Math.round((vp.width - 500) / 2));
  });

  it("the release frame of an east-edge drag repeats the width and stays centred and fitted", () => {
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
    expect(release.state).toEqual(fittedView(500, 200, vp, fitted.z));
  });

  it("a move drag snaps back to centre and stores nothing", () => {
    const out = nextViewState(
      { ...fitted, x: 50, y: 10 },
      storedWidth,
      200,
      vp,
    );
    expect(out.viewWidth).toBeUndefined();
    expect(out.state).toEqual(fitted);
  });

  it("a height-only resize snaps back to the fitted height", () => {
    const out = nextViewState(
      { ...fitted, h: fitted.h + 40 },
      storedWidth,
      200,
      vp,
    );
    expect(out.state.h).toBe(fitted.h);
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
