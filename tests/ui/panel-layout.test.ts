import { describe, expect, it } from "vitest";
import {
  ASK_Z,
  COMPOSE_W,
  BEZEL_INSET,
  MIN_H,
  MIN_W,
  PREVIEW_Z,
  SETTINGS_Z,
  SNAP_PX,
  TITLE_BAR_H,
  TOP_INSET,
  VIEW_W,
  besideTodos,
  fittedView,
  fitHeight,
  fitWithin,
  nextLimit,
  Z_BASE,
  clampAll,
  clampToViewport,
  defaultPanel,
  grabTarget,
  movePanel,
  panelAt,
  previewZ,
  raise,
  rescaleAll,
  resizePanel,
  snapToEdges,
  titleBarAt,
} from "../../src/renderer/ui/panel-layout";
import type { PanelId, PanelMap, PanelState } from "../../src/shared/types";

const VP = { width: 1600, height: 900 };
const at = (x: number, y: number, w = 300, h = 400, z = 1): PanelState => ({
  x,
  y,
  w,
  h,
  collapsed: false,
  z,
});

describe("defaultPanel", () => {
  it("gives settings a fixed 250px width at any window size", () => {
    expect(defaultPanel("settings", VP).w).toBe(250);
    expect(
      defaultPanel("settings", { width: VP.width * 2, height: VP.height }).w,
    ).toBe(250);
  });

  it("sizes every panel as a fraction of the window, full height", () => {
    for (const id of ["terminal", "preview"] as const) {
      const p = defaultPanel(id, VP);
      // no fixed pixel sizes: doubling the window doubles the panel
      const big = defaultPanel(id, { width: VP.width * 2, height: VP.height });
      expect(big.w).toBeCloseTo(p.w * 2, 0);
      // every panel runs from the top line down to the bezel inset
      expect(p.y + p.h).toBe(VP.height - BEZEL_INSET);
    }
  });

  it("docks terminal and settings flush against the right frame", () => {
    for (const id of ["terminal", "settings"] as const)
      expect(defaultPanel(id, VP).x + defaultPanel(id, VP).w).toBe(
        VP.width - BEZEL_INSET,
      );
  });

  it("opens the to-do panel centred at half the window height", () => {
    const todos = defaultPanel("todos", VP);
    expect(todos.h).toBe(Math.round(VP.height * 0.5));
    expect(todos.x + todos.w / 2).toBeCloseTo(VP.width / 2, 0);
    expect(todos.y + todos.h / 2).toBeCloseTo(VP.height / 2, 0);
  });

  it("opens the chart 1040 wide, half high and centred", () => {
    const chart = defaultPanel("todo-chart", { width: 1280, height: 800 });
    expect(chart.w).toBe(1040);
    expect(chart.h).toBe(400);
    expect(chart.x + chart.w / 2).toBe(640);
  });

  it("caps the chart at a narrow window", () => {
    expect(defaultPanel("todo-chart", { width: 900, height: 800 }).w).toBe(880);
  });

  it("opens the review 900 by 560 and centred", () => {
    const review = defaultPanel("review", VP);
    expect([review.w, review.h]).toEqual([900, 560]);
    expect(review.x + review.w / 2).toBe(VP.width / 2);
    expect(review.y + review.h / 2).toBe(VP.height / 2);
  });

  it("clamps the review to a small window", () => {
    const vp = { width: 700, height: 400 };
    const review = defaultPanel("review", vp);
    expect(review.x).toBe(BEZEL_INSET);
    expect(review.y).toBe(TOP_INSET);
    expect(review.w).toBe(vp.width - BEZEL_INSET * 2);
    expect(review.h).toBe(vp.height - TOP_INSET - BEZEL_INSET);
  });

  it("opens the terminal folded, and nothing else", () => {
    expect(defaultPanel("terminal", VP).collapsed).toBe(true);
    expect(defaultPanel("preview", VP).collapsed).toBe(false);
    expect(defaultPanel("settings", VP).collapsed).toBe(false);
  });

  it("puts preview left and terminal right, leaving a centre channel", () => {
    const preview = defaultPanel("preview", VP);
    const terminal = defaultPanel("terminal", VP);
    expect(preview.x + preview.w).toBeLessThan(terminal.x);
  });

  it("never produces a panel that starts outside the viewport", () => {
    const tiny = { width: 400, height: 300 };
    for (const id of ["terminal", "preview", "settings"] as const) {
      const p = defaultPanel(id, tiny);
      expect(p.x).toBeGreaterThanOrEqual(BEZEL_INSET);
      expect(p.y).toBeGreaterThanOrEqual(BEZEL_INSET);
    }
  });

  it("gives the mouth picker a default panel inside the viewport", () => {
    const vp = { width: 1600, height: 900 };
    const p = defaultPanel("mouth", vp);
    expect(p.w).toBeGreaterThan(0);
    expect(p.x + p.w).toBeLessThanOrEqual(vp.width);
    expect(p.collapsed).toBe(false);
  });
});

