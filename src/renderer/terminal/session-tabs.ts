import { MAIN_LABEL, sessionKey, shownName } from "../../shared/session-key";
import type {
  AgentId,
  SessionStatus,
  StatusKind,
  Workspace,
  WorkspaceStatus,
} from "../../shared/types";
import { displayKind } from "../../shared/turn-end";

export type SessionTab = {
  key: string;
  label: string;
  kind: StatusKind;
  workspaceId: string;
  // the panel owner's main-folder session: always a tab, never closable
  main?: boolean;
  hint?: string;
  // the key of the tab that opened this peer; absent on every other tab
  parent?: string;
  // a peer that finished its turn
  done?: true;
  // why a peer's turn failed
  error?: string;
  // absent means Claude
  agent?: AgentId;
};

function sessionsOf(
  workspaceId: string,
  statuses: WorkspaceStatus[],
): SessionStatus[] {
  return statuses.find((s) => s.workspaceId === workspaceId)?.sessions ?? [];
}

const agentOf = (s: SessionStatus | undefined) =>
  s?.agent ? { agent: s.agent } : {};

// a crashed session keeps its tab, so its output can still be read
const hasTab = (s: SessionStatus): boolean => s.live || s.kind === "crashed";

function mainTab(
  ws: Workspace,
  label: string,
  statuses: WorkspaceStatus[],
): SessionTab {
  const key = sessionKey(ws.id, MAIN_LABEL);
  const row = sessionsOf(ws.id, statuses).find((s) => s.key === key);
  return {
    key,
    label,
    kind: displayKind(row ?? { kind: "none" }),
    workspaceId: ws.id,
    main: true,
    ...agentOf(row),
  };
}

/** Home: the main agent, then Scratch's live sessions numbered by position. */
export function homeTabs(
  orchestrator: Workspace,
  scratch: Workspace | undefined,
  statuses: WorkspaceStatus[],
): SessionTab[] {
  const tabs = [mainTab(orchestrator, "MAIN", statuses)];
  if (!scratch) return tabs;
  const live = sessionsOf(scratch.id, statuses).filter(hasTab);
  return [
    ...tabs,
    ...live.map((s, i) => ({
      key: s.key,
      label: live.length === 1 ? "SCRATCH" : `SCRATCH ${i + 1}`,
      kind: displayKind(s),
      workspaceId: scratch.id,
      ...agentOf(s),
    })),
  ];
}

/**
 * A peer's label without the opener's label that leads it. The opener's label
 * may have been cut to fit, so any leading part of it counts, longest first.
 */
export function peerName(label: string, parentLabel: string): string {
  for (let i = parentLabel.length; i > 0; i--) {
    const prefix = parentLabel.slice(0, i).trimEnd();
    if (prefix && label.startsWith(prefix + "-")) {
      return label.slice(prefix.length + 1);
    }
  }
  return label;
}

/** The peers of the shown tab's parent, or of the shown tab itself. */
export function peersOf(tabs: SessionTab[], shownKey: string): SessionTab[] {
  const shown = tabs.find((t) => t.key === shownKey);
  if (!shown) return [];
  const parentKey = shown.parent ?? shown.key;
  return tabs.filter((t) => t.parent === parentKey);
}

/**
 * A project: its main-folder session, live or not, so the launch button stays
 * reachable while worktree sessions run, then every other live session. A peer
 * sits right after the session that opened it.
 */
export function projectTabs(
  ws: Workspace,
  statuses: WorkspaceStatus[],
): SessionTab[] {
  const main = mainTab(ws, MAIN_LABEL, statuses);
  const rows = sessionsOf(ws.id, statuses);
  const others = rows.filter((s) => hasTab(s) && s.key !== main.key);
  const rowOf = (key: string) =>
    key === main.key
      ? rows.find((s) => s.key === key)
      : others.find((s) => s.key === key);
  // one level only: a peer of a peer stays a top-level tab
  const parentRowOf = (s: SessionStatus) => {
    const parent = s.peerOf ? rowOf(s.peerOf) : undefined;
    return parent && !parent.peerOf ? parent : undefined;
  };

  const toTab = (s: SessionStatus): SessionTab => {
    const parentRow = parentRowOf(s);
    if (parentRow) {
      return {
        key: s.key,
        label: peerName(s.label, parentRow.label),
        kind: displayKind(s),
        workspaceId: ws.id,
        parent: parentRow.key,
        ...(s.kind === "idle" && s.ended === "finished"
          ? { done: true as const }
          : {}),
        ...(s.kind === "idle" && s.ended === "failed"
          ? { error: s.error }
          : {}),
        ...agentOf(s),
      };
    }
    return {
      key: s.key,
      label: shownName(s, others),
      kind: displayKind(s),
      workspaceId: ws.id,
      ...agentOf(s),
      // a code folder that is not a git repo gets no worktree, so this session
      // edits the same files as main
      ...(s.worktree
        ? { hint: "worktree" }
        : ws.kind === "code"
          ? { hint: "shared folder" }
          : {}),
    };
  };

  const peersUnder = (key: string) =>
    others.filter((s) => parentRowOf(s)?.key === key).map(toTab);
  return [
    main,
    ...peersUnder(main.key),
    ...others
      .filter((s) => !parentRowOf(s))
      .flatMap((s) => [toTab(s), ...peersUnder(s.key)]),
  ];
}

/** The selected tab, or the first one once the selected session has ended. */
export function pickTab(
  tabs: SessionTab[],
  selected: string | undefined,
): SessionTab {
  return tabs.find((t) => t.key === selected) ?? tabs[0];
}

const URGENCY: Partial<Record<StatusKind, number>> = {
  asking: 0,
  blocked: 0,
  working: 1,
};

/**
 * The tab a card or ring tile shows: the owner's selection while it is a tab,
 * else the most urgent session, so a card whose only working session is a
 * worktree lights that session. Earlier tabs win a tie, which keeps main.
 */
export function cardTab(
  tabs: SessionTab[],
  selected: string | undefined,
): SessionTab {
  const chosen = tabs.find((t) => t.key === selected);
  if (chosen) return chosen;
  const rank = (t: SessionTab) => URGENCY[t.kind] ?? 2;
  return tabs.reduce((best, t) => (rank(t) < rank(best) ? t : best));
}

// `seen` turns true once the key has been one of the owner's tabs. A tab just
// opened with `+` is selected before its status row reports it live, so an
// unseen key is kept; a seen key that is no longer a tab has ended.
export type TabSelection = { key: string; seen: boolean };

/**
 * Drops each owner's selection once its session has ended, so a later session
 * reusing the label is not selected for the user. `tabsFor` returns null for an
 * owner that no longer exists. Returns the same map when nothing changed.
 */
export function pruneSelections(
  selected: Map<string, TabSelection>,
  tabsFor: (ownerId: string) => SessionTab[] | null,
): Map<string, TabSelection> {
  let next: Map<string, TabSelection> | null = null;
  for (const [ownerId, sel] of selected) {
    const isTab = tabsFor(ownerId)?.some((t) => t.key === sel.key) ?? false;
    if (isTab === sel.seen) continue;
    next ??= new Map(selected);
    if (isTab) next.set(ownerId, { key: sel.key, seen: true });
    else next.delete(ownerId);
  }
  return next ?? selected;
}
