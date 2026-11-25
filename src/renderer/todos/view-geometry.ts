import type { PanelState } from "../../shared/types";
import { fittedView, type Viewport } from "../ui/panel-layout";

/**
 * What the task view becomes after the user changes it. A new width is the one
 * thing worth remembering, and it refits the view (centred, content tall);
 * a drag or height-only resize is kept as given for this opening only.
 */
export function nextViewState(
  prev: PanelState,
  next: PanelState,
  contentHeight: number,
  vp: Viewport,
): { state: PanelState; viewWidth?: number } {
  if (next.w === prev.w) return { state: next };
  return {
    state: fittedView(next.w, contentHeight, vp, next.z),
    viewWidth: next.w,
  };
}
