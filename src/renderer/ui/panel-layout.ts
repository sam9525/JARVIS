// All floating-panel geometry, with no DOM and no React — Panel.tsx maps this
// straight onto inline styles. Same split as ring-layout.ts: the maths is
// testable without a browser, and the component stays a shell.

import type { PanelId, PanelMap, PanelState } from "../../shared/types";

// Every title bar is this tall, the height the terminal's session tabs need,
// so a panel with tabs and one without line up.
export const TITLE_BAR_H = 38;
export const MIN_W = 240;
export const MIN_H = 120;
export const SNAP_PX = 16;
/** the bezel's own inset — panels stop at the frame, not the window edge */
export const BEZEL_INSET = 10;
/**
 * The top line is reserved: the bezel title, its tick rail and the shared
 * control row (HomeHeader's summary and the ✋ ↻ ⚙ cluster) all live there and
 * are pointer-transparent, so a panel parked over them would hide controls
 * that cannot be clicked back out. Clears the tallest of the three — the 27px
 * buttons hung at top-2 — with a margin.
 */
export const TOP_INSET = 44;
/**
 * The bottom of the panel band, above the bezel (10) and overlay (15). The
 * whole band, the tool panels included, stays below the sweep (48).
 */
export const Z_BASE = 20;
/**
 * Settings is a tool window over the panels it configures, so it sits above
 * the whole `raise` band rather than taking part in it. Read at render and at
 * hit-test time, which is why a stored z can never demote it.
 */
// one past the highest z `raise` gives when all 12 panel ids are in the map
export const SETTINGS_Z = Z_BASE + 12;
/**
 * A pending question outranks the settings panel, and for the same reason
 * settings outranks the raise band: read at render time, so a stored z can
 * never demote it. You cannot configure your way out of being asked.
 */
export const ASK_Z = SETTINGS_Z + 10;
/**
 * A preview the user opened from a question outranks that question, but only
 * while focused, so clicking the question hands the top back.
 */
export const PREVIEW_Z = ASK_Z + 1;

export function previewZ(
  pinned: boolean,
  focused: boolean,
  storedZ: number,
): number {
  return pinned && focused ? PREVIEW_Z : storedZ;
}

/** the ask panel is a fixed box; a question reads the same at any window size */
const ASK_W = 560;
const ASK_H = 420;
const TODOS_W = 380;
/** the chart is a map of cards side by side, so it has a box of its own */
const TODO_CHART_W = 1040;
const GIT_W = 860;
const GIT_H = 520;
const PROGRESS_W = 640;
const PROGRESS_H = 360;
const REVIEW_W = 900;
const REVIEW_H = 560;
export const COMPOSE_W = 340;
export const VIEW_W = 380;
/** tall enough for the text box and a few rows of project chips */
const COMPOSE_MIN_H = 320;
/** the space between the to-do list and its composer */
const BESIDE_GAP = 8;

export type Viewport = { width: number; height: number };

const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(v, hi));

/** the workspace rail is a fixed 56px column; a panel must not cover its pips */
const RAIL_CLEAR = 66;
/** default width, as a fraction of the window */
const WIDTH: Record<"terminal" | "preview", number> = {
  // wide enough for Claude Code's TUI — the panel you actually work in
  terminal: 0.36,
  preview: 0.36,
};
/**
 * Panels sized in pixels rather than as a fraction of the window. A control
 * column reads the same at any window size, so a wider window widens the graph
 * behind it and leaves these alone: rescaleAll skips their width too, which is
 * what keeps a maximize from stretching them.
 */
const FIXED_W: Partial<Record<PanelId, number>> = {
  settings: 250,
  ask: ASK_W,
  todos: TODOS_W,
  "todo-chart": TODO_CHART_W,
  compose: COMPOSE_W,
};
/** the picker is a fixed 520px canvas, so its panel is sized in pixels too */
const MOUTH_W = 720;

