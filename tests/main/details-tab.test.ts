import { describe, expect, it } from "vitest";
import { DETAILS_LABEL, isDetailsTab } from "../../src/main/details-tab";
import { peerLabel } from "../../src/main/peer-host";
import { freeLabel } from "../../src/shared/session-key";

const WS = "d:/aero";
const second = freeLabel(DETAILS_LABEL, [DETAILS_LABEL], []);

describe("isDetailsTab", () => {
  it("knows the first details tab and a numbered one", () => {
    expect(isDetailsTab({ label: DETAILS_LABEL, peerOf: WS }, WS)).toBe(true);
    expect(isDetailsTab({ label: second, peerOf: WS }, WS)).toBe(true);
  });

  it("leaves a tab the user named details alone", () => {
    expect(isDetailsTab({ label: DETAILS_LABEL }, WS)).toBe(false);
  });

  it("leaves a peer alone, whoever opened it", () => {
    const ofMain = peerLabel("main", "claude", DETAILS_LABEL);
    expect(isDetailsTab({ label: ofMain, peerOf: WS }, WS)).toBe(false);
    expect(
      isDetailsTab({ label: DETAILS_LABEL, peerOf: `${WS}#first` }, WS),
    ).toBe(false);
  });
});
