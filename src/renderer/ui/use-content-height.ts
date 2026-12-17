import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * Reports the height the element's children take at their natural size: their
 * heights, the row gaps and the vertical padding. Reports on mount, when
 * `deps` change and when the element resizes, and only when the value changed.
 */
export function useContentHeight(
  ref: RefObject<HTMLElement | null>,
  report: ((px: number) => void) | undefined,
  deps: unknown[],
): void {
  // the owner's callback changes with every render; as an effect dep it would
  // re-measure mid-drag and fit the panel back against the user's edge
  const reportRef = useRef(report);
  reportRef.current = report;
  const last = useRef(-1);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const style = getComputedStyle(el);
      const rows = [...el.children] as HTMLElement[];
      const gap = parseFloat(style.rowGap) || 0;
      const px = Math.ceil(
        rows.reduce((sum, row) => sum + row.offsetHeight, 0) +
          gap * Math.max(0, rows.length - 1) +
          (parseFloat(style.paddingTop) || 0) +
          (parseFloat(style.paddingBottom) || 0),
      );
      // a box that is not laid out measures 0; fitting to it would collapse the panel
      if (px === 0 || px === last.current) return;
      last.current = px;
      reportRef.current?.(px);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, ...deps]);
}
