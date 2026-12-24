import { normalizeTaskText } from "../../shared/task-text";
import type {
  ChartLinkKind,
  ChartTask,
  ProjectChart,
  TaskSize,
  Todo,
} from "../../shared/types";

export const CARD_W = 200;
export const CARD_H = 62;

export interface MapCard {
  key: string;
  todo: Todo;
  chartTitle: string | null;
  size: TaskSize | null;
  tag: string | null;
  x: number;
  y: number;
}

export interface MapHead {
  key: string;
  text: string;
  x: number;
  y: number;
}

export interface MapLine {
  from: number;
  to: number;
  kind: ChartLinkKind;
  why: string;
  points: [number, number][];
  arrow: "left" | "right" | "up" | "down";
}

export interface MapLayout {
  cards: MapCard[];
  heads: MapHead[];
  lines: MapLine[];
  width: number;
  height: number;
}

const PAD = 20;
const TOP = 38;
const HEAD_Y = 12;
const ROW_GAP = 24;
const LANE = 8;
const NO_LINES_COLS = 4;
const NO_LINES_GAP_X = 16;
const NO_LINES_GAP_Y = 12;
const NO_LINES_HEAD_OFFSET = 42;
const NO_LINES_CARDS_OFFSET = 24;
const CHANNEL_OFFSET = 12;
const OWN_LABEL = "On their own";
const NEW_LABEL = "New";
const NO_LINES_LABEL = "No lines";

interface MatchedTodo {
  todo: Todo;
  task: ChartTask;
  order: number;
}

interface CardEntry {
  todo: Todo;
  chartTitle: string | null;
  size: TaskSize | null;
  tag: string | null;
}

interface ColumnSpec {
  headKey: string;
  headText: string;
  entries: CardEntry[];
}

interface ResolvedLink {
  from: number;
  to: number;
  kind: ChartLinkKind;
  why: string;
  route: "direct" | "same-gap" | "adj" | "far";
  fromCol: number;
  fromRow: number;
  toCol: number;
  toRow: number;
}

interface PortAttachment {
  linkIndex: number;
  end: "from" | "to";
  targetY: number;
}

function portY(
  cardY: number,
  i: number,
  n: number,
  side: "left" | "right",
): number {
  const step = n > 9 ? 48 / (n - 1) : 6;
  const center = n > 9 ? (n - 1) / 2 : Math.floor((n - 1) / 2);
  // The 3 px shift keeps opposite-side ports in the same row on distinct y lines.
  return cardY + 28 + step * (i - center) + (side === "left" ? 3 : 0);
}

