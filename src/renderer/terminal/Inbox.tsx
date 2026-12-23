import React from "react";
import type {
  StatusKind,
  Workspace,
  WorkspaceStatus,
} from "../../shared/types";
import { displayKind } from "../../shared/turn-end";

const DOT: Record<StatusKind, string> = {
  working: "bg-accent",
  asking: "bg-warm hud-glow-warm",
  blocked: "bg-warm",
  idle: "bg-ink-dim",
  crashed: "bg-alarm",
  none: "bg-ink-dim",
};

// idle shows the last message; waiting/running show the call line, and the
// message when there is no call to show
function preview(s: WorkspaceStatus): string {
  return s.kind === "idle" ? (s.message ?? "") : s.call || (s.message ?? "");
}

export default function Inbox({
  workspaces,
  statuses,
  activeId,
  onSelect,
  onDismiss,
}: {
  workspaces: Workspace[];
  statuses: WorkspaceStatus[];
  activeId: string | null;
  onSelect: (ws: Workspace) => void;
  onDismiss: (ws: Workspace) => void;
}) {
  const byId = new Map(statuses.map((s) => [s.workspaceId, s]));
  const live = workspaces.filter((w) => {
    const s = byId.get(w.id);
    return !w.isSelf && s && s.kind !== "none" && !s.dismissed;
  });
  return (
    <div className="flex min-h-0 flex-col overflow-y-auto" data-testid="inbox">
      {live.map((w) => {
        const s = byId.get(w.id)!;
        // a row that asks the user something cannot be closed
        const closable = ["idle", "crashed"].includes(displayKind(s));
        return (
          <div
            key={w.id}
            className={`flex border-b border-edge ${
              w.id === activeId ? "bg-warm/10" : "hover:bg-accent/5"
            }`}
          >
            <button
              data-testid={`inbox-row-${w.id}`}
              onClick={() => onSelect(w)}
              className="flex min-w-0 flex-1 items-start gap-2 px-3 py-2 text-left"
            >
              <span
                className={`mt-1.5 h-2 w-2 flex-none rounded-full ${DOT[displayKind(s)]}`}
              />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                  <span className="truncate text-[13px] font-semibold text-ink">
                    {w.name}
                  </span>
                  <span className="text-[11px] uppercase tracking-wide text-ink-dim">
                    {displayKind(s)}
                  </span>
                  {s.delegatedBy && (
                    <span
                      data-testid={`inbox-delegated-${w.id}`}
                      className="truncate text-[11px] text-warm"
                    >
                      ↳ delegated by {s.delegatedBy}
                    </span>
                  )}
                </span>
                <span
                  className="block truncate text-[12px] text-ink-dim"
                  data-testid={`inbox-preview-${w.id}`}
                >
                  {preview(s)}
                </span>
              </span>
            </button>
            {closable && (
              <button
                data-testid={`inbox-close-${w.id}`}
                aria-label={`Close ${w.name} row`}
                title="Close row"
                onClick={() => onDismiss(w)}
                className="w-9 flex-none text-ink-dim hover:text-accent focus-visible:outline-1 focus-visible:-outline-offset-2 focus-visible:outline-accent"
              >
                ✕
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
