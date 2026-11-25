import { describe, expect, it } from "vitest";
import { dropInsertion } from "../../src/renderer/session-screen/drop-paths";

describe("dropInsertion", () => {
  it("returns a plain path followed by a space", () => {
    expect(dropInsertion(["C:/a.png"])).toBe("C:/a.png ");
  });

  it("quotes only the paths that contain whitespace", () => {
    expect(dropInsertion(["C:/My Docs/a b.png", "D:/x.txt"])).toBe(
      '"C:/My Docs/a b.png" D:/x.txt ',
    );
  });

  it("quotes a path with a tab", () => {
    expect(dropInsertion(["C:/a\tb.png"])).toBe('"C:/a\tb.png" ');
  });

  it("drops empty paths", () => {
    expect(dropInsertion([""])).toBe("");
    expect(dropInsertion(["", "a.png"])).toBe("a.png ");
  });

  it("returns an empty string for no paths", () => {
    expect(dropInsertion([])).toBe("");
  });
});
