// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import GraphSettingsPanel from "../../src/renderer/ui/GraphSettingsPanel";
import { defaultSettings } from "../../src/shared/types";
import type { Settings } from "../../src/shared/types";

// this suite mounts GraphSettingsPanel for real: Task 5 gives it useState
// calls that only run inside React's render loop, so a bare function call
// (no fiber, no dispatcher) throws. useMicDevices still needs a mock — jsdom
// has no navigator.mediaDevices for it to call.
const useMicDevices = vi.hoisted(() => vi.fn(() => []));
vi.mock("../../src/renderer/voice/use-mic-devices", () => ({
  useMicDevices,
}));

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// the cloud-voice section calls these on mount; stub them as vi.fn()s so
// individual tests can control what the "account" returns
const ttsVoices = vi.fn();
const ttsModels = vi.fn();
const listHeadModels = vi.fn();
const pickHeadModel = vi.fn();
const getNotesDir = vi.fn();
const pickNotesDir = vi.fn();
const clearNotesDir = vi.fn();
(globalThis as any).window.jarvis = {
  ttsVoices,
  ttsModels,
  listHeadModels,
  pickHeadModel,
  getNotesDir,
  pickNotesDir,
  clearNotesDir,
  getPeerModels: () => new Promise(() => undefined),
  refreshPeerModel: () => new Promise(() => undefined),
  setPeerModel: vi.fn(),
};

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  useMicDevices.mockClear();
  ttsVoices.mockReset().mockResolvedValue([]);
  ttsModels.mockReset().mockResolvedValue([]);
  listHeadModels.mockReset().mockResolvedValue([]);
  pickHeadModel.mockReset().mockResolvedValue({});
  getNotesDir.mockReset().mockResolvedValue(null);
  pickNotesDir.mockReset().mockResolvedValue(null);
  clearNotesDir.mockReset().mockResolvedValue(null);
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
  });
});
afterEach(async () => {
  try {
    await flush();
    act(() => root.unmount());
    container.remove();
  } finally {
    vi.unstubAllEnvs();
  }
});

// lets pending .then()/.catch() microtasks from the panel's effects settle
// and their state updates commit before the test inspects the DOM
async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

type MountProps = Partial<{
  settings: Settings;
  activeId: string | null;
  search: string;
  onSearchChange: (s: string) => void;
  onSettingsChange: (s: Settings) => void;
  onHandControl: (on: boolean) => void;
  onVoiceControl: (on: boolean) => void;
  onResetHighlights: () => void;
  showSections: boolean;
  rigKind?: import("../../src/renderer/voice/head-rig").RigKind | null;
  mouthOn?: boolean;
  headError?: string | null;
  headColoured?: boolean | null;
  onPickMouth?: () => void;
}>;

function mount(props: MountProps = {}) {
  act(() => {
    root.render(
      <GraphSettingsPanel
        settings={props.settings ?? defaultSettings()}
        activeId={props.activeId ?? "ws1"}
        search={props.search ?? "abc"}
        onSearchChange={props.onSearchChange ?? (() => undefined)}
        onSettingsChange={props.onSettingsChange ?? (() => undefined)}
        onHandControl={props.onHandControl ?? (() => undefined)}
        onVoiceControl={props.onVoiceControl ?? (() => undefined)}
        onResetHighlights={props.onResetHighlights ?? (() => undefined)}
        showSections={props.showSections ?? true}
        rigKind={props.rigKind}
        mouthOn={props.mouthOn}
        headError={props.headError}
        headColoured={props.headColoured}
        onPickMouth={props.onPickMouth}
      />,
    );
  });
  return container;
}

function render(
  overrides: Partial<Settings> = {},
  rigKind?: import("../../src/renderer/voice/head-rig").RigKind | null,
  headError?: string | null,
  headColoured?: boolean | null,
  // App decides this now, so the panel's own tests state it rather than
  // deriving it a second way from the settings.
  mouthOn?: boolean,
) {
  const calls: {
    settings: Settings[];
    search: string[];
    resets: number;
  } = {
    settings: [],
    search: [],
    resets: 0,
  };
  mount({
    settings: { ...defaultSettings(), ...overrides },
    onSearchChange: (s) => calls.search.push(s),
    onSettingsChange: (s) => calls.settings.push(s),
    onResetHighlights: () => {
      calls.resets++;
    },
    rigKind,
    mouthOn,
    headError,
    headColoured,
  });
  return { container, calls };
}