export function layoutMap(
  todos: Todo[],
  chart: ProjectChart | undefined,
): MapLayout {
  if (todos.length === 0) {
    return { cards: [], heads: [], lines: [], width: 0, height: 0 };
  }

  const chartTasks = new Map<string, { task: ChartTask; order: number }>();
  (chart?.tasks ?? []).forEach((task, order) => {
    const norm = normalizeTaskText(task.text);
    if (!chartTasks.has(norm)) chartTasks.set(norm, { task, order });
  });

  const groups = chart?.groups ?? [];
  const groupIndexByKey = new Map<string, number>();
  groups.forEach((group, idx) => {
    groupIndexByKey.set(group.label.toLowerCase(), idx);
  });

  const groupBuckets: MatchedTodo[][] = groups.map(() => []);
  const ownBucket: MatchedTodo[] = [];
  const newBucket: Todo[] = [];
  const presentNorms = new Set<string>();

  for (const todo of todos) {
    const norm = normalizeTaskText(todo.text);
    presentNorms.add(norm);
    const match = chartTasks.get(norm);
    if (!match) {
      newBucket.push(todo);
      continue;
    }
    const groupIdx =
      match.task.group !== null
        ? groupIndexByKey.get(match.task.group.toLowerCase())
        : undefined;
    if (groupIdx !== undefined) {
      groupBuckets[groupIdx].push({ todo, ...match });
    } else {
      ownBucket.push({ todo, ...match });
    }
  }

  const keptLinks: {
    fromNorm: string;
    toNorm: string;
    kind: ChartLinkKind;
    why: string;
  }[] = [];
  const linkedNorms = new Set<string>();
  for (const link of chart?.links ?? []) {
    const fromNorm = normalizeTaskText(link.from);
    const toNorm = normalizeTaskText(link.to);
    if (
      !presentNorms.has(fromNorm) ||
      !presentNorms.has(toNorm) ||
      fromNorm === toNorm
    ) {
      continue;
    }
    keptLinks.push({ fromNorm, toNorm, kind: link.kind, why: link.why });
    linkedNorms.add(fromNorm);
    linkedNorms.add(toNorm);
  }

  const columns: ColumnSpec[] = [];
  const unlinked: CardEntry[] = [];

  let groupNumber = 0;
  groups.forEach((group, idx) => {
    const bucket = groupBuckets[idx];
    if (bucket.length === 0) return;
    bucket.sort((a, b) => a.order - b.order);
    groupNumber += 1;
    const label = `${groupNumber}. ${group.label}`;
    const hasLink = bucket.some((item) =>
      linkedNorms.has(normalizeTaskText(item.todo.text)),
    );
    if (hasLink) {
      columns.push({
        headKey: `head:group:${group.label.toLowerCase()}`,
        headText: label,
        entries: bucket.map((item) => ({
          todo: item.todo,
          chartTitle: item.task.title,
          size: item.task.size,
          tag: null,
        })),
      });
    } else {
      for (const item of bucket) {
        unlinked.push({
          todo: item.todo,
          chartTitle: item.task.title,
          size: item.task.size,
          tag: label,
        });
      }
    }
  });

  ownBucket.sort((a, b) => a.order - b.order);
  const ownColumnEntries: CardEntry[] = [];
  const ownHasLink = ownBucket.some((item) =>
    linkedNorms.has(normalizeTaskText(item.todo.text)),
  );
  if (ownHasLink) {
    for (const item of ownBucket) {
      ownColumnEntries.push({
        todo: item.todo,
        chartTitle: item.task.title,
        size: item.task.size,
        tag: null,
      });
    }
  } else {
    for (const item of ownBucket) {
      unlinked.push({
        todo: item.todo,
        chartTitle: item.task.title,
        size: item.task.size,
        tag: OWN_LABEL,
      });
    }
  }

  // Only the first card of a text carries a link, so later duplicates stay unlinked.
  const seenLinkedNew = new Set<string>();
  for (const todo of newBucket) {
    const norm = normalizeTaskText(todo.text);
    if (linkedNorms.has(norm) && !seenLinkedNew.has(norm)) {
      seenLinkedNew.add(norm);
      ownColumnEntries.push({
        todo,
        chartTitle: null,
        size: null,
        tag: null,
      });
    } else {
      unlinked.push({
        todo,
        chartTitle: null,
        size: null,
        tag: NEW_LABEL,
      });
    }
  }

  if (ownColumnEntries.length > 0) {
    columns.push({
      headKey: "head:own",
      headText: OWN_LABEL,
      entries: ownColumnEntries,
    });
  }

  const cards: MapCard[] = [];
  const heads: MapHead[] = [];
  const firstCardByNorm = new Map<string, number>();
  const seenTexts = new Map<string, number>();
  const cardPos: { col: number; row: number }[] = [];

  const pushCard = (entry: CardEntry, x: number, y: number): number => {
    const norm = normalizeTaskText(entry.todo.text);
    const seen = seenTexts.get(norm) ?? 0;
    seenTexts.set(norm, seen + 1);
    const index = cards.length;
    if (!firstCardByNorm.has(norm)) firstCardByNorm.set(norm, index);
    cards.push({
      // The line number shifts when a task above goes, so the text is the key.
      key: `task:${seen}:${norm}`,
      todo: entry.todo,
      chartTitle: entry.chartTitle,
      size: entry.size,
      tag: entry.tag,
      x,
      y,
    });
    return index;
  };

  columns.forEach((col, c) => {
    col.entries.forEach((entry, r) => {
      const y = TOP + r * (CARD_H + ROW_GAP);
      pushCard(entry, 0, y);
      cardPos.push({ col: c, row: r });
    });
  });

  const resolved: ResolvedLink[] = [];
  const gapLaneCounts = columns.map(() => 0);
  const directPairs = new Map<string, number[]>();
  const farLinkIndices: number[] = [];

  for (const link of keptLinks) {
    const from = firstCardByNorm.get(link.fromNorm);
    const to = firstCardByNorm.get(link.toNorm);
    if (from === undefined || to === undefined || from === to) continue;
    const { col: fromCol, row: fromRow } = cardPos[from];
    const { col: toCol, row: toRow } = cardPos[to];
    const colDiff = Math.abs(fromCol - toCol);
    const rowDiff = Math.abs(fromRow - toRow);
    const lo = Math.min(fromCol, toCol);
    const hi = Math.max(fromCol, toCol);

    let route: ResolvedLink["route"];
    const linkIndex = resolved.length;
    if (colDiff === 0 && rowDiff === 1) {
      route = "direct";
      const pairKey = `${fromCol}:${Math.min(fromRow, toRow)}`;
      const list = directPairs.get(pairKey) ?? [];
      list.push(linkIndex);
      directPairs.set(pairKey, list);
    } else if (colDiff === 0) {
      route = "same-gap";
      gapLaneCounts[fromCol] += 1;
    } else if (colDiff === 1) {
      route = "adj";
      gapLaneCounts[hi] += 1;
    } else {
      route = "far";
      gapLaneCounts[lo + 1] += 1;
      gapLaneCounts[hi] += 1;
      farLinkIndices.push(linkIndex);
    }

    resolved.push({
      from,
      to,
      kind: link.kind,
      why: link.why,
      route,
      fromCol,
      fromRow,
      toCol,
      toRow,
    });
  }

  const colX: number[] = [];
  let prevRight = PAD;
  for (let c = 0; c < columns.length; c += 1) {
    const baseGap = c > 0 ? 28 : gapLaneCounts[0] > 0 ? 16 : 0;
    const x = prevRight + gapLaneCounts[c] * LANE + baseGap;
    colX.push(x);
    prevRight = x + CARD_W;
    heads.push({
      key: columns[c].headKey,
      text: columns[c].headText,
      x,
      y: HEAD_Y,
    });
  }

  let lowestColBottom = 0;
  for (let i = 0; i < cardPos.length; i += 1) {
    cards[i].x = colX[cardPos[i].col];
    lowestColBottom = Math.max(lowestColBottom, cards[i].y + CARD_H);
  }

  const farCount = farLinkIndices.length;
  const channelY = (k: number): number =>
    lowestColBottom + CHANNEL_OFFSET + k * LANE;
  const laneX = (g: number, k: number): number => colX[g] - 12 - k * LANE;

  if (unlinked.length > 0) {
    let noLinesTop = HEAD_Y;
    if (columns.length > 0) {
      const noLinesHeadY =
        lowestColBottom + NO_LINES_HEAD_OFFSET + LANE * farCount;
      heads.push({
        key: "head:no-lines",
        text: NO_LINES_LABEL,
        x: PAD,
        y: noLinesHeadY,
      });
      noLinesTop = noLinesHeadY + NO_LINES_CARDS_OFFSET;
    }
    unlinked.forEach((entry, idx) => {
      const col = idx % NO_LINES_COLS;
      const row = Math.floor(idx / NO_LINES_COLS);
      const x = PAD + col * (CARD_W + NO_LINES_GAP_X);
      const y = noLinesTop + row * (CARD_H + NO_LINES_GAP_Y);
      pushCard(entry, x, y);
    });
  }

  const farChannelByLink = new Map<number, number>();
  farLinkIndices.forEach((linkIndex, k) => {
    farChannelByLink.set(linkIndex, k);
  });

  const leftPorts = new Map<number, PortAttachment[]>();
  const rightPorts = new Map<number, PortAttachment[]>();
  const addPort = (
    map: Map<number, PortAttachment[]>,
    cardIndex: number,
    attachment: PortAttachment,
  ): void => {
    const list = map.get(cardIndex) ?? [];
    list.push(attachment);
    map.set(cardIndex, list);
  };

  resolved.forEach((link, linkIndex) => {
    if (link.route === "direct") return;
    const fromY = cards[link.from].y;
    const toY = cards[link.to].y;
    if (link.route === "same-gap") {
      addPort(leftPorts, link.from, { linkIndex, end: "from", targetY: toY });
      addPort(leftPorts, link.to, { linkIndex, end: "to", targetY: fromY });
      return;
    }
    const farChannel = farChannelByLink.get(linkIndex);
    const farTarget =
      farChannel !== undefined ? channelY(farChannel) : undefined;
    if (link.fromCol < link.toCol) {
      addPort(rightPorts, link.from, {
        linkIndex,
        end: "from",
        targetY: farTarget ?? toY,
      });
      addPort(leftPorts, link.to, {
        linkIndex,
        end: "to",
        targetY: farTarget ?? fromY,
      });
    } else {
      addPort(leftPorts, link.from, {
        linkIndex,
        end: "from",
        targetY: farTarget ?? toY,
      });
      addPort(rightPorts, link.to, {
        linkIndex,
        end: "to",
        targetY: farTarget ?? fromY,
      });
    }
  });

  const fromPortY = new Array<number>(resolved.length);
  const toPortY = new Array<number>(resolved.length);
  const assignPorts = (
    map: Map<number, PortAttachment[]>,
    side: "left" | "right",
  ): void => {
    for (const [cardIndex, list] of map) {
      list.sort((a, b) => a.targetY - b.targetY || a.linkIndex - b.linkIndex);
      const cardY = cards[cardIndex].y;
      list.forEach((att, i) => {
        const y = portY(cardY, i, list.length, side);
        if (att.end === "from") fromPortY[att.linkIndex] = y;
        else toPortY[att.linkIndex] = y;
      });
    }
  };
  assignPorts(leftPorts, "left");
  assignPorts(rightPorts, "right");

  const nextLane = columns.map(() => 0);
  const takeLane = (g: number): number => {
    const k = nextLane[g];
    nextLane[g] += 1;
    return laneX(g, k);
  };

  const lines: MapLine[] = resolved.map((link, linkIndex) => {
    const fromCard = cards[link.from];
    const toCard = cards[link.to];

    if (link.route === "direct") {
      const pairKey = `${link.fromCol}:${Math.min(link.fromRow, link.toRow)}`;
      const siblings = directPairs.get(pairKey) ?? [linkIndex];
      const i = siblings.indexOf(linkIndex);
      const x = fromCard.x + CARD_W / 2 + 12 * (i - (siblings.length - 1) / 2);
      if (link.fromRow < link.toRow) {
        return {
          from: link.from,
          to: link.to,
          kind: link.kind,
          why: link.why,
          points: [
            [x, fromCard.y + CARD_H],
            [x, toCard.y],
          ],
          arrow: "down",
        };
      }
      return {
        from: link.from,
        to: link.to,
        kind: link.kind,
        why: link.why,
        points: [
          [x, fromCard.y],
          [x, toCard.y + CARD_H],
        ],
        arrow: "up",
      };
    }

    const yFrom = fromPortY[linkIndex];
    const yTo = toPortY[linkIndex];

    if (link.route === "same-gap") {
      const lx = takeLane(link.fromCol);
      return {
        from: link.from,
        to: link.to,
        kind: link.kind,
        why: link.why,
        points: [
          [fromCard.x, yFrom],
          [lx, yFrom],
          [lx, yTo],
          [toCard.x, yTo],
        ],
        arrow: "right",
      };
    }

    const lo = Math.min(link.fromCol, link.toCol);
    const hi = Math.max(link.fromCol, link.toCol);

    if (link.route === "adj") {
      const lx = takeLane(hi);
      if (link.fromCol < link.toCol) {
        const points: [number, number][] =
          yFrom === yTo
            ? [
                [fromCard.x + CARD_W, yFrom],
                [toCard.x, yTo],
              ]
            : [
                [fromCard.x + CARD_W, yFrom],
                [lx, yFrom],
                [lx, yTo],
                [toCard.x, yTo],
              ];
        return {
          from: link.from,
          to: link.to,
          kind: link.kind,
          why: link.why,
          points,
          arrow: "right",
        };
      }
      const points: [number, number][] =
        yFrom === yTo
          ? [
              [fromCard.x, yFrom],
              [toCard.x + CARD_W, yTo],
            ]
          : [
              [fromCard.x, yFrom],
              [lx, yFrom],
              [lx, yTo],
              [toCard.x + CARD_W, yTo],
            ];
      return {
        from: link.from,
        to: link.to,
        kind: link.kind,
        why: link.why,
        points,
        arrow: "left",
      };
    }

    const xLo = takeLane(lo + 1);
    const xHi = takeLane(hi);
    const cy = channelY(farChannelByLink.get(linkIndex) ?? 0);
    if (link.fromCol < link.toCol) {
      return {
        from: link.from,
        to: link.to,
        kind: link.kind,
        why: link.why,
        points: [
          [fromCard.x + CARD_W, yFrom],
          [xLo, yFrom],
          [xLo, cy],
          [xHi, cy],
          [xHi, yTo],
          [toCard.x, yTo],
        ],
        arrow: "right",
      };
    }
    return {
      from: link.from,
      to: link.to,
      kind: link.kind,
      why: link.why,
      points: [
        [fromCard.x, yFrom],
        [xHi, yFrom],
        [xHi, cy],
        [xLo, cy],
        [xLo, yTo],
        [toCard.x + CARD_W, yTo],
      ],
      arrow: "left",
    };
  });

  const columnsRight =
    columns.length > 0 ? colX[columns.length - 1] + CARD_W : 0;
  const noLinesPerRow = Math.min(unlinked.length, NO_LINES_COLS);
  const noLinesRight =
    noLinesPerRow > 0
      ? PAD + noLinesPerRow * CARD_W + (noLinesPerRow - 1) * NO_LINES_GAP_X
      : 0;
  const width = Math.max(columnsRight, noLinesRight) + PAD;

  let lowestBottom = 0;
  for (const card of cards) {
    lowestBottom = Math.max(lowestBottom, card.y + CARD_H);
  }
  const lowestChannel = farCount > 0 ? channelY(farCount - 1) : 0;
  const height = Math.max(lowestBottom, lowestChannel) + PAD;

  return { cards, heads, lines, width, height };
}