describe("clampToViewport", () => {
  it("pulls a panel saved off the right edge back on screen", () => {
    const p = clampToViewport(at(5000, 100), VP);
    expect(p.x + p.w).toBeLessThanOrEqual(VP.width - BEZEL_INSET);
  });

  it("pulls a panel saved above the top edge back on screen", () => {
    expect(clampToViewport(at(100, -500), VP).y).toBe(TOP_INSET);
  });

  it("shrinks a panel wider than the viewport", () => {
    const p = clampToViewport(at(0, 0, 9000, 9000), {
      width: 800,
      height: 600,
    });
    expect(p.w).toBeLessThanOrEqual(800 - BEZEL_INSET * 2);
    expect(p.h).toBeLessThanOrEqual(600 - BEZEL_INSET * 2);
  });

  it("never shrinks below the minimums, even on a tiny viewport", () => {
    const p = clampToViewport(at(0, 0, 300, 400), { width: 100, height: 100 });
    expect(p.w).toBe(MIN_W);
    expect(p.h).toBe(MIN_H);
    expect(p.x).toBe(BEZEL_INSET);
  });

  it("leaves an already-valid panel untouched", () => {
    const p = at(100, 100);
    expect(clampToViewport(p, VP)).toEqual(p);
  });
});

describe("snapToEdges", () => {
  it("snaps a near-left panel to the bezel inset", () => {
    expect(snapToEdges(at(BEZEL_INSET + SNAP_PX - 1, 300), VP).x).toBe(
      BEZEL_INSET,
    );
  });

  it("snaps a near-right panel flush to the right bezel", () => {
    const p = at(VP.width - 300 - BEZEL_INSET - (SNAP_PX - 1), 300);
    expect(snapToEdges(p, VP).x + p.w).toBe(VP.width - BEZEL_INSET);
  });

  it("leaves a panel in open space alone", () => {
    const p = at(600, 400);
    expect(snapToEdges(p, VP)).toEqual(p);
  });

  it("snaps a folded panel by its title bar width", () => {
    const box = { w: 180, h: TITLE_BAR_H };
    const p = at(VP.width - BEZEL_INSET - box.w - (SNAP_PX - 1), 300);
    expect(snapToEdges(p, VP, box).x + box.w).toBe(VP.width - BEZEL_INSET);
  });
});

describe("movePanel", () => {
  it("adds the delta and clamps in one step", () => {
    expect(movePanel(at(100, 100), 50, -30, VP)).toMatchObject({
      x: 150,
      y: 70,
    });
  });

  it("cannot be dragged off the left edge", () => {
    expect(movePanel(at(100, 100), -9999, 0, VP).x).toBe(BEZEL_INSET);
  });

  it("clamps a folded panel by its title bar, not its expanded box", () => {
    // full height and full width: without the box it cannot move at all
    const p = at(BEZEL_INSET, TOP_INSET, 300, 846);
    const box = { w: 180, h: TITLE_BAR_H };
    const next = movePanel(p, 9999, 9999, VP, box);
    expect(next.y).toBe(VP.height - BEZEL_INSET - TITLE_BAR_H);
    expect(next.x).toBe(VP.width - BEZEL_INSET - box.w);
    expect(next.w).toBe(p.w); // the expanded geometry survives the move
    expect(next.h).toBe(p.h);
  });
});

