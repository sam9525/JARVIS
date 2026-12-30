import React, { useEffect, useRef, useState } from "react";
import {
  projectKey,
  type Todo,
  type TodoChart as TodoChartData,
  type TodoList,
  type TodoOp,
  type TodoOpResult,
  type TodoProposal,
} from "../../shared/types";
import { groupTodos } from "./group-todos";
import { useContentHeight } from "../ui/use-content-height";
import { taskAge, type AgeTier } from "./task-age";
import { taskTitle } from "./task-title";
import { chartTask } from "./chart-task";
import SizeMark from "./SizeMark";
import ProposedSection from "./ProposedSection";
import TodoChart from "./TodoChart";
import TodoGroupHeader from "./TodoGroupHeader";
import Segmented from "../ui/Segmented";

const NONE = "";
// one identity across renders: it is a useContentHeight dep
const NO_PROPOSALS: TodoProposal[] = [];
const NO_CHART: TodoChartData = {};
export type TodoMode = "list" | "chart";
const VIEWS: { value: TodoMode; label: string }[] = [
  { value: "list", label: "List" },
  { value: "chart", label: "Chart" },
];
// room under the last row for the absolutely placed "+" button (28px, 10px inset)
const NEW_BUTTON_CLEARANCE_PX = 40;
// display, not opacity: an idle row gives the icons' width to the text, and the
// date stays put because it is the last, fixed-width item
const ICON_BTN =
  "hidden cursor-pointer px-1 text-ink-dim group-focus-within:inline-block group-hover:inline-block hover:text-accent";
const AGE_CLASS: Record<AgeTier, string> = {
  fresh: "text-ink-muted",
  week: "text-ink-dim",
  stale: "text-ink-dim/60",
};