/**
 * Defaults, entirely proportional to the current window: every panel runs the
 * full height between the top line and the bezel, preview opens left of the
 * rail and the other two dock flush right. Todos is the exception: a
 * half-height box in the middle. So the arrangement reads the same on
 * a laptop as on a 4K monitor instead of drifting toward one corner.
 */
export function defaultPanel(id: PanelId, vp: Viewport): PanelState {
  if (id === "ask")
    return clampToViewport(
      {
        x: Math.round((vp.width - ASK_W) / 2),
        y: Math.round((vp.height - ASK_H) / 2),
        w: ASK_W,
        h: ASK_H,
        collapsed: false,
        z: ASK_Z,
      },
      vp,
    );
  if (id === "todos" || id === "todo-chart") {
    // half height, centred; TodoPanel fits it to its content
    const w = id === "todos" ? TODOS_W : TODO_CHART_W;
    const h = Math.round(vp.height * 0.5);
    return clampToViewport(
      {
        x: Math.round((vp.width - w) / 2),
        y: Math.round((vp.height - h) / 2),
        w,
        h,
        collapsed: false,
        z: Z_BASE,
      },
      vp,
    );
  }
  if (id === "git")
    return clampToViewport(
      {
        x: Math.round((vp.width - GIT_W) / 2),
        y: Math.round((vp.height - GIT_H) / 2),
        w: GIT_W,
        h: GIT_H,
        collapsed: false,
        z: Z_BASE,
      },
      vp,
    );
  if (id === "progress")
    return clampToViewport(
      {
        x: Math.round((vp.width - PROGRESS_W) / 2),
        y: Math.round((vp.height - PROGRESS_H) / 2),
        w: PROGRESS_W,
        h: PROGRESS_H,
        collapsed: false,
        z: Z_BASE,
      },
      vp,
    );
  if (id === "review")
    return clampToViewport(
      {
        x: Math.round((vp.width - REVIEW_W) / 2),
        y: Math.round((vp.height - REVIEW_H) / 2),
        w: REVIEW_W,
        h: REVIEW_H,
        collapsed: false,
        z: Z_BASE,
      },
      vp,
    );
  const w =
    id === "mouth"
      ? MOUTH_W
      : id === "view"
        ? VIEW_W
        : (FIXED_W[id] ??
          Math.round(vp.width * WIDTH[id as "terminal" | "preview"]));
  return clampToViewport(
    {
      x:
        id === "preview"
          ? // ratio on a wide window, rail clearance on a narrow one
            Math.max(RAIL_CLEAR, Math.round(vp.width * 0.053))
          : vp.width - BEZEL_INSET - w,
      y: TOP_INSET,
      w,
      h: vp.height - TOP_INSET - BEZEL_INSET,
      // the terminal opens folded in both layouts: the graph (or the command
      // center's cards) is what you came for, and the fold leaves the strip
      collapsed: id === "terminal",
      z: Z_BASE,
    },
    vp,
  );
}

/**
 * The to-do composer opens flush right of the list, top-aligned and as tall
 * as it, or flush left when the right has no room for it.
 */
export function besideTodos(todos: PanelState, vp: Viewport): PanelState {
  const right = todos.x + todos.w + BESIDE_GAP;
  const fits = right + COMPOSE_W <= vp.width - BEZEL_INSET;
  return clampToViewport(
    {
      x: fits ? right : todos.x - BESIDE_GAP - COMPOSE_W,
      y: todos.y,
      w: COMPOSE_W,
      h: Math.max(todos.h, COMPOSE_MIN_H),
      collapsed: false,
      z: todos.z,
    },
    vp,
  );
}

/**
 * The task view opens in the middle of the window, as wide as asked and as
 * tall as its content plus the title bar; clampToViewport holds it between the
 * top line and the bezel.
 */
export function fittedView(
  width: number,
  contentHeight: number,
  vp: Viewport,
  z: number,
): PanelState {
  const w = Math.min(width, vp.width - BEZEL_INSET * 2);
  const h = Math.max(MIN_H, contentHeight + TITLE_BAR_H);
  return clampToViewport(
    {
      x: Math.round((vp.width - w) / 2),
      y: Math.round((vp.height - h) / 2),
      w,
      h,
      collapsed: false,
      z,
    },
    vp,
  );
}