describe("resizePanel", () => {
  it("grows from the bottom-right grip, leaving x/y fixed", () => {
    const p = resizePanel(at(100, 100, 300, 400), 40, 25, VP);
    expect(p).toMatchObject({ x: 100, y: 100, w: 340, h: 425 });
  });

  it("refuses to shrink past the minimums", () => {
    const p = resizePanel(at(100, 100, 300, 400), -9999, -9999, VP);
    expect(p.w).toBe(MIN_W);
    expect(p.h).toBe(MIN_H);
  });

  it("moves the origin on the west/north handles, holding the far edge", () => {
    const p = resizePanel(at(100, 100, 300, 400), -40, -25, VP, "nw");
    expect(p).toMatchObject({ x: 60, y: 75, w: 340, h: 425 });
  });

  it("keeps the far edge still when a west drag hits the minimum", () => {
    const p = resizePanel(at(100, 100, 300, 400), 9999, 0, VP, "w");
    expect(p.w).toBe(MIN_W);
    expect(p.x + p.w).toBe(400); // where the right edge started
  });

  it("clamps a west drag at the bezel instead of widening past it", () => {
    const p = resizePanel(at(100, 100, 300, 400), -9999, 0, VP, "w");
    expect(p.x).toBe(BEZEL_INSET);
    expect(p.x + p.w).toBe(400);
  });

  it("moves maxH by the drag rule, and leaves a panel without one alone", () => {
    const p = { ...at(100, 100, 300, 200), maxH: 360 };
    expect(resizePanel(p, 0, 50, VP).maxH).toBe(360);
    expect(resizePanel(p, 0, 250, VP).maxH).toBe(450);
    expect(resizePanel(p, 0, -50, VP).maxH).toBe(150);
    expect(resizePanel(p, 0, 50, VP, "n").maxH).toBe(150);
    expect(resizePanel(p, 80, -3, VP, "se")).toMatchObject({
      w: 380,
      maxH: 360,
    });
    expect(resizePanel(p, 0, 0, VP).maxH).toBe(360);
    // past the bottom inset the bottom edge stops; the panel must not slide up
    expect(resizePanel({ ...p, y: 600 }, 0, 400, VP).y).toBe(600);
    expect("maxH" in resizePanel(at(100, 100, 300, 200), 0, 50, VP)).toBe(
      false,
    );
  });
});

describe("raise", () => {
  it("puts the named panel above every other", () => {
    const panels: PanelMap = {
      terminal: at(0, 0, 300, 400, 1),
      preview: at(0, 0, 300, 400, 5),
    };
    const next = raise(panels, "terminal");
    expect(next.terminal!.z).toBeGreaterThan(next.preview!.z);
  });

  it("is a no-op for a panel already on top and normalised", () => {
    const panels: PanelMap = {
      terminal: at(0, 0, 300, 400, Z_BASE + 1),
      preview: at(0, 0, 300, 400, Z_BASE),
    };
    expect(raise(panels, "terminal")).toEqual(panels);
  });

  it("ignores a panel that is not in the map", () => {
    const panels: PanelMap = { terminal: at(0, 0, 300, 400, 1) };
    expect(raise(panels, "settings")).toEqual(panels);
  });
});

describe("titleBarAt", () => {
  const panels: PanelMap = {
    terminal: at(100, 100, 300, 400, 1),
    preview: at(150, 110, 300, 400, 5),
  };

  it("finds the title bar under the point", () => {
    expect(titleBarAt({ terminal: panels.terminal }, 120, 105)).toBe(
      "terminal",
    );
  });

  it("returns null for a point in the panel body", () => {
    expect(titleBarAt({ terminal: panels.terminal }, 120, 300)).toBeNull();
  });

  it("returns null for a point on bare ground", () => {
    expect(titleBarAt(panels, 900, 800)).toBeNull();
  });

  it("prefers the topmost panel where two overlap", () => {
    expect(titleBarAt(panels, 200, 115)).toBe("preview");
  });

  it("treats a collapsed panel as title bar only", () => {
    const collapsed: PanelMap = {
      terminal: { ...at(100, 100, 300, 400), collapsed: true },
    };
    expect(titleBarAt(collapsed, 120, 105)).toBe("terminal");
    expect(panelAt(collapsed, 120, 300)).toBeNull();
  });
});

describe("panelAt", () => {
  it("hits anywhere inside an expanded panel", () => {
    const panels: PanelMap = { terminal: at(100, 100, 300, 400) };
    expect(panelAt(panels, 120, 300)).toBe("terminal");
    expect(panelAt(panels, 900, 300)).toBeNull();
  });
});

