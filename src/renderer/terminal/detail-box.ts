import { BOX_KEY_STEP_PX } from "../session-screen/composer-logic";
import type { MessageBoxSize } from "../../shared/types";

export type DetailSide = "left" | "right";

export const DETAIL_W = 340;
export const DETAIL_MIN_W = 280;
export const DETAIL_MIN_H = 200;
export const DRAG_DEADZONE_PX = 8;

const GAP = 20;
const MIN_ROOM_H = 340;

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
} {
  const roomLeft = panel.left - GAP * 2;
  const roomRight = viewport.width - panel.right - GAP * 2;
  const side: DetailSide =
    lockedSide ??
    (roomLeft >= size.width
      ? "left"
      : roomRight > roomLeft
        ? "right"
        : "left");
  const room = side === "left" ? roomLeft : roomRight;
  const width = Math.min(
    Math.max(size.width, DETAIL_MIN_W),
    Math.max(0, room),
  );
  const rawLeft =
    side === "left" ? panel.left - width - GAP : panel.right + GAP;
  const left = Math.min(
    Math.max(0, viewport.width - width),
    Math.max(0, rawLeft),
  );
  const top = Math.max(GAP, Math.min(panel.top, viewport.height - MIN_ROOM_H));
  const maxHeight = Math.max(0, viewport.height - top - GAP);

  const box: {
    side: DetailSide;
    left: number;
    top: number;
    width: number;
    height?: number;
    maxHeight: number;
  } = { side, left, top, width, maxHeight };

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
    return size.height !== undefined
      ? { width, height: size.height }
      : { width };
  }
  const dh = key === "ArrowDown" ? BOX_KEY_STEP_PX : -BOX_KEY_STEP_PX;
  return {
    width: Math.max(DETAIL_MIN_W, size.width),
    height: Math.max(DETAIL_MIN_H, (size.height ?? renderedHeight) + dh),
  };
}

/** Applies a pointer drag delta from the starting box size, widening outward and keeping auto height inside the vertical deadzone. */
export function dragSize(
  start: MessageBoxSize & { renderedHeight: number },
  dx: number,
  dy: number,
  side: DetailSide,
): MessageBoxSize {
  const dw = side === "left" ? -dx : dx;
  const width = Math.max(DETAIL_MIN_W, start.width + dw);
  if (start.height === undefined && Math.abs(dy) < DRAG_DEADZONE_PX) {
    return { width };
  }
  const height = Math.max(
    DETAIL_MIN_H,
    (start.height ?? start.renderedHeight) + dy,
  );
  return { width, height };
}
