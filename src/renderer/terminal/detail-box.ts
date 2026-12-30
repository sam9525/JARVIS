import { BOX_KEY_STEP_PX } from "../session-screen/composer-logic";
import { nextLimit, type ResizeEdge } from "../ui/panel-layout";
import type { MessageBoxSize } from "../../shared/types";

export type DetailSide = "left" | "right";
export type DragStart = MessageBoxSize & { renderedHeight: number };
export type DragLimits = { room: number; topRoom: number };

export const DETAIL_W = 340;
export const DETAIL_MIN_W = 280;
export const DETAIL_MIN_H = 200;

export const GAP = 20;
const MIN_ROOM_H = 340;

const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(v, hi));

function packSize(
  width: number,
  height: number | undefined,
  offsetX: number | undefined,
  offsetY: number | undefined,
): MessageBoxSize {
  const out: MessageBoxSize = { width };
  if (height !== undefined) out.height = height;
  if (offsetX) out.offsetX = offsetX;
  if (offsetY) out.offsetY = offsetY;
  return out;
}

/** Places and clamps the inbox detail box beside the terminal panel within the viewport. */
export function detailBox(
  panel: { left: number; right: number; top: number },
  size: MessageBoxSize,
  viewport: { width: number; height: number },
  lockedSide?: DetailSide,
): {
  side: DetailSide;
  left: number;
  top: number;
  width: number;
  height?: number;
  maxHeight: number;
  offsetX: number;
  offsetY: number;
  room: number;
} {
  const wantedOffsetX = Math.max(0, size.offsetX ?? 0);
  const roomLeft = panel.left - GAP * 2;
  const roomRight = viewport.width - panel.right - GAP * 2;
  const side: DetailSide =
    lockedSide ??
    (roomLeft >= size.width + wantedOffsetX
      ? "left"
      : roomRight > roomLeft
        ? "right"
        : "left");
  const room = Math.max(0, side === "left" ? roomLeft : roomRight);
  const offsetX =
    clamp(wantedOffsetX, 0, Math.max(0, room - DETAIL_MIN_W)) || 0;
  const width = Math.min(
    Math.max(size.width, DETAIL_MIN_W),
    Math.max(0, room - offsetX),
  );
  const rawLeft =
    side === "left"
      ? panel.left - width - GAP - offsetX
      : panel.right + GAP + offsetX;
  const left = Math.min(
    Math.max(0, viewport.width - width),
    Math.max(0, rawLeft),
  );
  const rawTop = panel.top + (size.offsetY ?? 0);
  const cap =
    size.height === undefined
      ? viewport.height - MIN_ROOM_H
      : viewport.height - GAP - Math.max(DETAIL_MIN_H, size.height);
  const top = Math.max(GAP, Math.min(rawTop, cap));
  const offsetY = top - panel.top || 0;
  const maxHeight = Math.max(0, viewport.height - top - GAP);

  const box: {
    side: DetailSide;
    left: number;
    top: number;
    width: number;
    height?: number;
    maxHeight: number;
    offsetX: number;
    offsetY: number;
    room: number;
  } = { side, left, top, width, maxHeight, offsetX, offsetY, room };

  if (size.height !== undefined) {
    const minH = Math.min(DETAIL_MIN_H, maxHeight);
    box.height = Math.min(maxHeight, Math.max(minH, size.height));
  }

  return box;
}

/** Steps the box width or height by one keyboard increment along the outer edge. */
export function stepSize(
  size: MessageBoxSize,
  key: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown",
  side: DetailSide,
  renderedHeight: number,
): MessageBoxSize {
  if (key === "ArrowLeft" || key === "ArrowRight") {
    const widen =
      (side === "left" && key === "ArrowLeft") ||
      (side === "right" && key === "ArrowRight");
    const width = Math.max(
      DETAIL_MIN_W,
      size.width + (widen ? BOX_KEY_STEP_PX : -BOX_KEY_STEP_PX),
    );
    return packSize(width, size.height, size.offsetX, size.offsetY);
  }
  const dh = key === "ArrowDown" ? BOX_KEY_STEP_PX : -BOX_KEY_STEP_PX;
  const wanted = Math.max(DETAIL_MIN_H, renderedHeight + dh);
  return packSize(
    Math.max(DETAIL_MIN_W, size.width),
    nextLimit(size.height, renderedHeight, wanted),
    size.offsetX,
    size.offsetY,
  );
}

/** Applies a pointer drag delta from the starting box size along any edge, keeping the opposite edge pinned at the limits. */
export function dragSize(
  start: DragStart,
  dx: number,
  dy: number,
  side: DetailSide,
  edge: ResizeEdge,
  limits: DragLimits,
): MessageBoxSize {
  const outer = side === "left" ? "w" : "e";
  const inner = side === "left" ? "e" : "w";

  let width = start.width;
  let offsetX = start.offsetX ?? 0;
  if (edge.includes(outer)) {
    const dw = side === "left" ? -dx : dx;
    width = clamp(start.width + dw, DETAIL_MIN_W, limits.room - offsetX);
  } else if (edge.includes(inner)) {
    const shift = side === "left" ? -dx : dx;
    const d = clamp(shift, -offsetX, start.width - DETAIL_MIN_W);
    offsetX += d;
    width -= d;
  }

  let height = start.height;
  let offsetY = start.offsetY ?? 0;
  if (edge.includes("n")) {
    const d = clamp(
      dy,
      -limits.topRoom,
      Math.max(0, start.renderedHeight - DETAIL_MIN_H),
    );
    offsetY += d;
    height = nextLimit(
      start.height,
      start.renderedHeight,
      start.renderedHeight - d,
    );
  } else if (edge.includes("s")) {
    const wanted = Math.max(DETAIL_MIN_H, start.renderedHeight + dy);
    height = nextLimit(start.height, start.renderedHeight, wanted);
  }

  return packSize(width, height, offsetX, offsetY);
}
