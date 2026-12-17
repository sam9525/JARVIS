import React, { useEffect, useRef, useState } from "react";
import type { CommitSummary } from "../../main/git-history";
import { LBL_DIM } from "../ui/hud";
import Segmented from "../ui/Segmented";
import type { GitTarget } from "../session-screen/git-target";
import CodeLines from "./CodeLines";
import {
  fileLabelOf,
  filePathOf,
  MAX_DIFF_ROWS,
  parseUnifiedDiff,
  type DiffFile,
  type DiffLine,
} from "./parse-diff";

export interface GitSession {
  key: string;
  /** ms epoch the session began; "This session" lists commits after it */
  since: number;
}

export interface GitOpenRequest {
  target: GitTarget;
  /** fresh per request, so asking for the same commit twice still lands */
  nonce: number;
}

type Scope = "all" | "session";
type Selected = "working" | string;

interface Detail {
  subject: string;
  files: DiffFile[];
  untracked: string[];
  error?: string;
}

interface Listing {
  branch: string;
  commits: CommitSummary[];
  dirty: boolean;
  error?: string;
}

const LOG_LIMIT = 50;
const FAILED: Listing = {
  branch: "",
  commits: [],
  dirty: false,
  error: "git failed",
};

function relativeTime(at: number, now: number): string {
  const min = Math.floor((now - at) / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "yesterday" : `${days}d ago`;
}

const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

// one row budget across the whole diff, so many files cannot add up past it
function withinBudget(files: DiffFile[]): {
  shown: { file: DiffFile; lines: DiffLine[] }[];
  truncated: boolean;
} {
  let left = MAX_DIFF_ROWS;
  const shown: { file: DiffFile; lines: DiffLine[] }[] = [];
  for (const file of files) {
    if (left <= 0) return { shown, truncated: true };
    shown.push({ file, lines: file.lines.slice(0, left) });
    if (file.lines.length > left) return { shown, truncated: true };
    left -= file.lines.length;
  }
  return { shown, truncated: false };
}

export default function GitPanel({
  projectKey,
  session,
  request,
}: {
  /** a workspace id or session key: the folder the history is read from */
  projectKey: string;
  /** the active session of this folder; null disables "This session" */
  session: GitSession | null;
  request?: GitOpenRequest | null;
}) {
  const [scope, setScope] = useState<Scope>("all");
  const [listing, setListing] = useState<Listing | null>(null);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [reload, setReload] = useState(0);
  const fileRefs = useRef(new Map<number, HTMLElement>());
  // read inside the list load, so a request never re-fires a fetch by itself
  const pending = useRef<GitTarget | null>(null);
  const handled = useRef<number | null>(null);
  if (request && handled.current !== request.nonce) {
    handled.current = request.nonce;
    pending.current = request.target;
  }
  const requestNonce = request?.nonce ?? null;

  const sessionKey = session?.key;
  const since = session?.since;
  const bySession = scope === "session" && sessionKey !== undefined;
  const folderKey = bySession ? sessionKey : projectKey;

  useEffect(() => {
    let live = true;
    (async () => {
      const [log, working] = await Promise.all([
        window.jarvis.gitLog(
          folderKey,
          bySession
            ? { limit: LOG_LIMIT, since }
            : { limit: LOG_LIMIT, allBranches: true },
        ),
        window.jarvis.gitWorking(folderKey),
      ]);
      if (!live) return;
      if (!log.ok) {
        setListing({ ...FAILED, error: log.error ?? FAILED.error });
        setSelected(null);
        return;
      }
      // a failed read is listed too, so its error is shown, not "clean"
      const dirty =
        !working.ok ||
        working.value.files > 0 ||
        working.value.diff !== "" ||
        working.value.untracked.length > 0;
      const { branch, commits } = log.value;
      setListing({ branch, commits, dirty });
      const want = pending.current;
      pending.current = null;
      setSelected((current) => {
        if (want?.kind === "working" && dirty) return "working";
        if (want?.kind === "commit") {
          const hit = commits.find(
            (c) => c.hash.startsWith(want.hash) || want.hash.startsWith(c.hash),
          );
          // a commit older than the list is still shown, by its own hash
          return hit ? hit.hash : want.hash;
        }
        if (current === "working" && dirty) return current;
        if (current && commits.some((c) => c.hash === current)) return current;
        return dirty ? "working" : (commits[0]?.hash ?? null);
      });
    })().catch(() => live && setListing(FAILED));
    return () => {
      live = false;
    };
  }, [folderKey, bySession, since, reload, requestNonce]);

  useEffect(() => {
    if (selected === null) {
      setDetail(null);
      return;
    }
    let live = true;
    (async () => {
      if (selected === "working") {
        const r = await window.jarvis.gitWorking(folderKey);
        if (!live) return;
        setDetail({
          subject: "Working changes",
          files: parseUnifiedDiff(r.value.diff),
          untracked: r.value.untracked,
          error: r.ok ? undefined : r.error,
        });
        return;
      }
      const r = await window.jarvis.gitShow(folderKey, selected);
      if (!live) return;
      setDetail({
        subject: r.value.subject,
        files: parseUnifiedDiff(r.value.diff),
        untracked: [],
        error: r.ok ? undefined : r.error,
      });
    })().catch(
      () =>
        live &&
        setDetail({
          subject: "",
          files: [],
          untracked: [],
          error: "git failed",
        }),
    );
    return () => {
      live = false;
    };
  }, [selected, folderKey, reload]);

  const jump = (index: number) =>
    fileRefs.current.get(index)?.scrollIntoView?.({ block: "start" });
  const now = Date.now();
  const commits = listing?.commits ?? [];
  const workingCount =
    detail && selected === "working" && !detail.error
      ? detail.files.length + detail.untracked.length
      : null;
  const budget = withinBudget(detail?.files ?? []);

  return (
    <div
      data-testid="git-panel"
      className="flex h-full min-h-0 flex-col bg-panel text-ink"
    >
      <div className="flex items-center gap-3 border-b border-edge px-3 py-1.5">
        <span className="font-hud text-[10px] text-ink-dim">
          {listing?.branch ?? ""}
        </span>
        <div
          className={`ml-auto ${session ? "" : "opacity-50"}`}
          title={
            session ? "commits since this session started" : "No active session"
          }
          data-testid="git-scope"
          data-disabled={session ? undefined : "1"}
        >
          <Segmented<Scope>
            options={[
              { value: "all", label: "All" },
              { value: "session", label: "This session" },
            ]}
            value={scope}
            onChange={(next) => session && setScope(next)}
          />
        </div>
        <button
          type="button"
          aria-label="Refresh"
          title="Refresh"
          onClick={() => setReload((n) => n + 1)}
          className="cursor-pointer text-[13px] text-ink-dim hover:text-accent"
        >
          ↻
        </button>
      </div>

      {listing?.error ? (
        <p data-testid="git-empty" className="p-4 text-[12px] text-ink-dim">
          {listing.error}
        </p>
      ) : (
        <div className="flex min-h-0 flex-1">
          <div className="flex w-[300px] shrink-0 flex-col overflow-y-auto border-r border-edge">
            {listing?.dirty && (
              <button
                type="button"
                data-testid="git-working"
                aria-current={selected === "working"}
                onClick={() => setSelected("working")}
                className={`flex cursor-pointer items-baseline gap-2 border-b border-edge px-3 py-2 text-left ${selected === "working" ? "border-l-2 border-l-accent bg-accent/[0.08]" : ""}`}
              >
                <span className="text-[10px] text-warm">●</span>
                <span className="text-[12px]">Working changes</span>
                {workingCount !== null && (
                  <span className="ml-auto font-hud text-[10px] text-ink-muted">
                    {workingCount} files
                  </span>
                )}
              </button>
            )}
            {listing && !listing.dirty && (
              <p className="border-b border-edge px-3 py-2 text-[12px] text-ink-dim">
                working tree clean
              </p>
            )}
            {listing && commits.length === 0 && bySession && (
              <p className="px-3 py-2 text-[12px] text-ink-dim">
                no commits in this session
              </p>
            )}
            {commits.map((c) => (
              <button
                type="button"
                key={c.hash}
                data-testid="git-commit"
                aria-current={selected === c.hash}
                onClick={() => setSelected(c.hash)}
                className={`flex cursor-pointer flex-col gap-0.5 px-3 py-2 text-left ${selected === c.hash ? "border-l-2 border-l-accent bg-accent/[0.08]" : ""}`}
              >
                <span
                  className={`truncate text-[12px] ${selected === c.hash ? "text-ink" : "text-ink-muted"}`}
                >
                  {c.subject}
                </span>
                <span className="font-hud text-[10px] text-ink-dim">
                  {c.short} · {relativeTime(c.at, now)}
                  {c.added !== undefined && ` · +${c.added} −${c.removed}`}
                </span>
                {c.branches.length > 0 && (
                  <span
                    data-testid="git-branch-row"
                    className="mt-0.5 flex flex-wrap gap-1"
                  >
                    {c.branches.map((name) => {
                      const current = name === listing?.branch;
                      return (
                        <span
                          key={name}
                          data-testid="git-branch"
                          data-current={current ? "1" : undefined}
                          title={name}
                          className={`max-w-[160px] truncate rounded-[3px] border px-1.5 font-hud text-[10px] ${current ? "border-accent bg-accent/10 text-accent" : "border-edge text-ink-muted"}`}
                        >
                          {name}
                        </span>
                      );
                    })}
                  </span>
                )}
              </button>
            ))}
          </div>

          <div className="flex min-w-0 flex-1 flex-col">
            {detail && (
              <>
                <div className="flex flex-col gap-1.5 border-b border-edge px-3.5 py-2.5">
                  <span className="text-[13px] font-semibold">
                    {detail.subject}
                  </span>
                  <div className="flex flex-wrap gap-1.5 font-hud text-[10px]">
                    {detail.files.map((f, i) => (
                      <button
                        type="button"
                        key={i}
                        data-testid="git-chip"
                        title={filePathOf(f)}
                        onClick={() => jump(i)}
                        className="cursor-pointer rounded-[3px] border border-edge px-1.5 py-px text-ink-muted hover:border-accent hover:text-accent"
                      >
                        {baseName(fileLabelOf(f))} +{f.added} −{f.removed}
                      </button>
                    ))}
                    {detail.untracked.map((p) => (
                      <span
                        key={p}
                        data-testid="git-chip"
                        title={p}
                        className="rounded-[3px] border border-edge px-1.5 py-px text-ink-dim"
                      >
                        {baseName(p)} new
                      </span>
                    ))}
                  </div>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto bg-abyss px-3.5 py-2.5">
                  {detail.error ? (
                    <p className="text-[12px] text-ink-dim">{detail.error}</p>
                  ) : (
                    <>
                      {budget.shown.map(({ file, lines }, i) => (
                        <section
                          key={i}
                          ref={(el) => {
                            if (el) fileRefs.current.set(i, el);
                            else fileRefs.current.delete(i);
                          }}
                          className="mb-3"
                        >
                          <h3 className={`${LBL_DIM} mb-1`}>
                            {fileLabelOf(file)}
                          </h3>
                          {file.binary ? (
                            <p className="text-[12px] text-ink-dim">
                              binary file
                            </p>
                          ) : (
                            <CodeLines diff={lines} />
                          )}
                        </section>
                      ))}
                      {budget.truncated && (
                        <p
                          data-row="truncated"
                          className="text-[12px] text-ink-dim"
                        >
                          diff truncated
                        </p>
                      )}
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