// find a top-level <details> section by its summary text (a prefix match,
// since Display/Forces summaries append "(2D)"/"(3D)")
function detailsSection(scope: Element, label: string): HTMLDetailsElement {
  const found = Array.from(scope.querySelectorAll("details")).find((d) =>
    d.querySelector("summary")?.textContent?.trim().startsWith(label),
  );
  if (!found) throw new Error(`no <details> section labeled "${label}"`);
  return found as HTMLDetailsElement;
}

// sliders render from a spec array, so find them by their visible label
// text rather than by position within the section
function sliderInputs(section: Element): HTMLInputElement[] {
  return Array.from(
    section.querySelectorAll('label > input[type="range"]'),
  ) as HTMLInputElement[];
}

function sliderLabels(section: Element): string[] {
  return sliderInputs(section).map((input) =>
    input.parentElement!.textContent!.trim(),
  );
}

function sliderByLabel(section: Element, label: string): HTMLInputElement {
  const found = sliderInputs(section).find(
    (input) => input.parentElement!.textContent!.trim() === label,
  );
  if (!found) throw new Error(`no slider labeled "${label}"`);
  return found;
}

// React tracks the DOM value/checked property it last saw, so writing the
// property directly (without going through the prototype's own setter) is
// invisible to it and no event fires. Bypass that tracker the way every
// DOM-testing helper does: call the native setter, then dispatch the event.
const nativeValueSetter = Object.getOwnPropertyDescriptor(
  HTMLInputElement.prototype,
  "value",
)!.set!;