describe("clampAll", () => {
  it("re-clamps every panel when the viewport shrinks", () => {
    const panels: PanelMap = {
      terminal: at(1400, 700),
      preview: at(1200, 600),
    };
    const next = clampAll(panels, { width: 800, height: 600 });
    for (const p of Object.values(next)) {
      expect(p.x + p.w).toBeLessThanOrEqual(800 - BEZEL_INSET);
      expect(p.y + p.h).toBeLessThanOrEqual(600 - BEZEL_INSET);
    }
  });
});

describe("grabTarget", () => {
  const panels: PanelMap = { terminal: at(100, 100, 300, 400, 1) };

  it("latches the panel whose title bar the pinch closed over", () => {
    expect(grabTarget(panels, { x: 120, y: 105 }, undefined)).toBe("terminal");
  });

  it("returns null for a pinch that closed over bare ground — graph pans", () => {
    expect(grabTarget(panels, { x: 900, y: 800 }, undefined)).toBeNull();
  });

  it("keeps the latched panel as the hand wanders off the title bar", () => {
    expect(grabTarget(panels, { x: 900, y: 800 }, "terminal")).toBe("terminal");
  });

  it("keeps a decided no-grab, so a pan cannot yank a panel it sweeps over", () => {
    // null is a decision, not "undecided" — this is the whole reason the
    // parameter distinguishes null from undefined
    expect(grabTarget(panels, { x: 120, y: 105 }, null)).toBeNull();
  });

  it("returns null before any cursor has arrived", () => {
    expect(grabTarget(panels, null, undefined)).toBeNull();
  });
});

describe("TITLE_BAR_H", () => {
  it("is tall enough to be a hand-drag target", () => {
    expect(TITLE_BAR_H).toBeGreaterThanOrEqual(24);
  });
});

describe("z-index band (I2)", () => {
  it("defaultPanel starts inside the spec's 20-40 panel band", () => {
    for (const id of ["terminal", "preview", "settings"] as const) {
      const z = defaultPanel(id, VP).z;
      expect(z).toBeGreaterThanOrEqual(20);
      expect(z).toBeLessThanOrEqual(40);
    }
  });

  it("keeps a raised panel below settings when every panel is in the map", () => {
    const ids: PanelId[] = [
      "terminal",
      "preview",
      "settings",
      "mouth",
      "ask",
      "todos",
      "todo-chart",
      "compose",
      "view",
      "git",
      "progress",
      "review",
    ];
    const panels: PanelMap = {};
    for (const id of ids) panels[id] = at(0, 0, 300, 400, Z_BASE);
    expect(raise(panels, "review").review!.z).toBeLessThan(SETTINGS_Z);
    expect(SETTINGS_Z).toBe(Z_BASE + 12);
  });

  it("raise renormalises instead of growing without bound", () => {
    let panels: PanelMap = {
      terminal: at(0, 0, 300, 400, Z_BASE),
      preview: at(0, 0, 300, 400, Z_BASE + 1),
    };
    // toggle focus back and forth well past what `top + 1` could sustain
    // inside the 20-40 band
    for (let i = 0; i < 50; i++)
      panels = raise(panels, i % 2 === 0 ? "terminal" : "preview");
    for (const p of Object.values(panels)) {
      expect(p.z).toBeGreaterThanOrEqual(20);
      expect(p.z).toBeLessThanOrEqual(40);
    }
  });

  it("still puts the raised panel strictly above the others after renormalising", () => {
    const panels: PanelMap = {
      terminal: at(0, 0, 300, 400, Z_BASE),
      preview: at(0, 0, 300, 400, Z_BASE + 1),
      settings: at(0, 0, 300, 400, Z_BASE + 2),
    };
    const next = raise(panels, "terminal");
    expect(next.terminal!.z).toBeGreaterThan(next.preview!.z);
    expect(next.terminal!.z).toBeGreaterThan(next.settings!.z);
  });

  it("renormalises a lone legacy panel stuck below the band into it", () => {
    // a layout with exactly one panel ever focused/moved has a one-entry
    // map — `target.z === top` is trivially true there, so a stale z:1
    // (below the bezel at 10 and the overlay at 15) must still fall
    // through to renormalisation instead of short-circuiting as a no-op
    const panels: PanelMap = { terminal: at(0, 0, 300, 400, 1) };
    const next = raise(panels, "terminal");
    expect(next.terminal!.z).toBe(Z_BASE);
  });

  it("is a no-op for a one-entry map already normalised at Z_BASE", () => {
    const panels: PanelMap = { terminal: at(0, 0, 300, 400, Z_BASE) };
    expect(raise(panels, "terminal")).toBe(panels);
  });

  // App must persist raise's whole output, not just the focused entry. Keeping
  // only next[id] leaves the others on their old z until two tie — and a tie
  // satisfies `target.z === top && normalised`, so raise short-circuits from
  // then on and focus never reorders anything again.
  it("keeps z strictly ordered when the caller writes the whole map back", () => {
    let panels: PanelMap = {
      terminal: at(0, 0, 300, 400, Z_BASE),
      settings: at(0, 0, 300, 400, Z_BASE + 1),
    };
    for (const id of [
      "terminal",
      "settings",
      "terminal",
      "settings",
    ] as const) {
      panels = { ...panels, ...raise(panels, id) };
      const others = (Object.keys(panels) as Array<keyof typeof panels>)
        .filter((k) => k !== id)
        .map((k) => panels[k]!.z);
      expect(Math.min(...others)).toBeLessThan(panels[id]!.z);
    }
  });
});

