// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import useProgressProject from "../../src/renderer/progress/use-progress-project";
import type { Workspace } from "../../src/shared/types";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const ws = (over: Partial<Workspace> = {}): Workspace => ({
  id: "p",
  name: "proj",
  rootPath: "/p",
  kind: "code",
  sourceId: "gitnexus",
  ...over,
});

const a = ws({ id: "a", name: "A" });
const b = ws({ id: "b", name: "B" });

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

interface Result {
  project: Workspace | null;
  pick(id: string): void;
}

let latest: Result;

function Harness(props: {
  fleet: Workspace[];
  active: Workspace | null | undefined;
  showHome: boolean;
  onNoProject: () => void;
}) {
  latest = useProgressProject(
    props.fleet,
    props.active,
    props.showHome,
    props.onNoProject,
  );
  return null;
}

const render = (
  fleet: Workspace[],
  active: Workspace | null | undefined,
  showHome: boolean,
  onNoProject: () => void = () => undefined,
) =>
  act(() => {
    root.render(
      <Harness
        fleet={fleet}
        active={active}
        showHome={showHome}
        onNoProject={onNoProject}
      />,
    );
  });

describe("useProgressProject", () => {
  it("is the active project outside Home", () => {
    render([a, b], a, false);
    expect(latest.project).toBe(a);
  });

  it("is nothing outside Home for the main agent or Scratch", () => {
    render([a, b], ws({ isSelf: true }), false);
    expect(latest.project).toBeNull();
    render([a, b], ws({ isScratch: true }), false);
    expect(latest.project).toBeNull();
  });

  it("is the first fleet project on Home with no pick", () => {
    render([a, b], null, true);
    expect(latest.project).toBe(a);
  });

  it("follows the pick on Home", () => {
    render([a, b], null, true);
    act(() => {
      latest.pick("b");
    });
    expect(latest.project).toBe(b);
  });

  it("seeds the pick from the project you leave", () => {
    render([a, b], b, false);
    render([a, b], null, true);
    expect(latest.project).toBe(b);
  });

  it("clears a pick that left the fleet", () => {
    render([a, b], null, true);
    act(() => {
      latest.pick("b");
    });
    expect(latest.project).toBe(b);
    render([a], null, true);
    expect(latest.project).toBe(a);
    render([a, b], null, true);
    expect(latest.project).toBe(a);
  });

  it("reports when there is no project", () => {
    const onNoProject = vi.fn();
    render([a, b], null, true, onNoProject);
    expect(onNoProject).not.toHaveBeenCalled();
    render([], null, true, onNoProject);
    expect(onNoProject).toHaveBeenCalled();
    expect(latest.project).toBeNull();
  });
});
