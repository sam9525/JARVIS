import React, { useEffect, useMemo, useState } from "react";
import type { AskPrompt } from "../../main/ask-mapper";
import type { ReviewResult, UnreadFile } from "../../shared/review";
import { renderNote } from "../preview/markdown";
import type { ReplyResult } from "../ui/AskPanel";
import { LBL_DIM } from "../ui/hud";
import { inlineHtml } from "../ui/inline-html";
import ReviewAnswer from "./ReviewAnswer";
import ReviewGraph from "./ReviewGraph";
import { reviewHeadline, reviewSubline } from "./review-text";

const NOTE_DEPS = { resolveLink: () => null, loadNote: async () => null };

function baseName(id: string): string {
  const i = id.lastIndexOf("/");
  return i === -1 ? id : id.slice(i + 1);
}

function folderOf(id: string): string {
  const i = id.lastIndexOf("/");
  return i === -1 ? "" : id.slice(0, i);
}

function unreadDetail(u: UnreadFile): string {
  const dir = folderOf(u.id);
  const imported = u.imports.map(baseName).join(", ");
  if (!imported) return dir;
  return dir ? `${dir} · imports ${imported}` : `imports ${imported}`;
}

function hubLine(h: { id: string; unread: number }): string {
  const noun = h.unread === 1 ? "file imports" : "files import";
  return `${baseName(h.id)}: ${h.unread} unread ${noun} it`;
}

