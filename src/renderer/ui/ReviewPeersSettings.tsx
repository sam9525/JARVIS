import React from "react";

type Company = "claude" | "antigravity" | "codex";
type PeerModels = Awaited<ReturnType<typeof window.jarvis.getPeerModels>>;
type PeerModelEntry = PeerModels[Company];

const COMPANIES: { id: Company; name: string }[] = [
  { id: "claude", name: "Claude" },
  { id: "antigravity", name: "Antigravity" },
  { id: "codex", name: "Codex" },
];

function modelNote(entry: PeerModelEntry | undefined): string | null {
  if (!entry) return null;
  const fallback = entry.list.find((o) => o.id === entry.chosen);
  if (entry.gone) {
    return fallback
      ? `${entry.gone} is gone. Reviews use ${fallback.label} until you pick another.`
      : `${entry.gone} is gone. Pick another model.`;
  }
  // An empty list means the fetch failed or nothing is saved yet, not that the default is missing.
  if (entry.list.length > 0 && !fallback) {
    return `The default ${entry.chosen} is not in the list. Pick a model.`;
  }
  return null;
}

export default function ReviewPeersSettings(): React.JSX.Element {
  const [models, setModels] = React.useState<Partial<PeerModels>>({});
  // a pick shows at once and is dropped if saving it fails
  const [picked, setPicked] = React.useState<Partial<Record<Company, string>>>(
    {},
  );

  React.useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const saved = await window.jarvis.getPeerModels();
        if (alive) setModels(saved);
      } catch {
        // Saved lists are unreadable; per-company refreshes still populate the page.
      }
      if (!alive) return;
      for (const { id } of COMPANIES) {
        window.jarvis
          .refreshPeerModel(id)
          .then((reply) => {
            if (!alive || "error" in reply) return;
            setModels((m) => ({ ...m, [id]: reply }));
            // an empty list is an unknown one, so it cannot rule out a pick
            if (reply.list.length > 0) {
              setPicked((p) => {
                const pick = p[id];
                if (!pick || reply.list.some((o) => o.id === pick)) return p;
                const next = { ...p };
                delete next[id];
                return next;
              });
            }
          })
          .catch(() => undefined);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const choose = (company: Company, model: string): void => {
    setPicked((p) => ({ ...p, [company]: model }));
    const revert = (): void =>
      setPicked((p) => {
        const { [company]: _failed, ...rest } = p;
        return rest;
      });
    window.jarvis
      .setPeerModel(company, model)
      .then((reply) => {
        if (reply.error) revert();
      })
      .catch(revert);
  };

  return (
    <>
      <div className="border-t border-edge py-2 text-ink-muted">
        Review peers
      </div>
      <div className="pb-1.5 pt-0.5 text-[11.5px] text-ink-dim">
        The model each review peer opens on, before the Spec and Plan gates.
      </div>
      {COMPANIES.map(({ id, name }) => {
        const entry = models[id];
        const value = picked[id] ?? entry?.gone ?? entry?.chosen ?? "";
        const list = entry?.list ?? [];
        const options = list.some((o) => o.id === value)
          ? list
          : value
            ? [{ id: value, label: value }, ...list]
            : list;
        const note = picked[id] ? null : modelNote(entry);
        return (
          <div key={id}>
            <label className="flex items-center justify-between gap-2 py-1 text-ink-muted">
              {name}
              <select
                data-testid={`peer-model-${id}`}
                aria-label={`${name} review model`}
                className="max-w-[60%] cursor-pointer truncate rounded-md border border-edge bg-abyss py-1 pl-2 pr-6 text-ink focus:border-accent focus:outline-none"
                value={value}
                onChange={(e) => choose(id, e.target.value)}
              >
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            {/* Always mounted so screen readers announce a note added after refresh. */}
            <div role="status">
              {note && (
                <div
                  data-testid={`peer-model-note-${id}`}
                  className="pb-1 text-[11.5px] text-warm"
                >
                  {note}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </>
  );
}