describe("rescaleAll", () => {
  const from = { width: 1000, height: 700 };
  const to = { width: 2000, height: 1400 };

  it("keeps a right/bottom-docked panel docked when the window grows", () => {
    const docked = at(
      from.width - BEZEL_INSET - 400,
      from.height - BEZEL_INSET - 300,
      400,
      300,
    );
    const p = rescaleAll({ terminal: docked }, from, to).terminal!;
    expect(p.x + p.w).toBe(to.width - BEZEL_INSET);
    expect(p.y + p.h).toBe(to.height - BEZEL_INSET);
  });

  it("holds the settings width and its right dock when the window grows", () => {
    const docked = at(from.width - BEZEL_INSET - 250, TOP_INSET, 250, 600);
    const p = rescaleAll({ settings: docked }, from, to).settings!;
    expect(p.w).toBe(250);
    expect(p.x + p.w).toBe(to.width - BEZEL_INSET);
  });

  it("scales a panel's size with the window, not just its position", () => {
    const p = rescaleAll(
      { preview: at(510, 360, 400, 300) },
      from,
      to,
    ).preview!;
    const span = (v: number, lead: number) => v - lead - BEZEL_INSET;
    expect(p.w / 400).toBeCloseTo(
      span(to.width, BEZEL_INSET) / span(from.width, BEZEL_INSET),
      2,
    );
    expect(p.h / 300).toBeCloseTo(
      span(to.height, TOP_INSET) / span(from.height, TOP_INSET),
      2,
    );
    expect(p.x).toBeGreaterThan(510);
    expect(p.y).toBeGreaterThan(360);
  });

  it("shrinks a panel back down when the window shrinks", () => {
    const p = rescaleAll(
      { preview: at(510, 360, 400, 300) },
      to,
      from,
    ).preview!;
    expect(p.w).toBeLessThan(400);
    expect(p.h).toBeLessThan(300);
  });

  it("keeps an inset-flush panel flush", () => {
    const p = rescaleAll(
      { preview: at(BEZEL_INSET, TOP_INSET) },
      from,
      to,
    ).preview!;
    expect(p.x).toBe(BEZEL_INSET);
    expect(p.y).toBe(TOP_INSET);
  });

  it("only clamps when the viewport is unchanged", () => {
    const panels: PanelMap = { preview: at(100, 100) };
    expect(rescaleAll(panels, from, from).preview).toBe(panels.preview);
  });

  it("scales maxH with the vertical span, floors at MIN_H, and skips panels without one", () => {
    const a = { width: 1600, height: 900 };
    const b = { width: 1600, height: 1200 };
    const fy =
      (b.height - TOP_INSET - BEZEL_INSET) /
      (a.height - TOP_INSET - BEZEL_INSET);
    const progress: PanelState = { ...at(100, 100, 640, 200), maxH: 360 };
    const grown = rescaleAll({ progress }, a, b).progress;
    expect(grown?.maxH).toBe(Math.round(360 * fy));

    const shrunk = rescaleAll({ progress }, a, {
      width: 1600,
      height: 200,
    }).progress;
    expect(shrunk?.maxH).toBe(MIN_H);

    const plain = rescaleAll({ preview: at(100, 100, 300, 200) }, a, b).preview;
    expect(plain).toBeDefined();
    expect(plain && "maxH" in plain).toBe(false);
  });
});

