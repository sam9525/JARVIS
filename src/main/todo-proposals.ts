import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { todayLocal } from "./briefing";
import { checkTitle, isLinkKind, isRecord, isTaskSize } from "./chart-fields";
import {
  projectKey,
  type ProposalChart,
  type ProposalLink,
  type Todo,
  type TodoOpResult,
  type TodoProposal,
} from "../shared/types";
import {
  cleanText,
  normalizeTaskText,
  splitTitle,
  TITLE_IN_TEXT,
} from "../shared/task-text";

const MAX_PROPOSALS = 20;
const MAX_TEXT_LENGTH = 1000;
const REJECT_TTL_MS = 14 * 86_400_000;
const TRAILING_PROJECT = /\s@\S+$/;
const TRAILING_DATE = /\s\d{4}-\d{2}-\d{2}$/;

export const proposalsPath = (userData: string): string =>
  path.join(userData, "jarvis-todo-proposals.json");

export interface ProposeInput {
  workspaceId: string;
  workspace: string;
  tab: string;
  text: unknown;
  /** already checked against the title rule */
  title: string;
  chart?: ProposalChart;
}

export type ProposeResult =
  { ok: true; proposal: TodoProposal } | { ok: false; error: string };

export interface ProposalStoreFs {
  readFileSync(path: string, encoding: "utf8"): string;
  writeFileSync(path: string, data: string, encoding: "utf8"): void;
  renameSync(oldPath: string, newPath: string): void;
  rmSync(path: string, options?: { force?: boolean }): void;
}

const defaultFs: ProposalStoreFs = {
  readFileSync,
  writeFileSync,
  renameSync,
  rmSync,
};

interface RejectedEntry {
  project: string;
  text: string;
  rejectedAt: number;
}

function isProposal(raw: unknown): raw is TodoProposal {
  if (typeof raw !== "object" || raw === null) return false;
  const r = raw as Record<string, unknown>;
  return (
    typeof r.id === "string" &&
    r.id.length > 0 &&
    typeof r.workspaceId === "string" &&
    typeof r.workspace === "string" &&
    typeof r.tab === "string" &&
    typeof r.text === "string" &&
    r.text.length > 0 &&
    typeof r.proposedAt === "number" &&
    Number.isFinite(r.proposedAt)
  );
}

function isProposalLink(raw: unknown): raw is ProposalLink {
  return (
    isRecord(raw) &&
    typeof raw.text === "string" &&
    isLinkKind(raw.kind) &&
    (raw.direction === null ||
      raw.direction === "after" ||
      raw.direction === "before") &&
    typeof raw.why === "string"
  );
}

function isProposalChart(raw: unknown): raw is ProposalChart {
  return (
    isRecord(raw) &&
    typeof raw.title === "string" &&
    isTaskSize(raw.size) &&
    Array.isArray(raw.links) &&
    raw.links.every(isProposalLink)
  );
}

// the chart only decorates the task, so a damaged one never costs the proposal
function dropBadChart(proposal: TodoProposal): TodoProposal {
  const { chart, ...rest } = proposal;
  return isProposalChart(chart) ? proposal : rest;
}

// Proposals saved without a title, or with a broken one, take the chart's, so
// the card and the saved TODO.md line always agree.
function setTitle(proposal: TodoProposal): TodoProposal {
  const { title, ...rest } = proposal;
  const own = checkTitle(title);
  const checked = own.ok ? own : checkTitle(rest.chart?.title);
  return checked.ok ? { ...rest, title: checked.value } : rest;
}

function isRejected(raw: unknown): raw is RejectedEntry {
  if (typeof raw !== "object" || raw === null) return false;
  const r = raw as Record<string, unknown>;
  return (
    typeof r.project === "string" &&
    typeof r.text === "string" &&
    typeof r.rejectedAt === "number" &&
    Number.isFinite(r.rejectedAt)
  );
}

