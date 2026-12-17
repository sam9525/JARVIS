import React from "react";

type Company = "claude" | "antigravity" | "codex";
type PeerModels = Awaited<ReturnType<typeof window.jarvis.getPeerModels>>;

const COMPANIES: { id: Company; name: string }[] = [
  { id: "claude", name: "Claude" },
  { id: "antigravity", name: "Antigravity" },
  { id: "codex", name: "Codex" },
];

export default function ReviewPeersSettings(): React.JSX.Element {
  const [models, setModels] = React.useState<PeerModels | null>(null);
  // a pick shows at once and is dropped if saving it fails
  const [picked, setPicked] = React.useState<Partial<Record<Company, string>>>(
    {},
  );

  React.useEffect(() => {
    let alive = true;
    window.jarvis
      .getPeerModels()
      .then((m) => {
        if (alive) setModels(m);
      })
      .catch(() => undefined);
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
        const entry = models?.[id];
        const value = picked[id] ?? entry?.chosen ?? "";
        const list = entry?.list ?? [];
        const options = list.some((o) => o.id === value)
          ? list
          : value
            ? [{ id: value, label: value }, ...list]
            : list;
        return (
          <label
            key={id}
            className="flex items-center justify-between gap-2 py-1 text-ink-muted"
          >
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
        );
      })}
    </>
  );
}
