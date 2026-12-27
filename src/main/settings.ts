import { promises as fs } from "node:fs";
import { defaultSettings } from "../shared/types";
import type {
  GraphGroup,
  MessageBoxSize,
  PanelId,
  PanelMap,
  PanelState,
  Settings,
} from "../shared/types";

export async function loadSettings(file: string): Promise<Settings> {
  const s = defaultSettings();
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(file, "utf8"));
    if (typeof parsed !== "object" || parsed === null) return s;
    const p = parsed as Record<string, unknown>;
    if (p.dimensions === "2d" || p.dimensions === "3d") {
      s.dimensions = p.dimensions;
    }
    if (p.codeGraphLevel === "file" || p.codeGraphLevel === "symbol") {
      s.codeGraphLevel = p.codeGraphLevel;
    }
    if (
      p.sectionFilter === "raw" ||
      p.sectionFilter === "wiki" ||
      p.sectionFilter === "both"
    ) {
      s.sectionFilter = p.sectionFilter;
    }
    if (p.progressView === "chips" || p.progressView === "flow") {
      s.progressView = p.progressView;
    }
    // absent stays absent for both: the renderer treats "no entry" as "never
    // drawn" and draws one, where a 0 or an [] would read as a real value
    const main = asRecord(p.mainColors);
    for (const [id, hex] of Object.entries(main)) {
      if (typeof hex === "string" && /^#[0-9a-f]{6}$/i.test(hex))
        (s.mainColors ??= {})[id] = hex;
    }
    if (Array.isArray(p.recentHues)) {
      const hues = p.recentHues.filter(
        (h): h is number => typeof h === "number" && Number.isFinite(h),
      );
      // only the last RECENT_PICKS (12) are ever honoured; trimming on the way
      // in stops a corrupted file being loaded and written back at full length
      if (hues.length > 0) s.recentHues = hues.slice(-12);
    }
    if (
      typeof p.maxTabs === "number" &&
      Number.isInteger(p.maxTabs) &&
      p.maxTabs >= 1 &&
      p.maxTabs <= 10
    )
      s.maxTabs = p.maxTabs;
    if (typeof p.showTags === "boolean") s.showTags = p.showTags;
    if (typeof p.showOrphans === "boolean") s.showOrphans = p.showOrphans;
    if (typeof p.handControl === "boolean") s.handControl = p.handControl;
    if (typeof p.voiceControl === "boolean") s.voiceControl = p.voiceControl;
    if (typeof p.micDeviceId === "string" && p.micDeviceId)
      s.micDeviceId = p.micDeviceId;
    for (const k of ["ttsVoiceId", "ttsModelId", "headModel"] as const) {
      if (typeof p[k] === "string" && p[k]) s[k] = p[k] as string;
    }
    for (const k of ["headColor", "headMouth"] as const) {
      if (typeof p[k] === "boolean") s[k] = p[k] as boolean;
    }
    for (const [name, region] of Object.entries(asRecord(p.headMouths))) {
      const m = region as Record<string, unknown> | null;
      const half = (v: unknown, fallback: unknown) => {
        const n = typeof v === "number" ? v : fallback;
        return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0;
      };
      // `r` is the sphere a mouth used to be: an old file keeps its pick,
      // squared off, rather than losing it. Height takes half the radius —
      // travel is the height times OPEN(0.9) where the sphere moved 0.55r, so
      // carrying `r` straight across would open a migrated pick much wider
      // than the one that was marked.
      const r = m && half(m.r, 0);
      const w = m && half(m.w, r);
      const h = m && half(m.h, r ? r / 2 : 0);
      const d = m && half(m.d, r);
      if (
        m &&
        Array.isArray(m.c) &&
        m.c.length === 3 &&
        m.c.every((n) => typeof n === "number" && Number.isFinite(n)) &&
        w &&
        h &&
        d
      ) {
        (s.headMouths ??= {})[name] = {
          c: m.c as [number, number, number],
          w,
          h,
          d,
        };
      }
    }
    // groups are keyed by workspace id; a legacy flat array is dropped (the
    // renderer re-seeds each workspace from its own graph on first open)
    if (typeof p.groups === "object" && p.groups !== null) {
      for (const [id, list] of Object.entries(p.groups)) {
        if (Array.isArray(list)) s.groups[id] = list.filter(isGroup);
      }
    }
    // panel geometry, per layout. A malformed entry is dropped rather than
    // repaired: the renderer falls back to defaultPanel() for any absent key,
    // which is always a sane position (design §6).
    const panels = asRecord(p.panels);
    for (const layout of ["home", "workspace"] as const) {
      s.panels[layout] = readPanelMap(panels[layout]);
    }
    // the window those panels were measured in; absent → the renderer takes
    // the current one and rescales nothing
    const vp = asRecord(p.panelViewport);
    if (isSize(vp.width) && isSize(vp.height))
      s.panelViewport = { width: vp.width, height: vp.height };
    if (isSize(p.viewWidth)) s.viewWidth = p.viewWidth;
    const mb = asRecord(p.messageBoxSize);
    if (isSize(mb.width)) {
      const box: MessageBoxSize = isSize(mb.height)
        ? { width: mb.width, height: mb.height }
        : { width: mb.width };
      if (
        typeof mb.offsetX === "number" &&
        Number.isFinite(mb.offsetX) &&
        mb.offsetX > 0
      ) {
        box.offsetX = mb.offsetX;
      }
      if (
        typeof mb.offsetY === "number" &&
        Number.isFinite(mb.offsetY) &&
        mb.offsetY !== 0
      ) {
        box.offsetY = mb.offsetY;
      }
      s.messageBoxSize = box;
    }
    // per-view display/forces (new format). A legacy flat display/forces from
    // an older settings file seeds BOTH modes first, then any per-view values
    // present in the file win.
    const views = asRecord(p.views);
    for (const mode of ["2d", "3d"] as const) {
      mergeFiniteNumbers(s.views[mode].display, p.display);
      mergeFiniteNumbers(s.views[mode].forces, p.forces);
      const v = asRecord(views[mode]);
      mergeFiniteNumbers(s.views[mode].display, v.display);
      mergeFiniteNumbers(s.views[mode].forces, v.forces);
    }
  } catch {
    // missing or unreadable file → defaults; rewritten on next save
  }
  return s;
}

