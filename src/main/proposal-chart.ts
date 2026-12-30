import {
  checkKind,
  checkReason,
  checkSize,
  checkTitle,
  isRecord,
} from "./chart-fields";
import { matchTask } from "./match-task";
import { cleanText } from "../shared/task-text";
import type { ProposalChart, ProposalLink, Todo } from "../shared/types";

export function parseProposalChart(
  raw: Record<string, unknown>,
  tasks: Todo[],
):
  | { ok: true; title: string; chart?: ProposalChart }
  | { ok: false; error: string } {
  const { title, size, links: rawLinks } = raw;
  if (typeof title !== "string" || !cleanText(title)) {
    return { ok: false, error: "give a short title of 1 to 60 characters" };
  }
  const checkedTitle = checkTitle(title);
  if (!checkedTitle.ok) return checkedTitle;
  if (size === undefined) {
    return rawLinks === undefined
      ? { ok: true, title: checkedTitle.value }
      : { ok: false, error: "links need a size" };
  }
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
    title: checkedTitle.value,
    chart: { title: checkedTitle.value, size: checkedSize.value, links },
  };
}