describe("the reserved top line", () => {
  it("never lets a drag put a panel over the header row", () => {
    expect(movePanel(at(100, TOP_INSET), 0, -999, VP).y).toBe(TOP_INSET);
  });

  it("never lets a north resize grow a panel over it", () => {
    expect(resizePanel(at(100, TOP_INSET + 50), 0, -999, VP, "n").y).toBe(
      TOP_INSET,
    );
  });

  it("snaps the top edge to it, not to the bezel inset", () => {
    expect(snapToEdges(at(100, TOP_INSET + SNAP_PX - 1), VP).y).toBe(TOP_INSET);
  });
});

describe("the ask panel's geometry", () => {
  it("centres a fixed 560x420 box", () => {
    const p = defaultPanel("ask", { width: 1600, height: 1000 });
    expect(p.w).toBe(560);
    expect(p.h).toBe(420);
    expect(p.x).toBe(Math.round((1600 - 560) / 2));
    expect(p.y).toBe(Math.round((1000 - 420) / 2));
  });

  it("outranks settings", () => {
    expect(ASK_Z).toBeGreaterThan(SETTINGS_Z);
  });

  it("keeps its width when the window resizes", () => {
    const from = { width: 1600, height: 1000 };
    const to = { width: 2400, height: 1000 };
    const out = rescaleAll({ ask: defaultPanel("ask", from) }, from, to);
    expect(out.ask!.w).toBe(560);
  });
});

describe("the to-do list across a maximize", () => {
  const from = { width: 1280, height: 800 };
  const to = { width: 1920, height: 1080 };

  it("keeps a centred list centred", () => {
    const out = rescaleAll({ todos: defaultPanel("todos", from) }, from, to);
    const t = out.todos!;
    expect(t.x + t.w / 2).toBeCloseTo(to.width / 2, 0);
  });

  it("keeps the composer beside the list", () => {
    const todos = defaultPanel("todos", from);
    const compose = besideTodos(todos, from);
    const out = rescaleAll({ todos, compose }, from, to);
    expect(out.compose!.x - out.todos!.x).toBe(compose.x - todos.x);
    // and back again
    const back = rescaleAll(out, to, from);
    expect(back.compose!.x - back.todos!.x).toBe(compose.x - todos.x);
  });

  it("keeps the chart's width across a maximize", () => {
    const small = { width: 1280, height: 800 };
    const chart = defaultPanel("todo-chart", small);
    const out = rescaleAll({ "todo-chart": chart }, small, {
      width: 1920,
      height: 1080,
    });
    expect(out["todo-chart"]!.w).toBe(1040);
  });

  it("keeps the composer beside the chart when the chart is the list box in use", () => {
    const small = { width: 1920, height: 900 };
    const big = { width: 2560, height: 1200 };
    const todos = at(20, 100, 380, 450);
    const chart = at(300, 200, 1040, 400);
    const compose = besideTodos(chart, small);
    const out = rescaleAll(
      { todos, "todo-chart": chart, compose },
      small,
      big,
      "todo-chart",
    );
    expect(out.compose!.x - out["todo-chart"]!.x).toBe(compose.x - chart.x);
  });
});

describe("besideTodos", () => {
  it("opens flush right of the list, top-aligned and as tall", () => {
    const todos = at(600, 200, 380, 450, 25);
    expect(besideTodos(todos, VP)).toEqual({
      ...at(988, 200, COMPOSE_W, 450, 25),
    });
  });

  it("flips to the left when the right edge has no room", () => {
    const todos = at(1200, 200, 380, 450);
    expect(besideTodos(todos, VP).x).toBe(1200 - 8 - COMPOSE_W);
  });

  it("stays tall enough for the chips beside a short list", () => {
    expect(besideTodos(at(600, 200, 380, 150), VP).h).toBe(320);
  });
});