export default function TodoPanel({
  list,
  projects,
  colors = {},
  editing = null,
  onOp,
  onNew,
  onEdit,
  onView,
  onOpenProject,
  onContentHeight,
  proposals = NO_PROPOSALS,
  onAnswerProposal,
  chart = NO_CHART,
  mode,
  onMode,
}: {
  list: TodoList;
  projects: string[];
  /** workspace name → its identity colour; a group without one is Personal or a stale token */
  colors?: Record<string, string>;
  /** the task the composer beside this panel is editing, lit so you can see which */
  editing?: Todo | null;
  onOp(op: TodoOp): Promise<TodoOpResult>;
  onNew(): void;
  /** `project` is the chip to preselect: "" for Personal */
  onEdit(todo: Todo, project: string): void;
  /** a double-clicked row; `project` as for onEdit */
  onView?(todo: Todo, project: string): void;
  onOpenProject?(name: string): void;
  /** the height the list needs at its natural size; the owner fits the panel to it */
  onContentHeight?(px: number): void;
  /** tasks other sessions proposed, shown above TO DO */
  proposals?: TodoProposal[];
  onAnswerProposal?(id: string, accept: boolean): Promise<TodoOpResult>;
  /** the start order and links the chart view draws */
  chart?: TodoChartData;
  /** held by the owner, which gives each mode its own panel box */
  mode: TodoMode;
  onMode(mode: TodoMode): void;
}) {
  const [openFolded, setOpenFolded] = useState(false);
  const [workingFolded, setWorkingFolded] = useState(false);
  const [doneFolded, setDoneFolded] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [proposedFolded, setProposedFolded] = useState(false);
  const [proposalErrors, setProposalErrors] = useState<Record<string, string>>(
    {},
  );
  const [proposalBusy, setProposalBusy] = useState<Set<string>>(new Set());
  // a ref, not dataTransfer: the drop only needs to know which row left, and
  // the group key is what keeps a row inside its own project
  const dragged = useRef<{ todo: Todo; group: string } | null>(null);
  const content = useRef<HTMLDivElement>(null);
  const errorLine = useRef<HTMLDivElement>(null);
  useContentHeight(content, onContentHeight, [
    list,
    openFolded,
    workingFolded,
    doneFolded,
    error,
    proposals,
    proposedFolded,
    proposalErrors,
    proposalBusy,
    mode,
    chart,
  ]);

  // the error sits below the rows, out of sight when the list scrolls
  useEffect(() => {
    if (error) errorLine.current?.scrollIntoView({ block: "nearest" });
  }, [error]);

  // the chip for a task: the workspace's spelling when the token names one,
  // the token itself when it names nothing
  const projectValue = (t: Todo): string => {
    if (!t.project) return NONE;
    const k = projectKey(t.project).toLowerCase();
    return projects.find((p) => projectKey(p).toLowerCase() === k) ?? t.project;
  };

  // a refused op says why
  const send = async (op: TodoOp): Promise<boolean> => {
    const r = await onOp(op);
    setError(r.ok ? null : `Not saved: ${r.error}`);
    return r.ok;
  };

  const answerProposal = (id: string, accept: boolean) => {
    if (!onAnswerProposal) return;
    const settle = (failure: string | null) => {
      setProposalBusy((b) => {
        const next = new Set(b);
        next.delete(id);
        return next;
      });
      setProposalErrors((errs) => {
        const next = { ...errs };
        if (failure) next[id] = failure;
        else delete next[id];
        return next;
      });
    };
    setProposalBusy((b) => new Set(b).add(id));
    onAnswerProposal(id, accept).then(
      (r) => settle(r.ok ? null : r.error),
      () => settle("could not reach the app"),
    );
  };

  // ponytail: read at render, so an open panel keeps yesterday's ages until
  // the list or a fold next re-renders it
  const now = new Date();

  const row = (t: Todo, group: string, n: number) => {
    const age = taskAge(t.created, now);
    const lit = editing?.line === t.line && editing.raw === t.raw;
    const checksDone = t.checks.filter((c) => c.done).length;
    const title = taskTitle(t, chart);
    const sizable = !t.done && t.project !== null;
    const tone = t.done
      ? "text-ink-dim line-through"
      : age?.tier === "stale"
        ? "text-ink-muted"
        : "text-ink";
    return (
      <li key={t.line}>
        <div
          data-testid="todo-row"
          draggable
          onDragStart={() => (dragged.current = { todo: t, group })}
          onDragEnd={() => {
            dragged.current = null;
          }}
          onDoubleClick={(e) => {
            // two clicks on the checkbox or an icon are two of those clicks
            if ((e.target as HTMLElement).closest("input, button")) return;
            onView?.(t, projectValue(t));
          }}
          onDragOver={(e) => {
            if (dragged.current?.group === group) e.preventDefault();
          }}
          onDrop={(e) => {
            e.preventDefault();
            const from = dragged.current;
            dragged.current = null;
            if (!from || from.group !== group || from.todo.line === t.line)
              return;
            void send({
              kind: "move",
              line: from.todo.line,
              raw: from.todo.raw,
              toLine: t.line,
              toRaw: t.raw,
            });
          }}
          className={`group flex items-center gap-2 px-2 py-0.5 ${lit ? "bg-accent/10" : "hover:bg-edge/30"}`}
        >
          <span className="w-5 shrink-0 text-right text-[10px] text-ink-dim tabular-nums">
            {n}.
          </span>
          <input
            type="checkbox"
            checked={t.done}
            aria-label={`Done: ${t.text}`}
            onChange={() =>
              void send({ kind: "toggle", line: t.line, raw: t.raw })
            }
            className="cursor-pointer accent-cyan-400"
          />
          {title ? (
            <span className="flex min-w-0 flex-1 flex-col">
              <span
                data-testid="todo-title"
                className={`truncate font-semibold ${tone}`}
              >
                {title}
              </span>
              <span
                data-testid="todo-text"
                className={`truncate text-[11px] text-ink-dim ${t.done ? "line-through" : ""}`}
              >
                {t.text}
              </span>
            </span>
          ) : (
            <span
              data-testid="todo-text"
              className={`min-w-0 flex-1 truncate ${tone}`}
            >
              {t.text}
            </span>
          )}
          {!t.done && (
            <button
              title={t.working ? "Back to to do" : "Start working"}
              className={ICON_BTN}
              onClick={() =>
                void send({ kind: "work", line: t.line, raw: t.raw })
              }
            >
              {t.working ? "⏸" : "▶"}
            </button>
          )}
          <button
            title="Edit"
            className={ICON_BTN}
            onClick={() => onEdit(t, projectValue(t))}
          >
            ✎
          </button>
          <button
            title="Delete"
            className={ICON_BTN}
            onClick={() =>
              void send({ kind: "delete", line: t.line, raw: t.raw })
            }
          >
            🗑
          </button>
          {t.checks.length > 0 && (
            <span className="shrink-0 text-[10px] text-ink-dim tabular-nums">
              {checksDone}/{t.checks.length}
            </span>
          )}
          {sizable && <SizeMark size={chartTask(t, chart)?.size ?? null} />}
          {/* a sized row keeps the slot without a date, so the marks line up */}
          {(age || sizable) && (
            <span
              title={t.created ?? undefined}
              className={`w-8 shrink-0 text-right text-[10px] tabular-nums ${age ? AGE_CLASS[age.tier] : ""}`}
            >
              {age?.label}
            </span>
          )}
        </div>
        {t.checks.length > 0 && (
          <ul className="pl-9">
            {t.checks.map((c) => (
              <li
                key={c.line}
                data-testid="todo-check"
                className="flex items-start gap-2 px-2 py-0.5"
              >
                <input
                  type="checkbox"
                  checked={c.done}
                  aria-label={`Check: ${c.text}`}
                  onChange={() =>
                    void send({ kind: "check", line: c.line, raw: c.raw })
                  }
                  className="mt-0.5 cursor-pointer accent-cyan-400"
                />
                <span
                  className={`min-w-0 flex-1 break-words ${c.done ? "text-ink-dim line-through" : "text-ink"}`}
                >
                  {c.text}
                </span>
              </li>
            ))}
          </ul>
        )}
      </li>
    );
  };

  const section = (
    id: "open" | "working" | "done",
    title: string,
    items: Todo[],
    folded: boolean,
    toggle: () => void,
  ) => (
    <section data-testid={`todo-${id}`} className="py-1">
      <button
        onClick={toggle}
        className="w-full cursor-pointer px-2 py-1 text-left text-[11px] font-semibold tracking-widest text-ink-muted hover:text-accent"
      >
        {folded ? "▸" : "▾"} {title} ({items.length})
      </button>
      {!folded &&
        groupTodos(items, projects).map((g) => (
          <div key={g.key} data-testid="todo-group" className="pb-1">
            <TodoGroupHeader
              label={g.label}
              count={g.todos.length}
              color={colors[g.label]}
              onOpenProject={onOpenProject}
            />
            <ul className="pl-3">
              {g.todos.map((t, i) => row(t, `${id}:${g.key}`, i + 1))}
            </ul>
          </div>
        ))}
    </section>
  );

  const open = list.todos.filter((t) => !t.done && !t.working);
  const working = list.todos.filter((t) => t.working);
  const done = list.todos.filter((t) => t.done);

  return (
    <div
      className="flex h-full flex-col text-[12px]"
      onKeyDown={(e) => {
        // a ticked checkbox keeps focus, so only text fields swallow N
        const typing = (e.target as HTMLElement).matches(
          "textarea, input:not([type=checkbox])",
        );
        if (e.key !== "n" || typing) return;
        e.preventDefault();
        onNew();
      }}
    >
      <div className="relative min-h-0 flex-1">
        <div className="h-full overflow-y-auto">
          <div ref={content} style={{ paddingBottom: NEW_BUTTON_CLEARANCE_PX }}>
            {/* above the chart's lines, which are positioned and would paint over it */}
            <div className="sticky top-0 z-10 flex justify-end bg-panel px-2 py-1">
              <Segmented<TodoMode>
                options={VIEWS}
                value={mode}
                onChange={onMode}
              />
            </div>
            <ProposedSection
              proposals={proposals}
              folded={proposedFolded}
              onFold={() => setProposedFolded((v) => !v)}
              errors={proposalErrors}
              busy={proposalBusy}
              onAnswer={answerProposal}
            />
            {mode === "chart" ? (
              <TodoChart
                todos={list.todos}
                projects={projects}
                colors={colors}
                chart={chart}
                onView={(t) => onView?.(t, projectValue(t))}
                onOpenProject={onOpenProject}
              />
            ) : (
              <>
                {section("open", "TO DO", open, openFolded, () =>
                  setOpenFolded((v) => !v),
                )}
                {section("working", "WORKING", working, workingFolded, () =>
                  setWorkingFolded((v) => !v),
                )}
                {section("done", "DONE", done, doneFolded, () =>
                  setDoneFolded((v) => !v),
                )}
              </>
            )}
            {error && (
              <div
                ref={errorLine}
                data-testid="todo-error"
                role="alert"
                className="px-2 pt-1 text-[11.5px] text-ink-dim"
              >
                {error}
              </div>
            )}
          </div>
        </div>
        <button
          title="New task (N)"
          onClick={onNew}
          className="absolute right-2.5 bottom-2.5 grid h-7 w-7 cursor-pointer place-items-center border border-accent bg-abyss text-[17px] leading-none text-accent shadow-[0_0_10px_rgba(34,211,238,0.35)] hover:bg-accent hover:text-abyss"
        >
          +
        </button>
      </div>
    </div>
  );
}
