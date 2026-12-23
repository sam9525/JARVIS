import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Finish } from "./orchestrate";

const ENDS = ["finished", "question", "failed", "quiet", "background"];

/** A file of its own for the same reason as jarvis-closed-sessions.json: the
 * renderer writes the whole settings object back and would clobber it. */
export const finishesPath = (userData: string): string =>
  path.join(userData, "jarvis-finishes.json");

function isFinish(raw: unknown): raw is Finish {
  if (typeof raw !== "object" || raw === null) return false;
  const r = raw as Record<string, unknown>;
  return (
    typeof r.workspace === "string" &&
    typeof r.session === "string" &&
    typeof r.message === "string" &&
    typeof r.ended === "string" &&
    ENDS.includes(r.ended)
  );
}

/** Sync because boot reads it before the orchestrator answers anything. */
export function readFinishes(userData: string): Finish[] {
  try {
    const raw: unknown = JSON.parse(
      readFileSync(finishesPath(userData), "utf8"),
    );
    return Array.isArray(raw) ? raw.filter(isFinish) : [];
  } catch {
    return []; // missing or corrupt → nothing was waiting
  }
}

export function writeFinishes(userData: string, list: Finish[]): void {
  try {
    writeFileSync(
      finishesPath(userData),
      JSON.stringify(list, null, 2) + "\n",
      "utf8",
    );
  } catch (err) {
    console.error("finish queue save failed:", err);
  }
}
