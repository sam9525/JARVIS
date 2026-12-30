import React, { useMemo, useRef } from "react";
import Segmented from "../ui/Segmented";
import { AGENT_MARK } from "../ui/hud";
import { AGENT_LABELS } from "../../shared/agent-labels";
import { errorLabel } from "../../shared/turn-end";
import { isUsageLimit } from "../../shared/usage-limit";
import { PILL } from "./status-colours";
import type { SessionTab } from "./session-tabs";

const stateWord = (t: SessionTab): string =>
  t.kind === "working"
    ? "working"
    : t.kind === "asking" || t.kind === "blocked"
      ? "asking"
      : t.done
        ? "done"
        : t.kind === "crashed"
          ? isUsageLimit(t.error)
            ? "usage limit"
            : "failed"
          : "idle";

// The peers of the shown tab, as a row of sub-tabs under the strip. While the
// parent itself is shown, the value matches no peer and no sub-tab fills.
export default function PeerSubTabs({
  peers,
  value,
  onSelect,
  onClose,
}: {
  peers: SessionTab[];
  value: string;
  onSelect(key: string): void;
  onClose?(key: string): void;
}) {
  // Segmented re-measures whenever `options` changes identity and the owner
  // re-renders on every hook event, so the options are rebuilt only when
  // `shape`, every field they read, changes.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const peersRef = useRef(peers);
  peersRef.current = peers;
  const canClose = onClose !== undefined;
  const shape = peers
    .map((p) =>
      [p.key, p.label, p.kind, p.agent, p.done, p.error].join("\u0000"),
    )
    .join("\u0001");
  const options = useMemo(
    () =>
      peersRef.current.map((p) => {
        const state = stateWord(p);
        const calling = p.key !== value && state === "asking";
        return {
          value: p.key,
          label: (
            <span
              data-sub={p.key}
              className={
                "flex w-full min-w-0 items-center gap-1.5" +
                (calling ? " text-warm" : "")
              }
            >
              <span
                title={state === "usage limit" ? errorLabel(p.error) : state}
                className={`inline-block h-2 w-2 flex-none rounded-full border ${PILL[p.kind]}`}
              />
              <span className="truncate">{p.label}</span>
              {p.agent && p.agent !== "claude" && (
                <span data-testid="codex-mark" className={AGENT_MARK}>
                  {AGENT_LABELS[p.agent]}
                </span>
              )}
              <span className="flex-none text-ink-dim">· {state}</span>
              {canClose && (
                // a span, not a button: the whole sub-tab is already a button
                <span
                  role="button"
                  data-close={p.key}
                  title="Close session"
                  className="ml-auto flex-none pl-1 text-ink-dim hover:text-accent"
                  onClick={(e) => {
                    e.stopPropagation();
                    closeRef.current?.(p.key);
                  }}
                >
                  ✕
                </span>
              )}
            </span>
          ),
        };
      }),
    [shape, canClose, value],
  );

  if (peers.length === 0) return null;
  return (
    <div className="flex flex-none items-stretch border-b border-accent/20 bg-accent/[0.025]">
      <span
        aria-hidden
        className="flex w-[22px] flex-none items-center justify-center text-edge"
      >
        └
      </span>
      <Segmented
        strip="fill"
        options={options}
        value={value}
        onChange={onSelect}
      />
    </div>
  );
}
