import { describe, expect, it } from "vitest";
import { parseTodos } from "../../src/main/todos";
import { parseChartInput } from "../../src/main/chart-input";

const SAMPLE_TODOS = parseTodos(
  [
    "- [ ] Fix the ring snap on resize @JARVIS 2026-12-01",
    "- [ ] Add ring snap sound @JARVIS 2026-12-02",
    "- [ ] Polish settings panel layout @JARVIS 2026-12-03",
  ].join("\n"),
).todos;

describe("parseChartInput", () => {
  it("resolves task prefixes and link titles to full texts and sets group", () => {
    const result = parseChartInput(
      {
        groups: [
          {
            label: "ring",
            reason: "Both touch the ring geometry",
            tasks: [
              { task: "fix the ring", title: "Ring snap", size: "mid" },
              { task: "Add ring snap", title: "Snap sound", size: "low" },
            ],
          },
          {
            label: "settings",
            reason: "Independent UI layout",
            tasks: [
              {
                task: "Polish settings",
                title: "Settings layout",
                size: "hard",
              },
            ],
          },
        ],
        links: [
          {
            from: "Ring snap",
            to: "Settings layout",
            kind: "waits",
            why: "Settings previews the new ring snap",
          },
        ],
      },
      SAMPLE_TODOS,
    );

    expect(result).toEqual({
      ok: true,
      chart: {
        groups: [
          { label: "ring", reason: "Both touch the ring geometry" },
          { label: "settings", reason: "Independent UI layout" },
        ],
        tasks: [
          {
            text: "Fix the ring snap on resize",
            title: "Ring snap",
            size: "mid",
            group: "ring",
          },
          {
            text: "Add ring snap sound",
            title: "Snap sound",
            size: "low",
            group: "ring",
          },
          {
            text: "Polish settings panel layout",
            title: "Settings layout",
            size: "hard",
            group: "settings",
          },
        ],
        links: [
          {
            from: "Fix the ring snap on resize",
            to: "Polish settings panel layout",
            kind: "waits",
            why: "Settings previews the new ring snap",
          },
        ],
      },
    });
  });

  it("defaults missing links to an empty list", () => {
    const result = parseChartInput(
      {
        groups: [
          {
            label: "ring",
            reason: "Ring fixes",
            tasks: [{ task: "Fix the ring", title: "Ring snap", size: "low" }],
          },
        ],
      },
      SAMPLE_TODOS,
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.chart.links).toEqual([]);
    }
  });

  it("refuses malformed roots, groups, and links without throwing", () => {
    for (const bad of [
      null,
      "x",
      { groups: [null] },
      { groups: [{ label: "a", reason: "b", tasks: "c" }] },
    ]) {
      const r = parseChartInput(bad, SAMPLE_TODOS);
      expect(r.ok).toBe(false);
    }
  });

  it("refuses invalid groups and links fields", () => {
    expect(parseChartInput({ groups: [] }, SAMPLE_TODOS)).toEqual({
      ok: false,
      error: "groups must be a list with at least one group",
    });
    expect(parseChartInput({ groups: "nope" }, SAMPLE_TODOS)).toEqual({
      ok: false,
      error: "groups must be a list with at least one group",
    });
    expect(
      parseChartInput(
        {
          groups: [
            {
              label: "ring",
              reason: "Ring fixes",
              tasks: [
                { task: "Fix the ring", title: "Ring snap", size: "low" },
              ],
            },
          ],
          links: "not-a-list",
        },
        SAMPLE_TODOS,
      ),
    ).toEqual({
      ok: false,
      error: "links must be a list",
    });
  });

  it("refuses bad labels, duplicate labels, empty groups, and bad reasons", () => {
    expect(
      parseChartInput(
        {
          groups: [
            {
              label: "two words",
              reason: "ok",
              tasks: [
                { task: "Fix the ring", title: "Ring snap", size: "low" },
              ],
            },
          ],
        },
        SAMPLE_TODOS,
      ),
    ).toEqual({
      ok: false,
      error:
        'label "two words" must be one word of letters, digits and hyphens, at most 20 characters',
    });

    const longLabel = "a".repeat(21);
    expect(
      parseChartInput(
        {
          groups: [
            {
              label: longLabel,
              reason: "ok",
              tasks: [
                { task: "Fix the ring", title: "Ring snap", size: "low" },
              ],
            },
          ],
        },
        SAMPLE_TODOS,
      ),
    ).toEqual({
      ok: false,
      error: `label "${longLabel}" must be one word of letters, digits and hyphens, at most 20 characters`,
    });

    expect(
      parseChartInput(
        {
          groups: [
            {
              label: "ring",
              reason: "first",
              tasks: [
                { task: "Fix the ring", title: "Ring snap", size: "low" },
              ],
            },
            {
              label: "Ring",
              reason: "second",
              tasks: [{ task: "Add ring", title: "Snap sound", size: "low" }],
            },
          ],
        },
        SAMPLE_TODOS,
      ),
    ).toEqual({
      ok: false,
      error: 'label "ring" is used twice',
    });

    expect(
      parseChartInput(
        {
          groups: [{ label: "ring", reason: "empty", tasks: [] }],
        },
        SAMPLE_TODOS,
      ),
    ).toEqual({
      ok: false,
      error: 'group "ring" has no tasks',
    });

    expect(
      parseChartInput(
        {
          groups: [
            {
              label: "ring",
              reason: "   ",
              tasks: [
                { task: "Fix the ring", title: "Ring snap", size: "low" },
              ],
            },
          ],
        },
        SAMPLE_TODOS,
      ),
    ).toEqual({
      ok: false,
      error: 'the reason of "ring" must be 1 to 160 characters',
    });

    expect(
      parseChartInput(
        {
          groups: [
            {
              label: "ring",
              reason: "r".repeat(161),
              tasks: [
                { task: "Fix the ring", title: "Ring snap", size: "low" },
              ],
            },
          ],
        },
        SAMPLE_TODOS,
      ),
    ).toEqual({
      ok: false,
      error: 'the reason of "ring" must be 1 to 160 characters',
    });
  });

  it("refuses bad titles, duplicate titles, bad sizes, and duplicate tasks", () => {
    expect(
      parseChartInput(
        {
          groups: [
            {
              label: "ring",
              reason: "ok",
              tasks: [{ task: "Fix the ring", title: "", size: "low" }],
            },
          ],
        },
        SAMPLE_TODOS,
      ),
    ).toEqual({
      ok: false,
      error: "a title must be 1 to 60 characters",
    });

    expect(
      parseChartInput(
        {
          groups: [
            {
              label: "ring",
              reason: "ok",
              tasks: [
                { task: "Fix the ring", title: "t".repeat(61), size: "low" },
              ],
            },
          ],
        },
        SAMPLE_TODOS,
      ),
    ).toEqual({
      ok: false,
      error: "a title must be 1 to 60 characters",
    });

    expect(
      parseChartInput(
        {
          groups: [
            {
              label: "ring",
              reason: "ok",
              tasks: [{ task: "Fix the ring", title: "a*b", size: "low" }],
            },
          ],
        },
        SAMPLE_TODOS,
      ),
    ).toEqual({
      ok: false,
      error: "a title cannot contain *",
    });

    expect(
      parseChartInput(
        {
          groups: [
            {
              label: "ring",
              reason: "ok",
              tasks: [
                { task: "Fix the ring", title: "Ring snap", size: "low" },
                { task: "Add ring", title: "Ring snap", size: "low" },
              ],
            },
          ],
        },
        SAMPLE_TODOS,
      ),
    ).toEqual({
      ok: false,
      error: 'title "Ring snap" is used twice',
    });

    expect(
      parseChartInput(
        {
          groups: [
            {
              label: "ring",
              reason: "ok",
              tasks: [
                { task: "Fix the ring", title: "Ring snap", size: "huge" },
              ],
            },
          ],
        },
        SAMPLE_TODOS,
      ),
    ).toEqual({
      ok: false,
      error: 'size of "Ring snap" must be low, mid or hard',
    });

    expect(
      parseChartInput(
        {
          groups: [
            {
              label: "ring",
              reason: "first",
              tasks: [{ task: "Fix the ring", title: "A", size: "low" }],
            },
            {
              label: "other",
              reason: "second",
              tasks: [{ task: "fix the ring snap", title: "B", size: "mid" }],
            },
          ],
        },
        SAMPLE_TODOS,
      ),
    ).toEqual({
      ok: false,
      error: 'task "Fix the ring snap on resize" is named twice',
    });
  });

  it("refuses bad links, self-links, bad why, and reversed waits links", () => {
    const baseGroups = [
      {
        label: "ring",
        reason: "Ring",
        tasks: [
          { task: "Fix the ring", title: "A", size: "low" },
          { task: "Add ring", title: "B", size: "mid" },
        ],
      },
      {
        label: "settings",
        reason: "Settings",
        tasks: [{ task: "Polish settings", title: "C", size: "hard" }],
      },
    ];

    expect(
      parseChartInput(
        {
          groups: baseGroups,
          links: [{ from: "X", to: "A", kind: "waits", why: "reason" }],
        },
        SAMPLE_TODOS,
      ),
    ).toEqual({
      ok: false,
      error: 'no task in this call has the title "X"',
    });

    expect(
      parseChartInput(
        {
          groups: [
            {
              label: "ring",
              reason: "Ring",
              tasks: [
                { task: "Fix the ring", title: "Ring snap", size: "low" },
              ],
            },
          ],
          links: [
            { from: "Ring snap", to: "Ring snap", kind: "waits", why: "self" },
          ],
        },
        SAMPLE_TODOS,
      ),
    ).toEqual({
      ok: false,
      error: '"Ring snap" is linked to itself',
    });

    expect(
      parseChartInput(
        {
          groups: baseGroups,
          links: [{ from: "A", to: "C", kind: "other", why: "reason" }],
        },
        SAMPLE_TODOS,
      ),
    ).toEqual({
      ok: false,
      error: "link kind must be same-code or waits",
    });

    expect(
      parseChartInput(
        {
          groups: baseGroups,
          links: [{ from: "A", to: "C", kind: "waits", why: "" }],
        },
        SAMPLE_TODOS,
      ),
    ).toEqual({
      ok: false,
      error: "the why of a link must be 1 to 160 characters",
    });

    expect(
      parseChartInput(
        {
          groups: baseGroups,
          links: [{ from: "A", to: "C", kind: "waits", why: "w".repeat(161) }],
        },
        SAMPLE_TODOS,
      ),
    ).toEqual({
      ok: false,
      error: "the why of a link must be 1 to 160 characters",
    });

    // Across two groups: A (group 1) waits for C (group 2)
    expect(
      parseChartInput(
        {
          groups: baseGroups,
          links: [{ from: "C", to: "A", kind: "waits", why: "wrong order" }],
        },
        SAMPLE_TODOS,
      ),
    ).toEqual({
      ok: false,
      error: '"A" waits for "C", so it must come after it',
    });

    // Within one group: A (first in group) waits for B (second in group)
    expect(
      parseChartInput(
        {
          groups: baseGroups,
          links: [{ from: "B", to: "A", kind: "waits", why: "wrong order" }],
        },
        SAMPLE_TODOS,
      ),
    ).toEqual({
      ok: false,
      error: '"A" waits for "B", so it must come after it',
    });
  });
});
