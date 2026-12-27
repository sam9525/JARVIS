import { cleanText } from "../shared/task-text";
import type { ProposalChart, ProposalLink, Todo } from "../shared/types";
import { checkSize, isRecord } from "./chart-fields";
import { parseProposalChart } from "./proposal-chart";
import { checkTaskText } from "./task-text-check";

const MAX_TITLE_LENGTH = 60;

export type DetailsAnswer =
  | { ok: true; text: string; chart: ProposalChart; dropped: string[] }
  | { ok: false; error: string };

// Replies can wrap the JSON in fences or prose with stray braces, so find the
// longest `{...}` slice that parses to an object holding `text`, trying starts
// left to right.
function extractJson(message: string): Record<string, unknown> | null {
  const starts: number[] = [];
  const ends: number[] = [];
  for (let i = 0; i < message.length; i++) {
    // An object with a field starts with a quote, so braces in quoted code cost no parse.
    if (message[i] === "{" && /^\{\s*"/.test(message.slice(i, i + 200)))
      starts.push(i);
    else if (message[i] === "}") ends.push(i);
  }

  let best: { value: Record<string, unknown>; length: number } | null = null;
  for (const start of starts) {
    if (best && message.length - start <= best.length) break;
    for (let j = ends.length - 1; j >= 0 && ends[j] > start; j--) {
      const length = ends[j] - start + 1;
      if (best && length <= best.length) break;
      try {
        const parsed: unknown = JSON.parse(message.slice(start, ends[j] + 1));
        if (
          isRecord(parsed) &&
          Object.prototype.hasOwnProperty.call(parsed, "text")
        ) {
          best = { value: parsed, length };
          break;
        }
      } catch {
        // Keep scanning for a valid JSON slice.
      }
    }
  }
  return best?.value ?? null;
}

// Chart titles cannot contain `*` or exceed 60 characters; derive one from the
// line title or the rewritten text so chart validation never rejects the title.
function chartTitleFor(title: string | null, text: string): string {
  const clean = (raw: string): string =>
    cleanText(raw.replace(/\*/g, "")).slice(0, MAX_TITLE_LENGTH).trim();
  return clean(title ?? "") || clean(text);
}

/** `others` are the project's open tasks without this one; `dropped` says why each unusable link was left out. */
export function parseDetailsAnswer(
  message: string,
  title: string | null,
  others: Todo[],
): DetailsAnswer {
  const raw = extractJson(message);
  if (!raw) {
    return { ok: false, error: "the answer held no JSON object" };
  }

  const checkedText = checkTaskText(raw.text);
  if (!checkedText.ok) return checkedText;

  const chartTitle = chartTitleFor(title, checkedText.value);
  if (!chartTitle) {
    return { ok: false, error: "a title must be 1 to 60 characters" };
  }

  // parseProposalChart treats missing size + missing links as an optional chart,
  // whereas a details answer always requires a size.
  const checkedSize = checkSize(raw.size, chartTitle);
  if (!checkedSize.ok) return checkedSize;

  const links: ProposalLink[] = [];
  const dropped: string[] = [];

  if (raw.links !== undefined) {
    if (!Array.isArray(raw.links)) {
      const checked = parseProposalChart(
        { title: chartTitle, size: checkedSize.value, links: raw.links },
        others,
      );
      if (!checked.ok) dropped.push(checked.error);
    } else {
      // Check each link on its own so one bad link never discards the rest.
      for (const rawLink of raw.links) {
        const checked = parseProposalChart(
          { title: chartTitle, size: checkedSize.value, links: [rawLink] },
          others,
        );
        if (!checked.ok) {
          dropped.push(checked.error);
        } else if (checked.chart?.links[0]) {
          links.push(checked.chart.links[0]);
        }
      }
    }
  }

  return {
    ok: true,
    text: checkedText.value,
    chart: { title: chartTitle, size: checkedSize.value, links },
    dropped,
  };
}
