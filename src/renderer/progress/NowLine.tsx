import React from "react";
import type { BuildTask, StatusKind } from "../../shared/types";
import { STATUS_LABEL, STATUS_TEXT } from "../ui/status-kind";

export default function NowLine({
  kind,
  call,
  task,
}: {
  kind: StatusKind;
  call?: string;
  task?: BuildTask;
}) {
  if (kind === "none") return null;
  const taskText = task ? `${task.guess ? "next: " : ""}${task.text}` : "";
  const title = [STATUS_LABEL[kind], call, taskText]
    .filter(Boolean)
    .join(" · ");
  return (
    <div
      title={call || task ? title : undefined}
      className="flex min-w-0 font-mono text-[11px] text-ink-muted"
    >
      <span className={`flex-none ${STATUS_TEXT[kind]}`}>
        {STATUS_LABEL[kind]}
      </span>
      {call ? (
        <span className="min-w-0 shrink-[100] truncate whitespace-pre">{` · ${call}`}</span>
      ) : null}
      {task ? (
        <span className="min-w-0 truncate whitespace-pre">{` · ${taskText}`}</span>
      ) : null}
    </div>
  );
}
