import { describe, expect, it } from "vitest";
import { parseProposalChart } from "../../src/main/proposal-chart";
import { parseTodos } from "../../src/main/todos";

const tasks = parseTodos(
  "- [ ] Fix ring @JARVIS 2026-12-01\n- [ ] Add sound @JARVIS 2026-12-01\n",
).todos;

const sized = { title: "Ring", size: "mid" };
const link = { task: "fix ri", kind: "waits", direction: "after", why: "base" };

const parse = (raw: Record<string, unknown>) => parseProposalChart(raw, tasks);
const refusal = (error: string) => ({ ok: false, error });

describe("parseProposalChart", () => {
  it("needs a title", () => {
    for (const raw of [{}, { size: "low" }, { title: "  " }])
      expect(parse(raw)).toEqual(
        refusal("give a short title of 1 to 60 characters"),
      );
  });

  it("gives a chart with empty links from title and size", () => {
    expect(parse({ title: "  Ring \n fix ", size: "hard" })).toEqual({
      ok: true,
      title: "Ring fix",
      chart: { title: "Ring fix", size: "hard", links: [] },
    });
  });

  it("gives the title alone without a size", () => {
    expect(parse({ title: " Ring " })).toEqual({ ok: true, title: "Ring" });
  });

  it("needs a size for links", () => {
    expect(parse({ title: "Ring", links: [link] })).toEqual(
      refusal("links need a size"),
    );
  });

  it("limits the title and the size", () => {
    expect(parse({ ...sized, title: "x".repeat(61) })).toEqual(
      refusal("a title must be 1 to 60 characters"),
    );
    expect(parse({ ...sized, title: "a*b" })).toEqual(
      refusal("a title cannot contain *"),
    );
    expect(parse({ ...sized, size: "big" })).toEqual(
      refusal('size of "Ring" must be low, mid or hard'),
    );
  });

  it("stores the matched task text and the direction of a waits link", () => {
    expect(parse({ ...sized, links: [link] })).toEqual({
      ok: true,
      title: "Ring",
      chart: {
        title: "Ring",
        size: "mid",
        links: [
          {
            text: "Fix ring",
            kind: "waits",
            direction: "after",
            why: "base",
          },
        ],
      },
    });
  });

  it("stores no direction for a same-code link", () => {
    const result = parse({
      ...sized,
      links: [{ ...link, kind: "same-code" }],
    });
    expect(result).toMatchObject({
      ok: true,
      title: "Ring",
      chart: { links: [{ kind: "same-code", direction: null }] },
    });
  });

  it("refuses a bad link by name", () => {
    const withLink = (value: unknown) => parse({ ...sized, links: [value] });
    expect(parse({ ...sized, links: "Fix ring" })).toEqual(
      refusal("links must be a list"),
    );
    expect(withLink("Fix ring")).toEqual(
      refusal("each link must be an object"),
    );
    expect(withLink({ ...link, kind: "blocks" })).toEqual(
      refusal("link kind must be same-code or waits"),
    );
    expect(withLink({ ...link, direction: undefined })).toEqual(
      refusal("a waits link needs direction after or before"),
    );
    expect(withLink({ ...link, why: "x".repeat(161) })).toEqual(
      refusal("the why of a link must be 1 to 160 characters"),
    );
    expect(withLink({ ...link, task: "Paint" })).toEqual(
      refusal(
        'no open task starts with "Paint"; if the line was rewritten, use its title',
      ),
    );
  });
});