/**
 * A panel as tall as its content plus the title bar, left where it is.
 * clampToViewport holds it between the top line and the bezel.
 */
export function fitHeight(
  p: PanelState,
  contentHeight: number,
  vp: Viewport,
): PanelState {
  const h = Math.max(MIN_H, contentHeight + TITLE_BAR_H);
  return clampToViewport(p.h === h ? p : { ...p, h }, vp);
}

/** vertical movement under this counts as drag jitter, not a height choice */
export const DRAG_DEADZONE_PX = 8;

/**
 * Update a height limit from a resize drag: small wobble leaves it alone,
 * shrinking sets the limit to the new height, and growing raises an existing
 * limit without imposing one on an unconstrained box.
 */
export function nextLimit(
  limit: number | undefined,
  shown: number,
  wanted: number,
): number | undefined {
  if (Math.abs(wanted - shown) < DRAG_DEADZONE_PX) return limit;
  if (wanted < shown) return wanted;
  return limit === undefined ? undefined : Math.max(limit, wanted);
}

/**
 * Fit a panel to its content height up to `maxH` (defaulting to its current
 * height on the first fit) while keeping it inside the viewport.
 */
export function fitWithin(
  p: PanelState,
  contentHeight: number,
  vp: Viewport,
): PanelState {
  const maxH = Math.max(MIN_H, p.maxH ?? p.h);
  const h = Math.min(maxH, Math.max(MIN_H, contentHeight + TITLE_BAR_H));
  const clamped = clampToViewport({ ...p, h, maxH }, vp);
  return clamped.x === p.x &&
    clamped.y === p.y &&
    clamped.w === p.w &&
    clamped.h === p.h &&
    clamped.maxH === p.maxH
    ? p
    : clamped;
}

/**
 * Keep a panel wholly inside the bezel. Runs on settings load and on every
 * window resize: a panel saved on a 4K monitor is otherwise off-screen and
 * unreachable on a laptop.
 */
export function clampToViewport(p: PanelState, vp: Viewport): PanelState {
  const w = Math.max(MIN_W, Math.min(p.w, vp.width - BEZEL_INSET * 2));
  const h = Math.max(MIN_H, Math.min(p.h, vp.height - TOP_INSET - BEZEL_INSET));
  // hi can fall below lo on a viewport smaller than the minimums; clamp()
  // resolves that to lo, which parks the panel at the top-left inset
  const x = clamp(p.x, BEZEL_INSET, vp.width - BEZEL_INSET - w);
  const y = clamp(p.y, TOP_INSET, vp.height - BEZEL_INSET - h);
  return p.x === x && p.y === y && p.w === w && p.h === h
    ? p
    : { ...p, x, y, w, h };
}

/**
 * The box a panel actually occupies on screen. Only a collapsed panel differs
 * from its stored `w`/`h` — it is folded to its title bar, or shrink-wrapped
 * to a compact width — and both the drag clamp and the edge snap must use the
 * visible box, or a folded panel stops short of the bottom and right edges as
 * if the whole expanded panel were still there.
 */
export type Box = { w: number; h: number };

/** magnet to the bezel edges — a tidy layout stays available by choice */
export function snapToEdges(
  p: PanelState,
  vp: Viewport,
  box?: Box,
): PanelState {
  const { w, h } = box ?? p;
  let { x, y } = p;
  if (Math.abs(x - BEZEL_INSET) <= SNAP_PX) x = BEZEL_INSET;
  const right = vp.width - BEZEL_INSET - w;
  if (Math.abs(x - right) <= SNAP_PX) x = right;
  if (Math.abs(y - TOP_INSET) <= SNAP_PX) y = TOP_INSET;
  const bottom = vp.height - BEZEL_INSET - h;
  if (Math.abs(y - bottom) <= SNAP_PX) y = bottom;
  return x === p.x && y === p.y ? p : { ...p, x, y };
}

