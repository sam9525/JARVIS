import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { AskOption, AskPrompt, AskQuestion } from "./ask-mapper";
import type { SavedAsks } from "./open-asks";

/** Stored in its own userData file so renderer settings saves cannot clobber it. */
export const openAsksPath = (userData: string): string =>
  path.join(userData, "jarvis-open-asks.json");

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isDocMap = (v: unknown): boolean =>
  isRecord(v) &&
  Object.entries(v).every(
    ([k, val]) => (k === "spec" || k === "plan") && typeof val === "string",
  );

function isOption(v: unknown): v is AskOption {
  if (!isRecord(v)) return false;
  return (
    typeof v.label === "string" &&
    v.label.length > 0 &&
    typeof v.description === "string" &&
    (v.reply === undefined || typeof v.reply === "string") &&
    (v.keys === undefined || typeof v.keys === "string")
  );
}

function isQuestion(v: unknown): v is AskQuestion {
  if (!isRecord(v)) return false;
  return (
    typeof v.question === "string" &&
    v.question.length > 0 &&
    typeof v.header === "string" &&
    typeof v.multiSelect === "boolean" &&
    Array.isArray(v.options) &&
    v.options.every(isOption) &&
    (v.aside === undefined || v.aside === true)
  );
}

function isSavedAsk(key: string, v: unknown): v is AskPrompt {
  if (!isRecord(v)) return false;
  return (
    typeof v.workspaceId === "string" &&
    v.workspaceId.length > 0 &&
    v.sessionKey === key &&
    typeof v.sessionId === "string" &&
    typeof v.ts === "number" &&
    Number.isFinite(v.ts) &&
    Array.isArray(v.questions) &&
    v.questions.length > 0 &&
    v.questions.every(isQuestion) &&
    // the store never keeps a confirm: its keys fit only the menu that raised it
    (v.source === undefined || v.source === "text") &&
    (v.fromApp === undefined || v.fromApp === true) &&
    (v.offered === undefined || v.offered === true) &&
    (v.summary === undefined || typeof v.summary === "string") &&
    (v.namedDocs === undefined || isDocMap(v.namedDocs)) &&
    (v.newestDocs === undefined || isDocMap(v.newestDocs))
  );
}

/** Sync because boot restores open questions before hook events arrive. */
export function readOpenAsks(userData: string): SavedAsks {
  try {
    const raw: unknown = JSON.parse(
      readFileSync(openAsksPath(userData), "utf8"),
    );
    if (!isRecord(raw)) return {};
    const kept: [string, AskPrompt][] = [];
    for (const [key, value] of Object.entries(raw)) {
      if (isSavedAsk(key, value)) kept.push([key, value]);
    }
    return Object.fromEntries(kept);
  } catch {
    return {};
  }
}

export function writeOpenAsks(userData: string, all: SavedAsks): void {
  try {
    writeFileSync(
      openAsksPath(userData),
      JSON.stringify(all, null, 2) + "\n",
      "utf8",
    );
  } catch (err) {
    console.error("open asks save failed:", err);
  }
}