export default function ReviewPanel({
  sessionKey,
  onOpenFile,
  gate,
  waiting,
}: {
  sessionKey: string;
  onOpenFile(path: string): void;
  gate?: {
    prompt: AskPrompt;
    onAnswer(writes: string[]): Promise<boolean | ReplyResult>;
  };
  waiting?: boolean;
}): React.ReactElement {
  const [loaded, setLoaded] = useState<{
    key: string;
    result: ReviewResult;
  } | null>(null);
  const [reload, setReload] = useState(0);
  const [rendered, setRendered] = useState({ checks: "", html: "" });

  useEffect(() => {
    let cancelled = false;
    window.jarvis
      .getReview(sessionKey)
      .then((result) => {
        if (!cancelled) setLoaded({ key: sessionKey, result });
      })
      .catch((err) => {
        if (!cancelled) {
          setLoaded({
            key: sessionKey,
            result: {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            },
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [sessionKey, reload]);

  // Subscribe before fetching so a push that lands first is not overwritten by an older snapshot.
  useEffect(() => {
    let pushed = false;
    let lastManualTs: number | null = null;
    const off = window.jarvis.onPipelines((list) => {
      pushed = true;
      const row = list.find((p) => p.sessionKey === sessionKey);
      if (!row || row.step !== "manual-check") return;
      if (row.ts === lastManualTs) return;
      lastManualTs = row.ts;
      setReload((n) => n + 1);
    });
    window.jarvis
      .getPipelines()
      .then((list) => {
        if (pushed) return;
        const row = list.find((p) => p.sessionKey === sessionKey);
        lastManualTs = row?.step === "manual-check" ? row.ts : null;
      })
      .catch(console.error);
    return off;
  }, [sessionKey]);

  const result = loaded?.key === sessionKey ? loaded.result : null;
  const review = result?.ok ? result.review : null;
  const checks = review?.checks ?? "";
  const gateQuestion = gate?.prompt.questions[0]?.question ?? "";

  useEffect(() => {
    if (gate || !checks.trim()) return;
    let cancelled = false;
    renderNote(checks, NOTE_DEPS)
      .then((html) => {
        if (!cancelled) setRendered({ checks, html });
      })
      .catch(console.error);
    return () => {
      cancelled = true;
    };
  }, [gate, checks]);

  const gateChecksHtml = useMemo(
    () => (gate && gateQuestion.trim() ? inlineHtml(gateQuestion) : ""),
    [gate, gateQuestion],
  );

  const deleted = useMemo(
    () =>
      new Set(
        review
          ? review.changed
              .filter((c) => c.status === "deleted")
              .map((c) => c.id)
          : [],
      ),
    [review],
  );

  const checksHtml = gate
    ? gateChecksHtml
    : rendered.checks === checks
      ? rendered.html
      : "";
  const hasChecks = gate
    ? Boolean(gateQuestion.trim())
    : Boolean(checks.trim());

  const checksSection = (
    <section className="px-3 py-3">
      <h3 className={`${LBL_DIM} mb-2`}>Check by hand</h3>
      {hasChecks ? (
        <div
          className="preview-body text-[12.5px] leading-relaxed text-ink"
          dangerouslySetInnerHTML={{ __html: checksHtml }}
        />
      ) : (
        <p className="text-[12px] text-ink-muted">No checks were listed.</p>
      )}
    </section>
  );

  const footer = gate ? (
    <ReviewAnswer
      key={`${gate.prompt.sessionKey}:${gate.prompt.ts}`}
      prompt={gate.prompt}
      onAnswer={gate.onAnswer}
    />
  ) : (
    <div className="border-t border-edge px-4 py-3 text-[12px] text-ink-muted">
      {waiting ? "Waits for the open question" : "Answer in the terminal"}
    </div>
  );

  if (!result) {
    return (
      <div className="flex h-full min-h-0 flex-col bg-panel text-ink">
        {gate ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <div className="p-4 text-[12.5px] text-ink-muted">Loading…</div>
            {checksSection}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 items-center justify-center p-4 text-[12.5px] text-ink-muted">
            Loading…
          </div>
        )}
        {footer}
      </div>
    );
  }

  if (!result.ok) {
    return (
      <div className="flex h-full min-h-0 flex-col bg-panel text-ink">
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <div className="p-4 text-[12.5px] text-ink-muted">{result.error}</div>
          {gate && checksSection}
        </div>
        {footer}
      </div>
    );
  }

  const r = result.review;
  const hasGraph = r.changed.length > 0 || r.unread.length > 0;
  const visibleHubs = r.hubs.filter((h) => h.unread > 0);
  const subline = reviewSubline(r);
  const folder = r.folder.replace(/\/+$/, "");

  const openId = (id: string) => {
    if (deleted.has(id)) return;
    onOpenFile(`${folder}/${id}`);
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-panel text-ink">
      <div className="border-b border-edge px-4 py-3">
        <h2 className="text-[17px] leading-snug font-semibold text-ink">
          {reviewHeadline(r)}
        </h2>
        {subline && (
          <p className="mt-0.5 text-[12px] text-ink-muted">{subline}</p>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-wrap overflow-y-auto">
        {hasGraph && <ReviewGraph review={r} onOpen={openId} />}
        <div
          className={
            hasGraph
              ? "flex max-h-full max-w-full shrink-0 grow basis-[340px] flex-col overflow-y-auto border-l border-edge"
              : "flex flex-1 flex-col overflow-y-auto"
          }
        >
          {(r.unread.length > 0 || visibleHubs.length > 0) && (
            <section>
              <h3 className={`${LBL_DIM} border-b border-edge px-3 py-2`}>
                Not read
              </h3>
              <div className="flex flex-col">
                {r.unread.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    title={u.id}
                    onClick={() => openId(u.id)}
                    className="flex w-full cursor-pointer flex-col border-b border-edge px-3 py-2 text-left transition-colors hover:bg-accent/5 focus:border-accent focus:outline-none"
                  >
                    <span className="truncate text-[12.5px] text-ink">
                      {baseName(u.id)}
                    </span>
                    <span className="truncate text-[11.5px] text-ink-muted">
                      {unreadDetail(u)}
                    </span>
                  </button>
                ))}
                {visibleHubs.map((h) => (
                  <div
                    key={h.id}
                    title={h.id}
                    className="truncate border-b border-edge px-3 py-2 text-[11.5px] text-ink-muted"
                  >
                    {hubLine(h)}
                  </div>
                ))}
              </div>
            </section>
          )}

          {checksSection}
        </div>
      </div>

      {footer}
    </div>
  );
}