describe("fittedView", () => {
  it("centres a box sized from its content plus the title bar", () => {
    expect(fittedView(VIEW_W, 200, VP, 25)).toEqual({
      w: 380,
      h: 238,
      x: 610,
      y: 331,
      collapsed: false,
      z: 25,
    });
  });
  it("caps the height at the space between the top line and the bezel", () => {
    const p = fittedView(VIEW_W, 5000, VP, 1);
    expect(p.h).toBe(VP.height - TOP_INSET - BEZEL_INSET);
    expect(p.y).toBe(TOP_INSET);
  });
  it("floors the height at MIN_H", () => {
    expect(fittedView(VIEW_W, 0, VP, 1).h).toBe(MIN_H);
  });
  it("keeps a too-wide request inside the bezel", () => {
    expect(fittedView(3000, 200, VP, 1).w).toBe(VP.width - 20);
  });
  it("lets the view panel change width when the window is rescaled", () => {
    const view = fittedView(VIEW_W, 200, VP, 1);
    const out = rescaleAll({ view }, VP, { width: 3200, height: 900 });
    expect(out.view?.w).toBeGreaterThan(VIEW_W);
  });
});

describe("fitHeight", () => {
  it("keeps x, y and w and sets h to content plus the title bar", () => {
    const out = fitHeight(at(300, 200, 400, 500), 150, VP);
    expect(out.h).toBe(150 + TITLE_BAR_H);
    expect(out.x).toBe(300);
    expect(out.y).toBe(200);
    expect(out.w).toBe(400);
  });
  it("never goes under MIN_H", () => {
    expect(fitHeight(at(300, 200, 400, 500), 10, VP).h).toBe(MIN_H);
  });
  it("clamps to the viewport and moves up to fit", () => {
    const out = fitHeight(at(300, 200, 400, 500), 5000, VP);
    expect(out.h).toBe(VP.height - TOP_INSET - BEZEL_INSET);
    expect(out.y).toBe(TOP_INSET);
  });
  it("returns the same object when nothing changes", () => {
    const p = at(300, 200, 400, 150 + TITLE_BAR_H);
    expect(fitHeight(p, 150, VP)).toBe(p);
  });
});

describe("nextLimit", () => {
  it("keeps the limit when the height did not really change", () => {
    expect(nextLimit(906, 300, 300)).toBe(906);
    expect(nextLimit(906, 300, 293)).toBe(906);
    expect(nextLimit(906, 300, 307)).toBe(906);
  });
  it("shrinking sets it, growing only raises it", () => {
    expect(nextLimit(906, 300, 250)).toBe(250);
    expect(nextLimit(906, 300, 350)).toBe(906);
    expect(nextLimit(300, 300, 500)).toBe(500);
  });
  it("growing without a limit stays without one", () => {
    expect(nextLimit(undefined, 300, 500)).toBeUndefined();
    expect(nextLimit(undefined, 300, 250)).toBe(250);
  });
});

describe("fitWithin", () => {
  it("takes today's height as the maximum on the first fit", () => {
    expect(fitWithin(at(100, 100, 300, 360), 162, VP)).toMatchObject({
      h: 162 + TITLE_BAR_H,
      maxH: 360,
    });
  });
  it("stops at the maximum and floors at MIN_H", () => {
    const p = { ...at(100, 100, 300, 200), maxH: 360 };
    expect(fitWithin(p, 2000, VP)).toMatchObject({ h: 360, maxH: 360 });
    expect(fitWithin(p, 10, VP).h).toBe(MIN_H);
    expect(fitWithin({ ...p, maxH: 50 }, 2000, VP)).toMatchObject({
      h: MIN_H,
      maxH: MIN_H,
    });
  });
  it("returns the same object when nothing changes", () => {
    const p = fitWithin({ ...at(100, 100, 300, 360), maxH: 360 }, 162, VP);
    expect(fitWithin(p, 162, VP)).toBe(p);
    // the window, not maxH, is what stops this one
    const tall = fitWithin({ ...at(100, 100, 300, 360), maxH: 5000 }, 4000, VP);
    expect(tall.maxH).toBe(5000);
    expect(fitWithin(tall, 4000, VP)).toBe(tall);
  });
});

describe("previewZ", () => {
  it("puts a pinned, focused preview above the question and settings", () => {
    expect(previewZ(true, true, 22)).toBe(PREVIEW_Z);
    expect(PREVIEW_Z).toBeGreaterThan(ASK_Z);
    expect(ASK_Z).toBeGreaterThan(SETTINGS_Z);
    expect(PREVIEW_Z).toBeLessThan(48);
  });
  it("pinned but unfocused keeps the stored z", () => {
    expect(previewZ(true, false, 22)).toBe(22);
  });
  it("unpinned keeps the stored z even when focused", () => {
    expect(previewZ(false, true, 25)).toBe(25);
  });
});
