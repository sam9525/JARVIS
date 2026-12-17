// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import Segmented from "../../src/renderer/ui/Segmented";
import { LBL_CY, LBL_DIM } from "../../src/renderer/ui/hud";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const OPTIONS = [
  { value: "cards" as const, label: "Cards" },
  { value: "fleet" as const, label: "Fleet" },
];

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
  });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = (value: "cards" | "fleet", onChange = vi.fn()) => {
  act(() => {
    root.render(
      <Segmented options={OPTIONS} value={value} onChange={onChange} />,
    );
  });
  return onChange;
};

const buttons = () => Array.from(container.querySelectorAll("button"));

describe("Segmented", () => {
  it("renders every option label", () => {
    render("cards");
    expect(buttons().map((b) => b.textContent)).toEqual(["Cards", "Fleet"]);
  });

  it("marks only the selected option, with no pill radius", () => {
    render("cards");
    const [cards, fleet] = buttons();
    expect(cards.getAttribute("data-on")).toBe("1");
    expect(fleet.getAttribute("data-on")).toBeNull();
    expect(container.firstElementChild!.className).not.toMatch(/rounded/);
  });

  it("composes its labels from the shared vocabulary, not a hand copy", () => {
    render("cards");
    const [cards, fleet] = buttons();
    expect(cards.className).toContain(LBL_CY);
    expect(fleet.className).toContain(LBL_DIM);
    // pins the tracking value: a hand-rolled copy drifted to 0.2em once
    expect(cards.className).toContain("tracking-[0.22em]");
    expect(cards.className).toContain("uppercase");
  });

  it("reports the clicked option's value", () => {
    const onChange = render("cards");
    act(() => buttons()[1].click());
    expect(onChange).toHaveBeenCalledWith("fleet");
  });

  // the fill is one element that travels, not a background that jumps between
  // two — that is the whole reason the widths are measured
  it("carries the fill on a single travelling element", () => {
    render("cards");
    expect(
      container.querySelectorAll('[data-testid="segmented-fill"]'),
    ).toHaveLength(1);
    for (const b of buttons())
      expect(b.className).not.toContain("bg-accent/15");
  });

  it("moves the fill to the option that became active", () => {
    // jsdom reports 0 for every offset, so drive the measurement by hand
    Object.defineProperty(HTMLElement.prototype, "offsetLeft", {
      configurable: true,
      get(this: HTMLElement) {
        return this.getAttribute("data-on") ? 40 : 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      get: () => 55,
    });
    render("fleet");
    const fill = container.querySelector(
      '[data-testid="segmented-fill"]',
    ) as HTMLElement;
    expect(fill.style.left).toBe("40px");
    expect(fill.style.width).toBe("55px");
  });

  it("places a stretched fill by fraction, so a resize keeps it aligned", () => {
    act(() => {
      root.render(
        <Segmented
          options={OPTIONS}
          value="fleet"
          onChange={vi.fn()}
          strip="fill"
        />,
      );
    });
    const fill = container.querySelector(
      '[data-testid="segmented-fill"]',
    ) as HTMLElement;
    expect(fill.style.left).toBe("50%");
    expect(fill.style.width).toBe("50%");
    for (const b of buttons()) expect(b.className).toContain("flex-1");
  });

  it("sizes a fitted strip's options to their labels, with a measured fill", () => {
    act(() => {
      root.render(
        <Segmented
          options={OPTIONS}
          value="fleet"
          onChange={vi.fn()}
          strip="fit"
        />,
      );
    });
    for (const b of buttons()) {
      expect(b.className).not.toContain("flex-1");
      expect(b.className).not.toContain("min-w-0");
    }
    const fill = container.querySelector(
      '[data-testid="segmented-fill"]',
    ) as HTMLElement;
    expect(fill.style.left).not.toContain("%");
  });

  describe("scrolling strip", () => {
    const THREE = [
      { value: "a", label: "A" },
      { value: "b", label: "B" },
      { value: "c", label: "C" },
    ];
    const FOUR = [...THREE, { value: "d", label: "D" }];

    const show = (
      options: { value: string; label: string }[],
      value: string,
      strip: "fill" | "fit" | null = "fill",
    ) =>
      act(() => {
        root.render(
          <Segmented
            options={options}
            value={value}
            onChange={vi.fn()}
            strip={strip ?? undefined}
          />,
        );
      });
    // own properties shadow any prototype stub another test left behind
    const stub = (el: Element, props: Record<string, number>) => {
      for (const [k, v] of Object.entries(props))
        Object.defineProperty(el, k, {
          configurable: true,
          writable: true,
          value: v,
        });
    };
    const scroller = () =>
      container.querySelector(
        '[data-testid="segmented-scroller"]',
      ) as HTMLElement;

    it("wraps a filled strip in a scroller whose track is at least N x 180px", () => {
      show(THREE, "a");
      const s = scroller();
      expect(s.className).toContain("flex");
      expect(s.className).toContain("select-none");
      expect(s.className).toContain("border-l");
      const track = s.firstElementChild as HTMLElement;
      expect(track.style.minWidth).toBe("max(100%, 540px)");
      expect(track.className).toContain("flex-1");
      expect(track.className).not.toContain("border-l");
      for (const b of buttons())
        expect(b.className).toContain("whitespace-nowrap");
    });

    it("gives fitted and plain controls no scroller", () => {
      show(THREE, "a", "fit");
      expect(scroller()).toBeNull();
      show(THREE, "a", null);
      expect(scroller()).toBeNull();
    });

    it("scrolls the active tab into view past the right edge", () => {
      show(THREE, "a");
      stub(scroller(), { clientWidth: 200, scrollLeft: 0 });
      stub(buttons()[2], { offsetLeft: 360, offsetWidth: 180 });
      show(THREE, "c");
      expect(scroller().scrollLeft).toBe(340);
    });

    it("scrolls the active tab into view past the left edge", () => {
      show(THREE, "c");
      stub(scroller(), { clientWidth: 200, scrollLeft: 400 });
      stub(buttons()[0], { offsetLeft: 0, offsetWidth: 180 });
      show(THREE, "a");
      expect(scroller().scrollLeft).toBe(0);
    });

    it("scrolls into view when a tab is added", () => {
      show(THREE, "a");
      stub(scroller(), { clientWidth: 200, scrollLeft: 0 });
      show(FOUR, "a");
      // the new tab does not change the active one, so stub it afterwards
      stub(buttons()[0], { offsetLeft: 540, offsetWidth: 180 });
      show([...FOUR, { value: "e", label: "E" }], "a");
      expect(scroller().scrollLeft).toBe(520);
    });

    it("does not snap back when only a tab's status changes", () => {
      show(THREE, "a");
      stub(scroller(), { clientWidth: 200, scrollLeft: 0 });
      stub(buttons()[0], { offsetLeft: 0, offsetWidth: 180 });
      scroller().scrollLeft = 300;
      show(
        THREE.map((o) => ({ ...o })),
        "a",
      );
      expect(scroller().scrollLeft).toBe(300);
    });

    it("leaves scroll alone when no option is active", () => {
      show(THREE, "a");
      stub(scroller(), { clientWidth: 200, scrollLeft: 50 });
      show(THREE, "zzz");
      expect(scroller().scrollLeft).toBe(50);
    });

    describe("wheel and drag", () => {
      const OVERFLOW = { scrollWidth: 600, clientWidth: 200, scrollLeft: 0 };
      const FIT = { scrollWidth: 200, clientWidth: 200, scrollLeft: 0 };
      const setup = (dims = OVERFLOW) => {
        const onChange = vi.fn();
        act(() => {
          root.render(
            <Segmented
              options={THREE}
              value="a"
              onChange={onChange}
              strip="fill"
            />,
          );
        });
        stub(scroller(), dims);
        return onChange;
      };
      const wheel = (init: WheelEventInit) => {
        const e = new WheelEvent("wheel", {
          bubbles: true,
          cancelable: true,
          ...init,
        });
        act(() => {
          scroller().dispatchEvent(e);
        });
        return e;
      };
      const ptr = (
        type: string,
        target: EventTarget,
        clientX: number,
        button = 0,
      ) =>
        act(() => {
          target.dispatchEvent(
            new MouseEvent(type, { bubbles: true, clientX, button }),
          );
        });
      const click = (el: HTMLElement) => act(() => el.click());

      it("scrolls sideways on a vertical wheel when the row overflows", () => {
        setup();
        const e = wheel({ deltaY: 100 });
        expect(scroller().scrollLeft).toBe(100);
        expect(e.defaultPrevented).toBe(true);
      });

      it("scales a line-mode wheel", () => {
        setup();
        wheel({ deltaY: 3, deltaMode: 1 });
        expect(scroller().scrollLeft).toBe(48);
      });

      it("leaves the wheel alone when the row does not overflow", () => {
        setup(FIT);
        const e = wheel({ deltaY: 100 });
        expect(e.defaultPrevented).toBe(false);
        expect(scroller().scrollLeft).toBe(0);
      });

      it("leaves a mostly sideways swipe to the browser", () => {
        setup();
        const e = wheel({ deltaX: 50, deltaY: 3 });
        expect(e.defaultPrevented).toBe(false);
      });

      it("drags the row and does not select the tab it started on", () => {
        const onChange = setup();
        const b = buttons()[1];
        ptr("pointerdown", b, 100);
        ptr("pointermove", window, 60);
        ptr("pointerup", window, 60);
        click(b);
        expect(scroller().scrollLeft).toBe(40);
        expect(onChange).not.toHaveBeenCalled();
      });

      it("still selects on a short press", () => {
        const onChange = setup();
        const b = buttons()[1];
        ptr("pointerdown", b, 100);
        ptr("pointermove", window, 98);
        ptr("pointerup", window, 98);
        click(b);
        expect(onChange).toHaveBeenCalledWith("b");
      });

      it("does not arm a drag when the row does not overflow", () => {
        const onChange = setup(FIT);
        const b = buttons()[1];
        ptr("pointerdown", b, 100);
        ptr("pointermove", window, 95);
        ptr("pointerup", window, 95);
        click(b);
        expect(onChange).toHaveBeenCalledWith("b");
      });

      it("a cancelled drag does not swallow the next click", () => {
        const onChange = setup();
        const b = buttons()[1];
        ptr("pointerdown", b, 100);
        ptr("pointermove", window, 80);
        ptr("pointercancel", window, 80);
        ptr("pointerdown", b, 80);
        ptr("pointerup", window, 80);
        click(b);
        expect(onChange).toHaveBeenCalledWith("b");
      });

      it("a cancelled drag stops following the mouse", () => {
        setup();
        ptr("pointerdown", buttons()[1], 100);
        ptr("pointermove", window, 80);
        ptr("pointercancel", window, 80);
        const after = scroller().scrollLeft;
        ptr("pointermove", window, 20);
        expect(scroller().scrollLeft).toBe(after);
      });

      it("ignores a non-primary button", () => {
        setup();
        ptr("pointerdown", buttons()[1], 100, 2);
        ptr("pointermove", window, 60);
        expect(scroller().scrollLeft).toBe(0);
      });

      it("drops its window listeners on unmount mid-drag", () => {
        setup();
        ptr("pointerdown", buttons()[1], 100);
        const s = scroller();
        act(() => root.unmount());
        expect(() => ptr("pointermove", window, 60)).not.toThrow();
        expect(s.scrollLeft).toBe(0);
        act(() => {
          root = createRoot(container);
        });
      });
    });
  });

  it("renders on the server, where nothing can be measured", () => {
    const html = renderToStaticMarkup(
      <Segmented options={OPTIONS} value="cards" onChange={vi.fn()} />,
    );
    expect(html).toContain("Cards");
    expect(html).not.toContain("segmented-fill");
  });
});
