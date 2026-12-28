import React from "react";
import type { TodoProposal } from "../../shared/types";
import TaskText from "./TaskText";

const ANSWER_BTN =
  "cursor-pointer border px-2.5 py-0.5 text-[11px] disabled:cursor-default disabled:opacity-40";

// Tasks other sessions proposed, waiting for the user to add or reject them.
export default function ProposedSection({
  proposals,
  folded,
  onFold,
  errors,
  busy,
  onAnswer,
}: {
  proposals: TodoProposal[];
  folded: boolean;
  onFold(): void;
  /** proposal id → why its last answer was refused */
  errors: Record<string, string>;
  /** ids whose answer is in flight */
  busy: Set<string>;
  onAnswer(id: string, accept: boolean): void;
}) {
  if (proposals.length === 0) return null;
  return (
    <section data-testid="todo-proposed" className="py-1">
      <button
        onClick={onFold}
        className="flex w-full cursor-pointer items-center gap-1.5 px-2 py-1 text-left text-[11px] font-semibold tracking-widest text-ink-muted hover:text-accent"
      >
        {folded ? "▸" : "▾"} PROPOSED
        <span className="rounded-full border border-edge px-1.5 text-[10px] font-normal tracking-normal tabular-nums">
          {proposals.length}
        </span>
      </button>
      {!folded &&
        proposals.map((p) => {
          const waiting = busy.has(p.id);
          return (
            <div
              key={p.id}
              data-testid="proposal-card"
              className="mx-2 mt-1 mb-1.5 border border-accent/35 bg-accent/5 px-2 py-1.5"
            >
              <div className="text-[10px] text-ink-dim">
                {p.workspace} · {p.tab}
              </div>
              {p.title && (
                <div
                  data-testid="proposal-title"
                  className="mt-0.5 break-words font-semibold text-ink"
                >
                  {p.title}
                </div>
              )}
              <div
                className={`mt-0.5 mb-1.5 break-words ${p.title ? "text-ink-muted" : "text-ink"}`}
              >
                <TaskText text={p.text} />
              </div>
              <div className="flex gap-1.5">
                <button
                  data-testid="proposal-add"
                  disabled={waiting}
                  onClick={() => onAnswer(p.id, true)}
                  className={`${ANSWER_BTN} border-accent text-accent`}
                >
                  Add
                </button>
                <button
                  data-testid="proposal-reject"
                  disabled={waiting}
                  onClick={() => onAnswer(p.id, false)}
                  className={`${ANSWER_BTN} border-edge text-ink-muted hover:border-accent hover:text-accent`}
                >
                  Reject
                </button>
              </div>
              {errors[p.id] && (
                <div className="mt-1 text-[11px] text-ink-dim">
                  {errors[p.id]}
                </div>
              )}
            </div>
          );
        })}
    </section>
  );
}
