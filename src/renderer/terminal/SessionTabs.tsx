import React, { useMemo, useRef } from "react";
import Segmented from "../ui/Segmented";
import { AGENT_MARK, LBL_DIM } from "../ui/hud";
import { AGENT_LABELS } from "../../shared/agent-labels";
import { PILL } from "./status-colours";
import type { AgentId, StatusKind } from "../../shared/types";

// tab count from which the strip is too narrow for hint text
const HINT_TAB_LIMIT = 4;

const BACK_HINT = "Double-click: back to this tab's session";

const Dot = ({ kind }: { kind: StatusKind }) => (
  <span
    data-testid="session-dot"
    title={kind}
    className={`inline-block h-2 w-2 flex-none rounded-full border ${PILL[kind]}`}
  />
);

type Tab = {
  key: string;
  label: string;
  kind: StatusKind;
  main?: boolean;
  hint?: string;
  agent?: AgentId;
  parent?: string;
  done?: true;
};

// One tab per session, except a peer: it shows as a dot on the tab that
// opened it, and the strip selects that parent while the peer is shown.
// Tabs are drawn by the app's one segmented control stretched across the
// title bar. A lone session shows only its status dot beside the title: there
// is nothing to switch to. The title bar starts a drag on
// pointerdown, so presses here stop before they reach it.
export default function SessionTabs({
  tabs,
  value,
  onSelect,
  onNew,
  onClose,
  fit,
}: {
  tabs: Tab[];
  value: string;
  onSelect(key: string): void;
  onNew?(): void;
  onClose?(key: string): void;
  // size each tab to its label, for a minimized panel with no width to fill
  fit?: boolean;
}) {
  // A key that joins the tabs already selected was opened from `+`; it reads
  // "new" until the user selects another tab. Refs, not state: this is derived
  // from the props of consecutive renders.
  const known = useRef<Set<string> | null>(null);
  const fresh = useRef<string | null>(null);
  if (known.current)
    for (const t of tabs) if (!known.current.has(t.key)) fresh.current = t.key;
  known.current = new Set(tabs.map((t) => t.key));
  if (fresh.current !== value) fresh.current = null;
  const freshKey = fresh.current;

  // Segmented re-measures its fill whenever `options` changes identity, and
  // the owner re-renders on every hook event. The options are rebuilt only when
  // what they show changes: `shape` is every field they read, and the tabs and
  // close handler come through refs, so the deps below are complete.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;
  const canClose = onClose !== undefined;
  // words give way to width: the state is spelled out with two tabs, hints
  // last until HINT_TAB_LIMIT tabs, and the dot always stays
  const top = tabs.filter((t) => !t.parent);
  const spellKind = top.length === 2;
  const showHints = top.length < HINT_TAB_LIMIT;
  const shape = tabs
    .map((t) =>
      [t.key, t.label, t.kind, t.main, t.hint, t.agent, t.parent, t.done].join(
        "\u0000",
      ),
    )
    .join("\u0001");
  const stripValue = tabs.find((t) => t.key === value)?.parent ?? value;
  // a peer is shown and the strip stands on its parent: a double click there
  // returns to the parent's own session
  const back = stripValue !== value && !fit;
  const options = useMemo(
    () =>
      tabsRef.current
        .filter((t) => !t.parent)
        .map((t) => {
          const peers = tabsRef.current.filter((p) => p.parent === t.key);
          // a hidden session that wants you shows it in its label, not only
          // in its dot; so does one whose peer wants you
          const calling =
            t.key !== stripValue &&
            [t, ...peers].some(
              (x) => x.kind === "asking" || x.kind === "blocked",
            );
          return {
            value: t.key,
            label: (
              <span
                data-tab={t.key}
                data-label={t.label}
                title={back && t.key === stripValue ? BACK_HINT : undefined}
                onDoubleClick={
                  back && t.key === stripValue
                    ? () => selectRef.current(t.key)
                    : undefined
                }
                className={
                  "flex w-full min-w-0 items-center gap-1.5" +
                  (calling ? " text-warm" : "")
                }
              >
                <Dot kind={t.kind} />
                <span className="truncate">{t.label}</span>
                {peers.map((p) => (
                  <span
                    key={p.key}
                    data-testid="peer-dot"
                    title={`${p.label} · ${p.kind}`}
                    className={
                      "inline-block h-[5px] w-[5px] flex-none rounded-full border " +
                      PILL[p.kind]
                    }
                  />
                ))}
                {t.agent && t.agent !== "claude" && (
                  <span data-testid="codex-mark" className={AGENT_MARK}>
                    {AGENT_LABELS[t.agent]}
                  </span>
                )}
                {showHints && t.hint && (
                  <span className="truncate text-ink-dim">· {t.hint}</span>
                )}
                {spellKind && t.kind !== "none" && (
                  <span className="text-ink-dim">· {t.kind}</span>
                )}
                {t.key === freshKey && (
                  <span className="text-ink-dim">· new</span>
                )}
                {canClose && !t.main && (
                  // a span, not a button: the whole tab is already a button
                  <span
                    role="button"
                    data-close={t.key}
                    title="Close session"
                    className="ml-auto flex-none pl-1 text-ink-dim hover:text-accent"
                    onClick={(e) => {
                      e.stopPropagation();
                      closeRef.current?.(t.key);
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                  >
                    ✕
                  </span>
                )}
              </span>
            ),
          };
        }),
    [shape, canClose, spellKind, showHints, freshKey, stripValue, back],
  );

  return (
    <div
      // -my-1 cancels the title bar's padding, so the tabs run its full height
      className="-my-1 flex min-w-0 flex-1 items-stretch self-stretch"
      onPointerDown={(e) => e.stopPropagation()}
    >
      {top.length === 1 ? (
        <span
          data-testid="session-back"
          title={back ? BACK_HINT : undefined}
          onDoubleClick={back ? () => onSelect(stripValue) : undefined}
          className="flex flex-1 items-center"
        >
          <Dot kind={top[0].kind} />
        </span>
      ) : (
        <Segmented
          options={options}
          value={stripValue}
          onChange={onSelect}
          strip={fit ? "fit" : "fill"}
        />
      )}
      {onNew && (
        <button
          data-testid="session-new"
          title="New session"
          className={
            LBL_DIM +
            " flex-none cursor-pointer border-l border-accent/20 px-2.5 hover:text-accent"
          }
          onClick={onNew}
        >
          +
        </button>
      )}
    </div>
  );
}
