import type { PanelState } from "../../shared/types";
import { fittedView, type Viewport } from "../ui/panel-layout";

/**
 * What the task view becomes after the user changes it. The view never keeps
 * a raw box: every change refits it centred and as tall as its text. Only a
 * width that differs from the stored one is worth remembering.
 */
export function nextViewState(
  next: PanelState,
  storedWidth: number,
  contentHeight: number,
  vp: Viewport,
): { state: PanelState; viewWidth?: number } {
  const state = {
    ...fittedView(next.w, contentHeight, vp, next.z),
    collapsed: next.collapsed,
  };
  return next.w === storedWidth ? { state } : { state, viewWidth: next.w };
}