function changeRange(input: HTMLInputElement, value: number) {
  act(() => {
    nativeValueSetter.call(input, String(value));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

// force the checkbox to the opposite of the target state, then click it —
// a real click() toggles `.checked` and fires the native events React's
// checkbox handling listens for, so the result lands on `checked` regardless
// of which state the box started in
function setChecked(checkbox: HTMLInputElement, checked: boolean) {
  act(() => {
    checkbox.checked = !checked;
    checkbox.click();
  });
}

// the panel is two pages; everything hand/voice/head lives behind the
// "Senses" tab, so a test that wants those must switch first
function senses(scope: Element = container) {
  const tab = Array.from(scope.querySelectorAll("button")).find(
    (b) => b.textContent === "Senses",
  ) as HTMLButtonElement;
  act(() => tab.click());
  return scope;
}

describe("GraphSettingsPanel", () => {
  it("puts hand, voice and head behind the Senses tab", async () => {
    render();
    expect(
      container.querySelector('[data-testid="voice-control-setting"]'),
    ).toBeNull();
    senses();
    await flush();
    // [header, hand control, voice control, terminal key, terminal key buttons, to-do key, to-do key buttons, max tabs, microphone, no-devices hint,
    //  head model, head upload, daily notes, daily notes actions, review peers (heading, hint, 3 selects), codex sandbox (row, hint),
    //  colour head, mouth moves, pick mouth, cloud voice]
    expect(container.firstElementChild!.children).toHaveLength(25);
    expect(
      container.querySelector('[data-testid="voice-control-setting"]'),
    ).not.toBeNull();
    expect(detailsSection(container, "Cloud voice")).toBeTruthy();
  });

  it("renders header + the four graph sections, Forces collapsed by default", async () => {
    render();
    await flush();
    const panel = container.firstElementChild!;
    // [header, Filters, Groups, Display, Forces] — the senses page is behind
    // its own tab
    expect(panel.children).toHaveLength(5);
    const forces = detailsSection(container, "Forces");
    expect(forces.tagName).toBe("DETAILS");
    expect(forces.open).toBe(false); // collapsed by default
    expect(detailsSection(container, "Filters").open).toBe(true);
  });

  it("reset restores defaults but keeps dimensions, groups, hand control, mic and cloud voice choices", async () => {
    const groups = { ws1: [{ query: "tech/", color: "#aa00ff" }] };
    const { container, calls } = render({
      showTags: false,
      dimensions: "3d",
      groups,
      handControl: true,
      micDeviceId: "mic-1",
      ttsVoiceId: "voice-1",
      ttsModelId: "model-1",
    });
    await flush();
    const resetBtn = container.querySelector(
      'button[title="Restore defaults"]',
    ) as HTMLButtonElement;
    // handControl survives: this path can't stop the camera, so resetting it
    // would leave the webcam live behind an unticked box. mic/voice/model are
    // device and account choices, not graph tuning, so they survive too.
    act(() => resetBtn.click());
    expect(calls.settings[0]).toEqual({
      ...defaultSettings(),
      dimensions: "3d",
      groups,
      handControl: true,
      micDeviceId: "mic-1",
      ttsVoiceId: "voice-1",
      ttsModelId: "model-1",
    });
    expect(calls.search[0]).toBe("");
    expect(calls.resets).toBe(1);
  });

  it("new group gets a random hex color and empty query", async () => {
    const { container, calls } = render();
    await flush();
    const groupsSection = detailsSection(container, "Groups");
    const newGroupBtn = Array.from(
      groupsSection.querySelectorAll("button"),
    ).find((b) => b.textContent === "New group") as HTMLButtonElement;
    act(() => newGroupBtn.click());
    expect(calls.settings[0].groups.ws1).toHaveLength(1);
    expect(calls.settings[0].groups.ws1[0].query).toBe("");
    expect(calls.settings[0].groups.ws1[0].color).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("3D toggle switches dimensions", async () => {
    const { container, calls } = render();
    await flush();
    const display = detailsSection(container, "Display");
    const label = Array.from(display.querySelectorAll("label")).find(
      (l) => l.textContent?.trim() === "3D",
    ) as HTMLLabelElement;
    const input = label.querySelector(
      'input[type="checkbox"]',
    ) as HTMLInputElement;
    setChecked(input, true);
    expect(calls.settings[0].dimensions).toBe("3d");
  });

  it("display sliders edit the active view only", async () => {
    const { container, calls } = render({ dimensions: "3d" });
    await flush();
    const display = detailsSection(container, "Display");
    changeRange(sliderByLabel(display, "Node size"), 2.5);
    expect(calls.settings[0].views["3d"].display.nodeSize).toBe(2.5);
    expect(calls.settings[0].views["2d"].display.nodeSize).toBe(1); // untouched
  });

  it("focus slider follows the active dimension and edits only that view", async () => {
    // 2D: labelled "Focus zoom", and the 3D-only knobs stay out
    const twoD = render({ dimensions: "2d" });
    await flush();
    const twoDDisplay = detailsSection(twoD.container, "Display");
    const twoDLabels = sliderLabels(twoDDisplay);
    expect(twoDLabels).toContain("Focus zoom");
    expect(twoDLabels).not.toContain("Focus distance");
    expect(twoDLabels).not.toContain("Halo opacity");
    changeRange(sliderByLabel(twoDDisplay, "Focus zoom"), 4);
    expect(twoD.calls.settings[0].views["2d"].display.focusZoom).toBe(4);
    expect(twoD.calls.settings[0].views["3d"].display.focusZoom).toBe(180);

    // 3D: label "Focus distance", plus the halo/opacity knobs
    const threeD = render({ dimensions: "3d" });
    await flush();
    const threeDDisplay = detailsSection(threeD.container, "Display");
    const threeDLabels = sliderLabels(threeDDisplay);
    expect(threeDLabels).toContain("Focus distance");
    expect(threeDLabels).not.toContain("Focus zoom");
    expect(threeDLabels).toContain("Halo opacity");
    changeRange(sliderByLabel(threeDDisplay, "Focus distance"), 200);
    expect(threeD.calls.settings[0].views["3d"].display.focusZoom).toBe(200);
    expect(threeD.calls.settings[0].views["2d"].display.focusZoom).toBe(6.8);
  });

  it("reports a voice control change", async () => {
    let got: boolean | null = null;
    mount({
      settings: defaultSettings(),
      search: "",
      onVoiceControl: (on) => {
        got = on;
      },
    });
    senses();
    await flush();
    const input = senses().querySelector(
      '[data-testid="voice-control-setting"]',
    ) as HTMLInputElement;
    setChecked(input, true);
    expect(got).toBe(true);
  });

  it("reset keeps voice control, since that path cannot stop the mic", async () => {
    const { container, calls } = render({ voiceControl: true });
    await flush();
    // click the reset button the same way the hand-control reset test does
    const resetBtn = container.querySelector(
      'button[title="Restore defaults"]',
    ) as HTMLButtonElement;
    act(() => resetBtn.click());
    expect(calls.settings[0].voiceControl).toBe(true);
  });

  it("populates the voice and model dropdowns from the account, not a hardcoded list", async () => {
    ttsVoices.mockResolvedValue([
      { id: "v2", name: "My Clone", mine: true },
      { id: "v1", name: "Rachel", mine: false },
    ]);
    ttsModels.mockResolvedValue([{ id: "m1", name: "Eleven Turbo v2.5" }]);
    const c = mount();
    await flush();
    const section = detailsSection(senses(c), "Cloud voice");
    expect(section.querySelector('[data-testid="tts-key-input"]')).toBeNull();
    const voiceSelect = section.querySelector(
      '[data-testid="tts-voice-setting"]',
    ) as HTMLSelectElement;
    const modelSelect = section.querySelector(
      '[data-testid="tts-model-setting"]',
    ) as HTMLSelectElement;
    expect(Array.from(voiceSelect.options).map((o) => o.textContent)).toEqual([
      "None — use the local voice",
      "My Clone",
      "Rachel",
    ]);
    // the account's own voices sit in their own titled group, above the
    // premade ones
    expect(
      Array.from(voiceSelect.querySelectorAll("optgroup")).map((g) => [
        g.label,
        Array.from(g.querySelectorAll("option")).map((o) => o.textContent),
      ]),
    ).toEqual([
      ["My voices", ["My Clone"]],
      ["ElevenLabs & library", ["Rachel"]],
    ]);
    expect(Array.from(modelSelect.options).map((o) => o.textContent)).toEqual([
      "Eleven Turbo v2.5",
    ]);
  });

  const sandboxButton = (label: string) =>
    Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        '[data-testid="codex-sandbox-setting"] button',
      ),
    ).find((b) => b.textContent === label)!;

  it("shows and changes the Codex sandbox", async () => {
    const { calls } = render();
    senses();
    await flush();
    expect(sandboxButton("Full access").dataset.on).toBe("1");
    act(() => sandboxButton("Workspace only").click());
    expect(calls.settings.at(-1)?.codexSandbox).toBe("workspace");
  });

  it("shows a saved workspace-only sandbox and clears it on Full access", async () => {
    const { calls } = render({ codexSandbox: "workspace" });
    senses();
    await flush();
    expect(sandboxButton("Workspace only").dataset.on).toBe("1");
    act(() => sandboxButton("Full access").click());
    expect(calls.settings).toHaveLength(1);
    expect(calls.settings[0].codexSandbox).toBeUndefined();
  });

  it("keeps the Codex sandbox on Restore defaults", () => {
    const { calls } = render({ codexSandbox: "workspace" });
    act(() =>
      container
        .querySelector<HTMLButtonElement>('button[title="Restore defaults"]')!
        .click(),
    );
    expect(calls.settings.at(-1)?.codexSandbox).toBe("workspace");
  });
});

describe("head model", () => {
  const select = (c: Element) =>
    c.querySelector('[data-testid="head-model-setting"]') as HTMLSelectElement;

  it("offers the built-in helmet and every uploaded model", async () => {
    listHeadModels.mockResolvedValue(["a.glb", "b.glb"]);
    const { container: c } = render();
    senses();
    await flush();
    expect(Array.from(select(c).options).map((o) => o.textContent)).toEqual([
      "Built-in helmet",
      "a",
      "b",
    ]);
  });

  it("keeps the saved name selectable before the list arrives", async () => {
    const { container: c } = render({ headModel: "saved.glb" });
    senses();
    // no flush yet: the list is still in flight
    expect(select(c).value).toBe("saved.glb");
    await flush();
  });

  it("clears the setting when the built-in is chosen", async () => {
    const { container: c, calls } = render({ headModel: "a.glb" });
    senses();
    await flush();
    act(() => {
      select(c).value = "";
      select(c).dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(calls.settings.at(-1)?.headModel).toBeUndefined();
  });

  it("selects an uploaded model and refreshes the list", async () => {
    pickHeadModel.mockResolvedValue({ name: "new.glb" });
    const { container: c, calls } = render();
    senses();
    await flush();
    const button = c.querySelector(
      '[data-testid="head-model-upload"]',
    ) as HTMLButtonElement;
    act(() => button.click());
    await flush();
    expect(calls.settings.at(-1)?.headModel).toBe("new.glb");
    expect(listHeadModels).toHaveBeenCalledTimes(2);
  });

  it("leaves the current head alone when the picker is cancelled", async () => {
    pickHeadModel.mockResolvedValue({});
    const { container: c, calls } = render({ headModel: "a.glb" });
    senses();
    await flush();
    const button = c.querySelector(
      '[data-testid="head-model-upload"]',
    ) as HTMLButtonElement;
    act(() => button.click());
    await flush();
    expect(calls.settings).toHaveLength(0);
  });

  // A refused upload used to answer exactly like a cancelled one, so the head
  // simply never appeared and nothing said why.
  it("shows why an upload was refused, and keeps the current head", async () => {
    pickHeadModel.mockResolvedValue({ error: "that model is 900 MB" });
    const { container: c, calls } = render({ headModel: "a.glb" });
    senses();
    await flush();
    act(() =>
      (
        c.querySelector(
          '[data-testid="head-model-upload"]',
        ) as HTMLButtonElement
      ).click(),
    );
    await flush();
    expect(calls.settings).toHaveLength(0);
    expect(
      c.querySelector('[data-testid="head-model-error"]')?.textContent,
    ).toContain("900 MB");
  });

  it("shows why a chosen head never drew", async () => {
    const { container: c } = render(
      {},
      null,
      "that head is 4,000,000 triangles",
    );
    senses();
    await flush();
    expect(
      c.querySelector('[data-testid="head-model-error"]')?.textContent,
    ).toContain("4,000,000 triangles");
  });
});

describe("colour head", () => {
  // Null is "no head loaded yet", not "nothing to show": the switch stays live
  // so it never reads as refused for a file that has not been opened.
  it("keeps the colour switch live and follows the setting", async () => {
    for (const on of [true, false] as const) {
      const { container: c } = render({ headColor: on });
      senses(c);
      await flush();
      const input = c.querySelector(
        '[data-testid="head-colour-setting"]',
      ) as HTMLInputElement;
      expect(input.disabled).toBe(false);
      expect(input.checked).toBe(on);
    }
  });

  it("refuses the switch for a head with no colours of its own", async () => {
    const { container: c } = render({ headColor: true }, null, null, false);
    senses(c);
    await flush();
    const input = c.querySelector(
      '[data-testid="head-colour-setting"]',
    ) as HTMLInputElement;
    expect(input.disabled).toBe(true);
    expect(input.checked).toBe(false); // and the stale setting does not show
    expect(c.textContent).toContain("no colours of its own");
  });
});

describe("mouth moves", () => {
  it("disables the mouth moves switch and shows explanation when rigKind is 'none'", async () => {
    const { container: c } = render({}, "none", null, null, true);
    senses(c);
    await flush();
    const input = c.querySelector(
      '[data-testid="head-mouth-setting"]',
    ) as HTMLInputElement;
    expect(input.disabled).toBe(true);
    expect(input.checked).toBe(false);
    expect(c.textContent).toContain(
      "This model has no mouth. Pick one to give it a region to open.",
    );
  });

  it("enables the mouth moves switch when rigKind is 'morph'", async () => {
    const { container: c } = render({}, "morph", null, null, true);
    senses(c);
    await flush();
    const input = c.querySelector(
      '[data-testid="head-mouth-setting"]',
    ) as HTMLInputElement;
    expect(input.disabled).toBe(false);
    expect(input.checked).toBe(true);
    expect(c.textContent).not.toContain(
      "This model has no mouth. Pick one to give it a region to open.",
    );
  });

  it("enables the mouth moves switch when rigKind is null", async () => {
    const { container: c } = render({}, null, null, null, true);
    senses(c);
    await flush();
    const input = c.querySelector(
      '[data-testid="head-mouth-setting"]',
    ) as HTMLInputElement;
    expect(input.disabled).toBe(false);
    expect(input.checked).toBe(true);
  });

  it("toggles headMouth on change", async () => {
    const { container: c, calls } = render({ headMouth: false }, "bone");
    senses(c);
    await flush();
    const input = c.querySelector(
      '[data-testid="head-mouth-setting"]',
    ) as HTMLInputElement;
    setChecked(input, true);
    expect(calls.settings.at(-1)?.headMouth).toBe(true);
  });

  it("fires onPickMouth when Pick the mouth button is clicked", async () => {
    let picked = false;
    mount({
      onPickMouth: () => {
        picked = true;
      },
    });
    senses();
    await flush();
    const button = container.querySelector(
      '[data-testid="mouth-pick-open"]',
    ) as HTMLButtonElement;
    act(() => button.click());
    expect(picked).toBe(true);
  });
});

const showSenses = () => {
  const senses = [...container.querySelectorAll("button")].find(
    (b) => b.textContent === "Senses",
  ) as HTMLButtonElement;
  act(() => senses.click());
};

const click = async (selector: string) => {
  const el = container.querySelector(selector) as HTMLButtonElement;
  await act(async () => {
    el.click();
    await new Promise((r) => setTimeout(r, 0));
  });
};

describe("daily briefing notes folder", () => {
  it("reads 'Not set' when no folder has been chosen", async () => {
    await mount({});
    await flush();
    showSenses();
    expect(
      container.querySelector('[data-testid="notes-dir-path"]')?.textContent,
    ).toBe("Not set");
  });

  it("shows the stored folder", async () => {
    getNotesDir.mockResolvedValue("D:\\Obsidian-valut\\memory\\raw");
    await mount({});
    await flush();
    showSenses();
    expect(
      container.querySelector('[data-testid="notes-dir-path"]')?.textContent,
    ).toBe("D:\\Obsidian-valut\\memory\\raw");
  });

  it("shows the folder the picker returns", async () => {
    pickNotesDir.mockResolvedValue("D:\\notes");
    await mount({});
    await flush();
    showSenses();
    await click('[data-testid="notes-dir-choose"]');
    expect(
      container.querySelector('[data-testid="notes-dir-path"]')?.textContent,
    ).toBe("D:\\notes");
  });

  it("goes back to 'Not set' when cleared", async () => {
    getNotesDir.mockResolvedValue("D:\\notes");
    await mount({});
    await flush();
    showSenses();
    await click('[data-testid="notes-dir-clear"]');
    expect(clearNotesDir).toHaveBeenCalled();
    expect(
      container.querySelector('[data-testid="notes-dir-path"]')?.textContent,
    ).toBe("Not set");
  });
});

describe("GraphSettingsPanel terminal key", () => {
  const chip = () =>
    container.querySelector('[data-testid="terminal-key-chip"]')!;
  const record = () =>
    container.querySelector(
      '[data-testid="terminal-key-record"]',
    ) as HTMLButtonElement;
  const press = (init: KeyboardEventInit) =>
    act(() => {
      record().dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          ...init,
        }),
      );
    });
  const startRecording = () => {
    senses();
    act(() => record().click());
  };

  it("shows the default combo", () => {
    render();
    senses();
    expect(chip().textContent).toBe("Ctrl+`");
  });

  it("records a new combo", () => {
    const { calls } = render();
    startRecording();
    expect(chip().textContent).toBe("Press keys…");
    press({ code: "Digit1", altKey: true });
    expect(calls.settings).toHaveLength(1);
    expect(calls.settings[0].terminalToggleKey).toBe("Alt+Digit1");
  });

  it("refuses a reserved combo", () => {
    const { calls } = render();
    startRecording();
    press({ code: "KeyC", ctrlKey: true });
    expect(calls.settings).toHaveLength(0);
    const refusal = container.querySelector(
      '[data-testid="terminal-key-refusal"]',
    )!;
    expect(refusal.textContent).toBe(
      "Can't use Ctrl+C: the terminal uses this key. The key stays Ctrl+`.",
    );
  });

  it("refuses an unmodified key in plain words", () => {
    render();
    startRecording();
    press({ code: "KeyA" });
    expect(
      container.querySelector('[data-testid="terminal-key-refusal"]')!
        .textContent,
    ).toBe("Can't use A: needs Ctrl, Alt or Meta. The key stays Ctrl+`.");
  });

  it("marks the button as a recorder only while recording", () => {
    render();
    senses();
    expect(record().hasAttribute("data-key-recorder")).toBe(false);
    act(() => record().click());
    expect(record().hasAttribute("data-key-recorder")).toBe(true);
    press({ code: "KeyT", altKey: true });
    // focus stays on the button, so the new combo must reach App's listener
    expect(record().hasAttribute("data-key-recorder")).toBe(false);
  });

  it("stores the default combo as absent", () => {
    const { calls } = render({ terminalToggleKey: "Alt+KeyT" });
    startRecording();
    press({ code: "Backquote", ctrlKey: true });
    expect(calls.settings).toHaveLength(1);
    expect(calls.settings[0]).toHaveProperty("terminalToggleKey", undefined);
  });

  it("cancels recording on Escape", () => {
    const { calls } = render();
    startRecording();
    press({ code: "Escape" });
    expect(calls.settings).toHaveLength(0);
    expect(chip().textContent).toBe("Ctrl+`");
  });

  it("ignores a modifier alone while recording", () => {
    const { calls } = render();
    startRecording();
    press({ code: "ControlLeft", ctrlKey: true });
    expect(calls.settings).toHaveLength(0);
    expect(chip().textContent).toBe("Press keys…");
  });

  it("resets to the default", () => {
    const { calls } = render({ terminalToggleKey: "Alt+KeyT" });
    senses();
    expect(chip().textContent).toBe("Alt+T");
    act(() =>
      (
        container.querySelector(
          '[data-testid="terminal-key-reset"]',
        ) as HTMLButtonElement
      ).click(),
    );
    expect(calls.settings).toHaveLength(1);
    expect(calls.settings[0].terminalToggleKey).toBeUndefined();
  });

  it("keeps the custom key on Restore defaults", () => {
    const { calls } = render({ terminalToggleKey: "Alt+KeyT" });
    act(() =>
      (
        container.querySelector(
          'button[title="Restore defaults"]',
        ) as HTMLButtonElement
      ).click(),
    );
    expect(calls.settings[0].terminalToggleKey).toBe("Alt+KeyT");
  });
});

describe("GraphSettingsPanel to-do key", () => {
  const chip = () => container.querySelector('[data-testid="todo-key-chip"]')!;
  const record = () =>
    container.querySelector(
      '[data-testid="todo-key-record"]',
    ) as HTMLButtonElement;
  const press = (init: KeyboardEventInit, target: HTMLButtonElement) =>
    act(() => {
      target.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          ...init,
        }),
      );
    });

  it("shows the default combo", () => {
    render();
    senses();
    expect(chip().textContent).toBe("Ctrl+Shift+T");
  });

  it("records a new combo", () => {
    const { calls } = render();
    senses();
    act(() => record().click());
    press({ code: "KeyY", ctrlKey: true, shiftKey: true }, record());
    expect(calls.settings).toHaveLength(1);
    expect(calls.settings[0].todoToggleKey).toBe("Ctrl+Shift+KeyY");
  });

  it("refuses the terminal key", () => {
    const { calls } = render();
    senses();
    act(() => record().click());
    press({ code: "Backquote", ctrlKey: true }, record());
    expect(calls.settings).toHaveLength(0);
    expect(
      container.querySelector('[data-testid="todo-key-refusal"]')!.textContent,
    ).toContain("the other shortcut uses this key");
  });

  it("makes the terminal row refuse the to-do key", () => {
    const { calls } = render();
    senses();
    const terminal = container.querySelector(
      '[data-testid="terminal-key-record"]',
    ) as HTMLButtonElement;
    act(() => terminal.click());
    press({ code: "KeyT", ctrlKey: true, shiftKey: true }, terminal);
    expect(calls.settings).toHaveLength(0);
    expect(
      container.querySelector('[data-testid="terminal-key-refusal"]')!
        .textContent,
    ).toContain("the other shortcut uses this key");
  });

  it("resets to the default", () => {
    const { calls } = render({ todoToggleKey: "Ctrl+Shift+KeyY" });
    senses();
    act(() =>
      (
        container.querySelector(
          '[data-testid="todo-key-reset"]',
        ) as HTMLButtonElement
      ).click(),
    );
    expect(calls.settings).toHaveLength(1);
    expect(calls.settings[0]).toHaveProperty("todoToggleKey", undefined);
  });

  it("keeps the custom key on Restore defaults", () => {
    const { calls } = render({ todoToggleKey: "Ctrl+Shift+KeyY" });
    act(() =>
      (
        container.querySelector(
          'button[title="Restore defaults"]',
        ) as HTMLButtonElement
      ).click(),
    );
    expect(calls.settings[0].todoToggleKey).toBe("Ctrl+Shift+KeyY");
  });
});