export function movePanel(
  p: PanelState,
  dx: number,
  dy: number,
  vp: Viewport,
  box?: Box,
): PanelState {
  if (!box) return clampToViewport({ ...p, x: p.x + dx, y: p.y + dy }, vp);
  // a move never resizes, so the stored w/h pass through untouched — running
  // them through clampToViewport would bump the folded box up to the minimums
  const x = clamp(p.x + dx, BEZEL_INSET, vp.width - BEZEL_INSET - box.w);
  const y = clamp(p.y + dy, TOP_INSET, vp.height - BEZEL_INSET - box.h);
  return { ...p, x, y };
}

/** which sides a resize drag moves — the eight compass handles on the border */
export type ResizeEdge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

/**
 * Drag one edge or corner. The opposite side stays put, which for the north and
 * west handles means moving the origin as the size shrinks — so the delta is
 * clamped here rather than left to clampToViewport, which would pin x or y and
 * let the far edge crawl.
 */
export function resizePanel(
  p: PanelState,
  dx: number,
  dy: number,
  vp: Viewport,
  edge: ResizeEdge = "se",
): PanelState {
  const next = { ...p };
  if (edge.includes("e")) next.w = p.w + dx;
  if (edge.includes("s")) {
    // A content-fitted panel snaps back to its shorter height after the drag,
    // so letting clampToViewport slide y up would strand the panel higher.
    const d =
      p.maxH !== undefined
        ? Math.min(dy, vp.height - BEZEL_INSET - p.y - p.h)
        : dy;
    next.h = p.h + d;
  }
  if (edge.includes("w")) {
    const d = clamp(dx, BEZEL_INSET - p.x, p.w - MIN_W);
    next.x = p.x + d;
    next.w = p.w - d;
  }
  if (edge.includes("n")) {
    const d = clamp(dy, TOP_INSET - p.y, p.h - MIN_H);
    next.y = p.y + d;
    next.h = p.h - d;
  }
  const clamped = clampToViewport(next, vp);
  if (p.maxH === undefined) return clamped;
  return { ...clamped, maxH: nextLimit(p.maxH, p.h, clamped.h) };
}

export function raise(panels: PanelMap, id: PanelId): PanelMap {
  const target = panels[id];
  if (!target) return panels;
  const top = Math.max(...Object.values(panels).map((p) => p.z));
  const normalised = top === Z_BASE + Object.keys(panels).length - 1;
  if (target.z === top && normalised) return panels;
  // Renormalise rather than `top + 1`: three panels never need more than
  // three z values, and this keeps the whole stack below SETTINGS_Z forever
  // instead of climbing through the tool panels on every focus change.
  const rest = (Object.keys(panels) as PanelId[])
    .filter((pid) => pid !== id)
    .sort((a, b) => panels[a]!.z - panels[b]!.z);
  const next: PanelMap = {};
  rest.forEach((pid, i) => {
    next[pid] = { ...panels[pid]!, z: Z_BASE + i };
  });
  next[id] = { ...target, z: Z_BASE + rest.length };
  return { ...panels, ...next };
}

/** topmost-first, so an overlap resolves to what the user can actually see */
function ordered(panels: PanelMap): Array<[PanelId, PanelState]> {
  return (Object.entries(panels) as Array<[PanelId, PanelState]>).sort(
    (a, b) => b[1].z - a[1].z,
  );
}

export function titleBarAt(
  panels: PanelMap,
  x: number,
  y: number,
): PanelId | null {
  for (const [id, p] of ordered(panels))
    if (x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + TITLE_BAR_H)
      return id;
  return null;
}

export function panelAt(
  panels: PanelMap,
  x: number,
  y: number,
): PanelId | null {
  for (const [id, p] of ordered(panels)) {
    const h = p.collapsed ? TITLE_BAR_H : p.h;
    if (x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + h) return id;
  }
  return null;
}

