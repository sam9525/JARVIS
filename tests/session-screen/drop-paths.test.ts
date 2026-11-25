import { describe, expect, it } from "vitest";
import { dropInsertion } from "../../src/renderer/session-screen/drop-paths";

describe("dropInsertion", () => {
  it("returns a plain path followed by a space", () => {
    expect(dropInsertion(["C:/a.png"])).toBe("C:/a.png ");
  });

  it("quotes only the paths that contain a space", () => {
    expect(dropInsertion(["C:/My Docs/a b.png", "D:/x.txt"])).toBe(
      '"C:/My Docs/a b.png" D:/x.txt ',
    );
  });

  it("returns an empty string for no paths", () => {
    expect(dropInsertion([])).toBe("");
  });
});
