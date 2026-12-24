export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface StepLine {
  from: string;
  to: string;
  path: string;
  arrow: string;
}

// keeps leaving and arriving runs in the same row from overlapping
const ARRIVE_OFFSET = 3;
// hides the arriving offset when two boxes sit in the same row
const STRAIGHT_LIMIT = 4;
const ARROW_LENGTH = 6;
const ARROW_HALF_WIDTH = 4;

interface ResolvedPair {
  from: string;
  to: string;
  fromRect: Rect;
  toRect: Rect;
}

function pushGroup(map: Map<string, number[]>, key: string, index: number) {
  const list = map.get(key);
  if (list) list.push(index);
  else map.set(key, [index]);
}

function arrowPoints(tipX: number, y: number): string {
  const baseX = tipX - ARROW_LENGTH;
  return `${baseX},${y - ARROW_HALF_WIDTH} ${tipX},${y} ${baseX},${y + ARROW_HALF_WIDTH}`;
}

export function stepLines(
  rects: Map<string, Rect>,
  pairs: { from: string; to: string }[],
): StepLine[] {
  const entries: ResolvedPair[] = [];
  for (const { from, to } of pairs) {
    const fromRect = rects.get(from);
    const toRect = rects.get(to);
    if (!fromRect || !toRect) continue;
    entries.push({ from, to, fromRect, toRect });
  }
  if (entries.length === 0) return [];

  const leaving = new Map<string, number[]>();
  const arriving = new Map<string, number[]>();
  entries.forEach((entry, index) => {
    pushGroup(leaving, entry.from, index);
    pushGroup(arriving, entry.to, index);
  });

  const fromY = new Array<number>(entries.length);
  for (const list of leaving.values()) {
    list.sort((a, b) => entries[a].toRect.top - entries[b].toRect.top);
    const { top, height } = entries[list[0]].fromRect;
    list.forEach((idx, i) => {
      fromY[idx] = top + (height * (i + 1)) / (list.length + 1);
    });
  }

  const toY = new Array<number>(entries.length);
  for (const list of arriving.values()) {
    list.sort((a, b) => entries[a].fromRect.top - entries[b].fromRect.top);
    const { top, height } = entries[list[0]].toRect;
    list.forEach((idx, i) => {
      toY[idx] = top + (height * (i + 1)) / (list.length + 1) + ARRIVE_OFFSET;
    });
  }

  const gapLanes = new Map<string, number[]>();
  entries.forEach((entry, index) => {
    if (Math.abs(fromY[index] - toY[index]) <= STRAIGHT_LIMIT) return;
    const fromRight = entry.fromRect.left + entry.fromRect.width;
    const key = `${Math.round(fromRight)}:${Math.round(entry.toRect.left)}`;
    pushGroup(gapLanes, key, index);
  });

  const turnX = new Array<number>(entries.length);
  for (const list of gapLanes.values()) {
    list.forEach((idx, k) => {
      const fromRight =
        entries[idx].fromRect.left + entries[idx].fromRect.width;
      const gap = entries[idx].toRect.left - fromRight;
      turnX[idx] = fromRight + (gap * (k + 1)) / (list.length + 1);
    });
  }

  return entries.map((entry, index) => {
    const x1 = entry.fromRect.left + entry.fromRect.width;
    const tipX = entry.toRect.left;
    const xEnd = tipX - ARROW_LENGTH;
    const y1 = fromY[index];
    const y2 = toY[index];

    if (Math.abs(y1 - y2) <= STRAIGHT_LIMIT) {
      return {
        from: entry.from,
        to: entry.to,
        path: `M${x1} ${y1}H${xEnd}`,
        arrow: arrowPoints(tipX, y1),
      };
    }

    return {
      from: entry.from,
      to: entry.to,
      path: `M${x1} ${y1}H${turnX[index]}V${y2}H${xEnd}`,
      arrow: arrowPoints(tipX, y2),
    };
  });
}