function isSize(u: unknown): u is number {
  return typeof u === "number" && Number.isFinite(u) && u > 0;
}

function asRecord(u: unknown): Record<string, unknown> {
  return typeof u === "object" && u !== null
    ? (u as Record<string, unknown>)
    : {};
}

// shallow per-group merge: unknown/bad values keep their defaults
// `object` rather than Record<string, number>: the callers pass named settings
// interfaces, which have no index signature to match one with
function mergeFiniteNumbers(target: object, src: unknown): void {
  if (typeof src !== "object" || src === null) return;
  const o = src as Record<string, unknown>;
  const t = target as Record<string, number>;
  for (const k of Object.keys(t)) {
    const v = o[k];
    if (typeof v === "number" && Number.isFinite(v)) t[k] = v;
  }
}

function isGroup(g: unknown): g is GraphGroup {
  return (
    typeof g === "object" &&
    g !== null &&
    typeof (g as Record<string, unknown>).query === "string" &&
    typeof (g as Record<string, unknown>).color === "string"
  );
}

export async function saveSettings(file: string, s: Settings): Promise<void> {
  await fs.writeFile(file, JSON.stringify(s, null, 2) + "\n", "utf8");
}

const PANEL_IDS: readonly PanelId[] = [
  "terminal",
  "preview",
  "settings",
  "mouth",
  "todos",
  "todo-chart",
  "git",
  "progress",
];

function readPanelMap(u: unknown): PanelMap {
  const src = asRecord(u);
  const out: PanelMap = {};
  for (const id of PANEL_IDS) {
    const p = src[id];
    if (!isPanelState(p)) continue;
    const panel: PanelState = {
      x: p.x,
      y: p.y,
      w: p.w,
      h: p.h,
      collapsed: p.collapsed,
      z: p.z,
    };
    if (isSize(p.maxH)) panel.maxH = p.maxH;
    out[id] = panel;
  }
  return out;
}

function isPanelState(u: unknown): u is PanelState {
  if (typeof u !== "object" || u === null) return false;
  const o = u as Record<string, unknown>;
  const num = (k: string) =>
    typeof o[k] === "number" && Number.isFinite(o[k] as number);
  return (
    num("x") &&
    num("y") &&
    num("w") &&
    num("h") &&
    num("z") &&
    typeof o.collapsed === "boolean"
  );
}
