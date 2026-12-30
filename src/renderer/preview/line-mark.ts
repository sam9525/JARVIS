const MARK_CLASS = "line-target";

function parseLine(value: string | null): number | null {
  if (!value) return null;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function clearMarks(root: HTMLElement): void {
  for (const el of Array.from(root.querySelectorAll(`.${MARK_CLASS}`))) {
    const parent = el.parentElement;
    if (
      el.tagName === "SPAN" &&
      parent?.tagName === "CODE" &&
      parent.parentElement?.tagName === "PRE"
    ) {
      el.replaceWith(...Array.from(el.childNodes));
      parent.normalize();
    } else {
      el.classList.remove(MARK_CLASS);
    }
  }
}

function lineRange(text: string, index: number): [number, number] | null {
  if (index < 0 || text.length === 0) return null;
  let start = 0;
  for (let i = 0; i < index; i++) {
    const nl = text.indexOf("\n", start);
    if (nl === -1) return null;
    start = nl + 1;
    if (start >= text.length) return null;
  }
  const nl = text.indexOf("\n", start);
  const end = nl === -1 ? text.length : nl + 1;
  return [start, end];
}

function wrapCodeLine(pre: HTMLElement, index: number): HTMLElement | null {
  const code = pre.querySelector(":scope > code");
  if (!code) return null;
  code.normalize();
  const first = code.firstChild;
  if (
    code.childNodes.length !== 1 ||
    !first ||
    first.nodeType !== Node.TEXT_NODE
  ) {
    return null;
  }
  const textNode = first as Text;
  const range = lineRange(textNode.data, index);
  if (!range) return null;

  const [start, end] = range;
  const target = start > 0 ? textNode.splitText(start) : textNode;
  const len = end - start;
  if (len < target.length) {
    target.splitText(len);
  }
  const span = pre.ownerDocument.createElement("span");
  span.classList.add(MARK_CLASS);
  target.replaceWith(span);
  span.appendChild(target);
  return span;
}

export function markRenderedLine(
  root: HTMLElement,
  line: number,
): HTMLElement | null {
  clearMarks(root);

  let match: HTMLElement | null = null;
  for (const el of Array.from(
    root.querySelectorAll<HTMLElement>("[data-line]"),
  )) {
    const n = parseLine(el.getAttribute("data-line"));
    if (n !== null && n <= line) {
      match = el;
    }
  }
  if (!match) return null;

  if (match.tagName === "TABLE") {
    const rowLine = parseLine(match.getAttribute("data-row-line"));
    if (rowLine !== null) {
      const offset = line - rowLine;
      const rowIndex = offset === 0 ? 0 : offset >= 2 ? offset - 1 : -1;
      const row =
        rowIndex >= 0 ? (match as HTMLTableElement).rows[rowIndex] : undefined;
      const target: HTMLElement = row ?? match;
      target.classList.add(MARK_CLASS);
      return target;
    }
  }

  if (match.tagName === "PRE") {
    const codeLine = parseLine(match.getAttribute("data-code-line"));
    if (codeLine !== null) {
      const span = wrapCodeLine(match, line - codeLine);
      if (span) return span;
    }
  }

  match.classList.add(MARK_CLASS);
  return match;
}