describe("GraphSettingsPanel max tabs", () => {
  const field = () =>
    container.querySelector(
      '[data-testid="max-tabs-setting"]',
    ) as HTMLInputElement;

  it("shows the stored value", () => {
    render({ maxTabs: 5 });
    senses();
    expect(field().value).toBe("5");
  });

  it("saves an integer from 1 to 10", () => {
    const { calls } = render();
    senses();
    changeRange(field(), 7);
    expect(calls.settings[0].maxTabs).toBe(7);
  });

  it("ignores a value outside 1 to 10", () => {
    const { calls } = render();
    senses();
    changeRange(field(), 11);
    changeRange(field(), 0);
    expect(calls.settings).toHaveLength(0);
  });
});

describe("GraphSettingsPanel: installed app hides voice", () => {
  it("hides the voice and head settings in an installed app", async () => {
    vi.stubEnv("DEV", false);
    render({}, "none", "bad", false);
    senses();
    await flush();

    for (const id of [
      "voice-control-setting",
      "mic-device-setting",
      "head-model-setting",
      "head-model-upload",
      "head-colour-setting",
      "head-mouth-setting",
      "mouth-pick-open",
      "tts-voice-setting",
      "tts-model-setting",
      "head-model-error",
    ]) {
      expect(container.querySelector(`[data-testid="${id}"]`)).toBeNull();
    }

    for (const text of [
      "Cloud voice",
      "Device names appear",
      "carries no colours",
      "has no mouth",
    ]) {
      expect(container.textContent).not.toContain(text);
    }

    for (const id of [
      "hand-control-setting",
      "terminal-key-chip",
      "todo-key-chip",
      "max-tabs-setting",
      "notes-dir-path",
      "codex-sandbox-setting",
    ]) {
      expect(container.querySelector(`[data-testid="${id}"]`)).not.toBeNull();
    }
  });

  it("loads no voice data in an installed app", async () => {
    vi.stubEnv("DEV", false);
    render();
    senses();
    await flush();

    expect(ttsVoices).not.toHaveBeenCalled();
    expect(ttsModels).not.toHaveBeenCalled();
    expect(listHeadModels).not.toHaveBeenCalled();
    expect(useMicDevices).toHaveBeenCalledWith(false);
  });
});
