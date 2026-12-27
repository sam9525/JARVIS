import type { Review } from "../../shared/review";

export function reviewHeadline(r: Review): string {
  if (r.changed.length === 0 && r.changedTests === 0) {
    return "Nothing to review: this work is already in develop.";
  }
  if (r.noIndex) {
    return "No import index, so affected files are unknown.";
  }
  if (r.affectedTotal === 0) {
    return "No other file imports what changed.";
  }
  if (r.noReads) {
    return "No reads were recorded for this build, so every affected file shows as unread.";
  }
  if (r.unreadTotal > 0) {
    const noun = r.affectedTotal === 1 ? "file" : "files";
    const verb = r.unreadTotal === 1 ? "was" : "were";
    return `${r.unreadTotal} of ${r.affectedTotal} affected ${noun} ${verb} not read`;
  }
  return r.affectedTotal === 1
    ? "The 1 affected file was read."
    : `All ${r.affectedTotal} affected files were read.`;
}

export function reviewSubline(r: Review): string {
  const files = r.changed.length;
  const tests = r.changedTests;
  if (files === 0 && tests === 0) return "";
  if (files === 0) {
    return `${tests} ${tests === 1 ? "test file" : "test files"} changed on ${r.branch}`;
  }
  const head = `${files} ${files === 1 ? "file" : "files"} changed on ${r.branch}`;
  if (tests === 0) return head;
  return `${head}, plus ${tests} ${tests === 1 ? "test file" : "test files"}`;
}
