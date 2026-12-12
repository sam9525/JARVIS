import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { LBL_CY, LBL_DIM } from "./hud";

type Props<T extends string> = {
  options: { value: T; label: React.ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  // A tab strip: "fill" spreads equal-width options across the parent, "fit"
  // sizes each option to its label.
  strip?: "fill" | "fit";
};

// Narrowest a filled tab gets before the strip scrolls instead of squeezing.
const MIN_TAB_PX = 180;

// The app's one segmented control. Every pill toggle — section filter, graph
// level, home view — is this component with a different options list.
export default function Segmented<T extends string>({
  options,
  value,
  onChange,
  strip,
}: Props<T>) {
  // The fill travels between options instead of jumping, so the control reads
  // as one moving part. It has to be measured: the labels are different widths,
  // and CSS has no way to ask where a sibling starts.
  const wrap = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [fill, setFill] = useState<{ left: number; width: number } | null>(
    null,
  );
  // Deps, not every render: reading offsetLeft forces synchronous layout, and
  // the owner re-renders on every hook event with two of these on screen. The
  // labels are static, so only a new selection or a new option list moves the
  // fill. The equality bail-out still guards the loop this sets state inside.
  useLayoutEffect(() => {
    const on = wrap.current?.querySelector<HTMLElement>('[data-on="1"]');
    // a value matching no option hides the fill rather than stranding it under
    // whichever option happened to be selected last
    if (!on) return setFill(null);
    setFill((f) =>
      f && f.left === on.offsetLeft && f.width === on.offsetWidth
        ? f
        : { left: on.offsetLeft, width: on.offsetWidth },
    );
  }, [value, options, strip]);
  // Keyed on the option count, not `options`: callers rebuild the list on every
  // status change, and that must not drag the strip back to the active tab.
  useLayoutEffect(() => {
    if (strip !== "fill") return;
    const on = wrap.current?.querySelector<HTMLElement>('[data-on="1"]');
    const s = scroller.current;
    if (!on || !s) return;
    if (on.offsetLeft < s.scrollLeft) s.scrollLeft = on.offsetLeft;
    else if (on.offsetLeft + on.offsetWidth > s.scrollLeft + s.clientWidth)
      s.scrollLeft = on.offsetLeft + on.offsetWidth - s.clientWidth;
  }, [value, options.length, strip]);
  // Wheel and drag move the row sideways. Drag state lives in closure
  // variables: a per-move re-render would restart the layout for nothing.
  useEffect(() => {
    const s = scroller.current;
    if (strip !== "fill" || !s) return;
    const overflows = () => s.scrollWidth > s.clientWidth;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || !overflows()) return;
      s.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      e.preventDefault();
    };
    let dragged = false;
    let resetTimer: ReturnType<typeof setTimeout> | undefined;
    let startX = 0;
    let startLeft = 0;
    const onMove = (e: MouseEvent) => {
      const dx = e.clientX - startX;
      if (Math.abs(dx) > 4) dragged = true;
      if (dragged) s.scrollLeft = startLeft - dx;
    };
    const stopDrag = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    // the click that ends a drag fires after pointerup, so the flag outlives it
    // by one task
    function onUp() {
      stopDrag();
      resetTimer = setTimeout(() => (dragged = false), 0);
    }
    const onDown = (e: MouseEvent) => {
      stopDrag();
      clearTimeout(resetTimer);
      dragged = false;
      if (e.button !== 0 || !overflows()) return;
      startX = e.clientX;
      startLeft = s.scrollLeft;
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    };
    const swallow = (e: Event) => {
      if (!dragged) return;
      e.stopPropagation();
      e.preventDefault();
    };
    s.addEventListener("wheel", onWheel, { passive: false });
    s.addEventListener("pointerdown", onDown);
    s.addEventListener("click", swallow, { capture: true });
    s.addEventListener("dblclick", swallow, { capture: true });
    return () => {
      s.removeEventListener("wheel", onWheel);
      s.removeEventListener("pointerdown", onDown);
      s.removeEventListener("click", swallow, { capture: true });
      s.removeEventListener("dblclick", swallow, { capture: true });
      stopDrag();
      clearTimeout(resetTimer);
    };
  }, [strip]);
  // Filled options are equal by construction, so the fill is a fraction of
  // the width and follows a resize that no measurement would see.
  const at = options.findIndex((o) => o.value === value);
  const fillStyle =
    strip !== "fill"
      ? fill
      : fill && {
          left: `${(at * 100) / options.length}%`,
          width: `${100 / options.length}%`,
        };

  const track = (
    <div
      ref={wrap}
      style={
        strip === "fill"
          ? { minWidth: `max(100%, ${options.length * MIN_TAB_PX}px)` }
          : undefined
      }
      // a strip has dividers instead of a frame, and the fill marks the
      // active tab with an underline
      className={
        "relative flex " +
        (strip === "fill"
          ? "flex-1"
          : strip === "fit"
            ? "border-l border-accent/20"
            : "border border-accent/35")
      }
    >
      {/* Before paint, so the first fill lands with its geometry already set
          and the control does not slide in from the left edge on mount. */}
      {fillStyle && (
        <span
          aria-hidden
          data-testid="segmented-fill"
          // segmented-fill, not a transition utility: the reduced-motion block
          // in index.css can only name classes it owns
          className={
            "segmented-fill pointer-events-none absolute inset-y-0 " +
            (strip
              ? "border-b-2 border-accent bg-accent/[0.07]"
              : "bg-accent/15")
          }
          style={fillStyle}
        />
      )}
      {options.map((o, i) => (
        <button
          key={o.value}
          data-on={o.value === value ? "1" : undefined}
          // relative, so the label sits over the fill rather than under it
          className={
            "relative cursor-pointer transition-colors " +
            (strip
              ? (strip === "fill"
                  ? "min-w-0 flex-1 overflow-hidden whitespace-nowrap "
                  : "") +
                "px-3.5 py-2 text-left " +
                (i > 0 ? "border-l border-accent/20 " : "")
              : "px-2.5 py-1 ") +
            (o.value === value ? LBL_CY : LBL_DIM + " hover:text-ink-muted")
          }
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );

  return strip === "fill" ? (
    <div
      ref={scroller}
      data-testid="segmented-scroller"
      className="no-scrollbar flex min-w-0 flex-1 select-none overflow-x-auto border-l border-accent/20"
    >
      {track}
    </div>
  ) : (
    track
  );
}