export function clampAll(panels: PanelMap, vp: Viewport): PanelMap {
  const next: PanelMap = {};
  for (const [id, p] of Object.entries(panels) as Array<[PanelId, PanelState]>)
    next[id] = clampToViewport(p, vp);
  return next;
}

/**
 * Panels hold their place *and their proportions* in the window, not on the
 * screen. Maximizing scales every panel by the viewport ratio, so a
 * right-docked terminal stays docked right at the same fraction of the window
 * instead of keeping a laptop's size on a 4K monitor — clamping alone only
 * pulls panels in, and a window that grew needs nothing pulled in.
 *
 * The ratio is taken over the *content box* — the span between the insets, not
 * the raw window — so a panel flush against an edge is still flush afterwards.
 * Scaling the raw coordinate would drift every dock by the inset's own growth.
 *
 * `listBox` is the to-do box in use, the one the composer sits beside.
 */
export function rescaleAll(
  panels: PanelMap,
  from: Viewport,
  to: Viewport,
  listBox: "todos" | "todo-chart" = "todos",
): PanelMap {
  if (from.width === to.width && from.height === to.height)
    return clampAll(panels, to);
  // the content box: what is left of an axis once both insets are taken out
  const span = (v: number, lead: number) => Math.max(1, v - lead - BEZEL_INSET);
  const fx = span(to.width, BEZEL_INSET) / span(from.width, BEZEL_INSET);
  const fy = span(to.height, TOP_INSET) / span(from.height, TOP_INSET);
  const next: PanelMap = {};
  for (const [id, p] of Object.entries(panels) as Array<
    [PanelId, PanelState]
  >) {
    // A fixed-width panel keeps its width, so scaling both its edges apart
    // would leave it floating between them. It holds its offset from whichever
    // anchor it already sits nearest — left edge, window centre or right edge
    // — which keeps a docked column docked and a centred box centred.
    const fixed = FIXED_W[id] !== undefined;
    const leftGap = p.x - BEZEL_INSET;
    const rightGap = from.width - BEZEL_INSET - (p.x + p.w);
    const centreOff = p.x + p.w / 2 - from.width / 2;
    const anchor =
      Math.abs(centreOff) < Math.min(leftGap, rightGap)
        ? Math.round(to.width / 2 + centreOff - p.w / 2)
        : leftGap <= rightGap
          ? p.x
          : to.width - BEZEL_INSET - rightGap - p.w;
    const scaled: PanelState = {
      ...p,
      x: fixed ? anchor : Math.round(BEZEL_INSET + leftGap * fx),
      y: Math.round(TOP_INSET + (p.y - TOP_INSET) * fy),
      w: fixed ? p.w : Math.round(p.w * fx),
      h: Math.round(p.h * fy),
    };
    if (p.maxH !== undefined) {
      scaled.maxH = Math.max(MIN_H, Math.round(p.maxH * fy));
    }
    next[id] = clampToViewport(scaled, to);
  }
  // the composer belongs to the list: it keeps its offset from the list
  // rather than anchoring on its own and drifting apart from it
  const list = panels[listBox];
  const nextList = next[listBox];
  const { compose } = panels;
  if (list && compose && nextList && next.compose)
    next.compose = clampToViewport(
      { ...next.compose, x: nextList.x + compose.x - list.x },
      to,
    );
  return next;
}

/**
 * What a pinch has hold of. `held` is the decision already made on the frame
 * the pinch closed: once latched it survives the hand wandering off the title
 * bar, so a fast drag cannot drop the panel mid-flight. The `snap` that ends
 * every pinch clears it, and the next pinch decides again.
 */
export function grabTarget(
  panels: PanelMap,
  cursor: { x: number; y: number } | null,
  held: PanelId | null | undefined,
): PanelId | null {
  // `undefined` = not decided yet this gesture; `null` = decided, nothing
  // grabbed. Both are sticky: a drag that began over bare ground must keep
  // panning even if it later sweeps across a title bar, or a graph pan would
  // yank whatever panel it passed over.
  if (held !== undefined) return held;
  return cursor ? titleBarAt(panels, cursor.x, cursor.y) : null;
}
