import type { PanelState } from "../../shared/types";
import { fitHeight, type Viewport } from "./panel-layout";

/**
 * What the question panel becomes after the user changes it. Text rewraps at a
 * new width, so a width change fits the height to the content again.
 */
export function nextAskState(
  next: PanelState,
  current: PanelState,
  contentHeight: number,
  vp: Viewport,
): PanelState {
  if (next.w === current.w || contentHeight <= 0) return next;
  return fitHeight(next, contentHeight, vp);
}
