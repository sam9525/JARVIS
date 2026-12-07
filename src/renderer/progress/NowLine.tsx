import React from "react";
import type { StatusKind } from "../../shared/types";
import { STATUS_LABEL, STATUS_TEXT } from "../ui/status-kind";

export default function NowLine({
  kind,
  call,
}: {
  kind: StatusKind;
  call?: string;
}) {
  if (kind === "none") return null;
  return (
    <div
      title={call ? `${STATUS_LABEL[kind]} · ${call}` : undefined}
      className="min-w-0 truncate font-mono text-[11px] text-ink-muted"
    >
      <span className={STATUS_TEXT[kind]}>{STATUS_LABEL[kind]}</span>
      {call ? ` · ${call}` : ""}
    </div>
  );
}
