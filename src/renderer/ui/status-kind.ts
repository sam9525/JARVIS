import type { StatusKind } from "../../shared/types";

export const STATUS_LABEL: Record<StatusKind, string> = {
  working: "working",
  asking: "asking you",
  blocked: "needs approval",
  idle: "idle",
  crashed: "crashed",
  none: "no session",
};

export const STATUS_TEXT: Record<StatusKind, string> = {
  working: "text-accent",
  asking: "text-warm",
  blocked: "text-warm",
  idle: "text-ink-dim",
  crashed: "text-alarm",
  none: "text-ink-dim",
};