export function createProposalStore(
  file: string,
  now: () => number,
  fsImpl: ProposalStoreFs = defaultFs,
): {
  list(): TodoProposal[];
  /** synchronous; `todos` is the current TODO.md task list */
  propose(input: ProposeInput, todos: Todo[]): ProposeResult;
  /** claims the id, runs `add`, removes the proposal on ok, releases the claim on a refusal or a throw */
  accept(
    id: string,
    add: (p: TodoProposal) => Promise<TodoOpResult>,
  ): Promise<TodoOpResult>;
  /** removes it and remembers its text + project for 14 days */
  reject(id: string): TodoOpResult;
} {
  let proposals: TodoProposal[] = [];
  let rejected: RejectedEntry[] = [];
  let disabled = false;
  const claimed = new Set<string>();

  function moveAside(): void {
    const broken = path.join(
      path.dirname(file),
      `jarvis-todo-proposals.broken-${now()}.json`,
    );
    try {
      fsImpl.renameSync(file, broken);
    } catch {
      disabled = true;
    }
  }

  function load(): void {
    let raw: string;
    try {
      raw = fsImpl.readFileSync(file, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return;
      moveAside();
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      moveAside();
      return;
    }

    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      moveAside();
      return;
    }
    const root = parsed as Record<string, unknown>;
    if (!Array.isArray(root.proposals) || !Array.isArray(root.rejected)) {
      moveAside();
      return;
    }
    proposals = root.proposals
      .filter(isProposal)
      .map(dropBadChart)
      .map(setTitle);
    rejected = root.rejected.filter(isRejected);
  }

  function persist(
    nextProposals: TodoProposal[],
    nextRejected: RejectedEntry[],
    at: number,
  ): unknown {
    if (disabled) return new Error("proposal store is disabled");
    const prunedRejected = nextRejected.filter(
      (r) => at - r.rejectedAt < REJECT_TTL_MS,
    );
    const tmp = `${file}.${randomUUID()}.tmp`;
    const payload =
      JSON.stringify(
        { proposals: nextProposals, rejected: prunedRejected },
        null,
        2,
      ) + "\n";
    try {
      fsImpl.writeFileSync(tmp, payload, "utf8");
      fsImpl.renameSync(tmp, file);
    } catch (err) {
      try {
        fsImpl.rmSync(tmp, { force: true });
      } catch {
        // best-effort temp cleanup
      }
      return err;
    }
    proposals = nextProposals;
    rejected = prunedRejected;
    return null;
  }

  load();

  return {
    list(): TodoProposal[] {
      return [...proposals].sort((a, b) => a.proposedAt - b.proposedAt);
    },

    propose(input: ProposeInput, todos: Todo[]): ProposeResult {
      if (disabled) {
        return {
          ok: false,
          error: "the proposal file cannot be read; restart JARVIS",
        };
      }
      if (typeof input.text !== "string") {
        return { ok: false, error: "text must be a string" };
      }
      const clean = cleanText(input.text);
      if (!clean) {
        return { ok: false, error: "empty task" };
      }
      if (clean.length > MAX_TEXT_LENGTH) {
        return {
          ok: false,
          error: `task text is over ${MAX_TEXT_LENGTH} characters`,
        };
      }
      if (splitTitle(clean).title !== null) {
        return { ok: false, error: TITLE_IN_TEXT };
      }
      const padded = " " + clean;
      if (TRAILING_PROJECT.test(padded) || TRAILING_DATE.test(padded)) {
        return {
          ok: false,
          error: "leave out the @project and the date; the app adds them",
        };
      }

      const proj = projectKey(input.workspace).toLowerCase();
      const norm = normalizeTaskText(clean);

      const dupTodo = todos.find(
        (t) =>
          !t.done &&
          t.project !== null &&
          projectKey(t.project).toLowerCase() === proj &&
          normalizeTaskText(t.text) === norm,
      );
      if (dupTodo) {
        return { ok: false, error: `already on the list: ${dupTodo.raw}` };
      }

      const dupProposal = proposals.some(
        (p) =>
          projectKey(p.workspace).toLowerCase() === proj &&
          normalizeTaskText(p.text) === norm,
      );
      if (dupProposal) {
        return { ok: false, error: "already proposed" };
      }

      const currentNow = now();
      const hit = rejected.find(
        (r) =>
          r.project === proj &&
          r.text === norm &&
          currentNow - r.rejectedAt < REJECT_TTL_MS,
      );
      if (hit) {
        return {
          ok: false,
          error: `the user rejected this task on ${todayLocal(new Date(hit.rejectedAt))}`,
        };
      }

      if (proposals.length >= MAX_PROPOSALS) {
        return { ok: false, error: "20 proposals are already waiting" };
      }

      const proposal: TodoProposal = {
        id: randomUUID(),
        workspaceId: input.workspaceId,
        workspace: input.workspace,
        tab: input.tab,
        text: clean,
        title: input.title,
        proposedAt: currentNow,
        ...(input.chart && { chart: input.chart }),
      };
      const err = persist([...proposals, proposal], rejected, currentNow);
      if (err) {
        return { ok: false, error: "could not save the proposals file" };
      }
      return { ok: true, proposal };
    },

    async accept(
      id: string,
      add: (p: TodoProposal) => Promise<TodoOpResult>,
    ): Promise<TodoOpResult> {
      if (claimed.has(id)) return { ok: false, error: "already answered" };
      const proposal = proposals.find((p) => p.id === id);
      if (!proposal) return { ok: false, error: "already answered" };
      claimed.add(id);

      let result: TodoOpResult;
      try {
        result = await add(proposal);
      } catch (err) {
        claimed.delete(id);
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }

      if (!result.ok) {
        claimed.delete(id);
        return result;
      }

      const nextProposals = proposals.filter((p) => p.id !== id);
      const err = persist(nextProposals, rejected, now());
      proposals = nextProposals;
      claimed.delete(id);
      if (err) {
        console.error("todo proposals save failed after accept:", err);
      }
      return { ok: true };
    },

    reject(id: string): TodoOpResult {
      if (claimed.has(id)) return { ok: false, error: "already answered" };
      const proposal = proposals.find((p) => p.id === id);
      if (!proposal) return { ok: false, error: "already answered" };

      const currentNow = now();
      const nextProposals = proposals.filter((p) => p.id !== id);
      const nextRejected: RejectedEntry[] = [
        ...rejected,
        {
          project: projectKey(proposal.workspace).toLowerCase(),
          text: normalizeTaskText(proposal.text),
          rejectedAt: currentNow,
        },
      ];
      const err = persist(nextProposals, nextRejected, currentNow);
      if (err) {
        return { ok: false, error: "could not save the proposals file" };
      }
      return { ok: true };
    },
  };
}
