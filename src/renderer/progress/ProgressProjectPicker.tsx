import React from "react";
import type { Workspace } from "../../shared/types";
import { LBL } from "../ui/hud";

export default function ProgressProjectPicker({
  projects,
  value,
  onChange,
}: {
  projects: Workspace[];
  value: string;
  onChange(id: string): void;
}) {
  return (
    <select
      data-testid="progress-project"
      aria-label="Project"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onPointerDown={(e) => e.stopPropagation()}
      className={`min-w-0 max-w-[140px] truncate cursor-pointer border border-accent/35 bg-abyss py-1 pl-1.5 pr-5 ${LBL} text-ink focus:border-accent focus:outline-none`}
    >
      {projects.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </select>
  );
}
