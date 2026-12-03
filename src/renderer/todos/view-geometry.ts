import type { PanelState } from "../../shared/types";
import { BEZEL_INSET, fitHeight, type Viewport } from "../ui/panel-layout";

/**
 * What the task view becomes after the user changes it. The view keeps where
 * it is dropped and is always as tall as its text. Only a width that differs
 * from the stored one is worth remembering.
 */
export function nextViewState(
  next: PanelState,
  storedWidth: number,
  contentHeight: number,
  vp: Viewport,
): { state: PanelState; viewWidth?: number } {
  const w = Math.min(next.w, vp.width - BEZEL_INSET * 2);
  const state = fitHeight({ ...next, w }, contentHeight, vp);
  return next.w === storedWidth ? { state } : { state, viewWidth: next.w };
}
