import {
  checkKind,
  checkReason,
  checkSize,
  checkTitle,
  isRecord,
} from "./chart-fields";
import { matchTask } from "./match-task";
import type { ProposalChart, ProposalLink, Todo } from "../shared/types";

export function parseProposalChart(
  raw: Record<string, unknown>,
  tasks: Todo[],
): { ok: true; chart?: ProposalChart } | { ok: false; error: string } {
  const { title, size, links: rawLinks } = raw;
  if (title === undefined && size === undefined && rawLinks === undefined) {
    return { ok: true };
  }
  if (title === undefined || size === undefined) {
    return { ok: false, error: "title and size go together" };
  }
  const checkedTitle = checkTitle(title);
  if (!checkedTitle.ok) return checkedTitle;
  const checkedSize = checkSize(size, checkedTitle.value);
  if (!checkedSize.ok) return checkedSize;
  if (rawLinks !== undefined && !Array.isArray(rawLinks)) {
    return { ok: false, error: "links must be a list" };
  }

  const links: ProposalLink[] = [];
  for (const rawLink of rawLinks ?? []) {
    if (!isRecord(rawLink)) {
      return { ok: false, error: "each link must be an object" };
    }
    const matched = matchTask(rawLink.task, tasks);
    if (!matched.ok) return matched;
    const kind = checkKind(rawLink.kind);
    if (!kind.ok) return kind;
    let direction: ProposalLink["direction"] = null;
    if (kind.value === "waits") {
      if (rawLink.direction !== "after" && rawLink.direction !== "before") {
        return {
          ok: false,
          error: "a waits link needs direction after or before",
        };
      }
      direction = rawLink.direction;
    }
    const why = checkReason(rawLink.why, "the why of a link");
    if (!why.ok) return why;
    links.push({
      text: matched.text,
      kind: kind.value,
      direction,
      why: why.value,
    });
  }

  return {
    ok: true,
    chart: { title: checkedTitle.value, size: checkedSize.value, links },
  };
}
