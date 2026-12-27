import { describe, expect, it } from "vitest";
import { DRAG_MS, ShareRetreat } from "src/js/share-retreat";
import {
  BIT_STEP_MS,
  FLIGHT_MS,
  MAX_FLIGHT_MS,
  slotsFor,
} from "src/js/share-transfer";

const n = (b: string) => (b ? parseInt(b, 2) : 0);

describe("ShareRetreat", () => {
  it("subtracts from delivered, flies back, adds to owed", () => {
    // 12 of 16 delivered; the latest share (4) goes back.
    const r = new ShareRetreat(
      16,
      12,
      [{ value: 4, atMs: 1000, flightMs: 200 }],
      0
    );
    expect(r.endLeft).toBe(8);
    const f0 = r.frame(0);
    // 1100 - 100: one digit changes, so it leaves at once.
    expect(n(f0.right)).toBe(8);
    expect(n(f0.left)).toBe(4);
    expect(f0.flights).toHaveLength(1);
    expect(f0.flights[0].bits).toBe("100");
    // Leaves under the delivered side's first digit, heads to the owed side.
    expect(f0.flights[0].x).toBe(slotsFor(16) - 4);
    const mid = r.frame(100).flights[0].x;
    expect(mid).toBeLessThan(slotsFor(16) - 4);
    expect(mid).toBeGreaterThan(0);
    expect(r.moving(100)).toBe(true);
    // Lands at 200 ms; 100 + 100 = 1000 flips its new top digit with
    // the one below, at once.
    expect(r.frame(199).flights).toHaveLength(1);
    const end = r.frame(200);
    expect(end.flights).toHaveLength(0);
    expect(n(end.left)).toBe(8);
    expect(n(end.right)).toBe(8);
    expect(r.moving(200)).toBe(false);
  });

  it("keeps recorded spacing, squeezed into DRAG_MS, latest first", () => {
    const r = new ShareRetreat(
      64,
      3,
      [
        { value: 1, atMs: 100_000, flightMs: 0 },
        { value: 1, atMs: 50_000, flightMs: 0 },
        { value: 1, atMs: 0, flightMs: 0 },
      ],
      0
    );
    // Unknown flight -> FLIGHT_MS; departures at 0, DRAG_MS/2, DRAG_MS.
    expect(r.frame(10).flights).toHaveLength(1);
    expect(r.frame(FLIGHT_MS + 10).flights).toHaveLength(0);
    // The second (10 - 1: two digits) leaves one step after it starts.
    expect(r.frame(DRAG_MS / 2 + 10).flights).toHaveLength(0);
    expect(r.frame(DRAG_MS / 2 + BIT_STEP_MS + 10).flights).toHaveLength(1);
    // Owed steps up 61 -> 62 -> 63 -> 64 as each lands.
    expect(n(r.frame(FLIGHT_MS + BIT_STEP_MS + 10).left)).toBe(62);
    expect(r.frame(DRAG_MS + FLIGHT_MS + 10).flights).toHaveLength(0);
    expect(n(r.frame(1e6).left)).toBe(64);
    expect(r.frame(1e6).right).toBe("");
  });

  it("skips shares bigger than what's delivered and clamps flights", () => {
    const r = new ShareRetreat(
      8,
      2,
      [
        { value: 2, atMs: 10, flightMs: 1e9 },
        { value: 5, atMs: 5, flightMs: 10 },
      ],
      0
    );
    expect(r.endLeft).toBe(8);
    // Each share's landing on the owed side (none for the skipped one).
    expect(r.lands).toHaveLength(2);
    expect(r.lands[0]).toBeGreaterThanOrEqual(MAX_FLIGHT_MS);
    expect(r.lands[1]).toBeNaN();
    expect(r.frame(MAX_FLIGHT_MS - 1).flights).toHaveLength(1);
    expect(r.frame(MAX_FLIGHT_MS + 1).flights).toHaveLength(0);
  });

  it("lets sums overlap, so close shares don't queue", () => {
    // 7 -> 6 -> 5 back from 7 delivered, 1 ms apart: 111 - 1 flips one
    // digit, 110 - 1 flips two (70 ms). The second starts 1 ms after the
    // first, not after it ends.
    const r = new ShareRetreat(
      8,
      7,
      [
        { value: 1, atMs: 2, flightMs: 100 },
        { value: 1, atMs: 1, flightMs: 100 },
      ],
      0
    );
    expect(r.frame(0).flights).toHaveLength(1);
    expect(r.frame(BIT_STEP_MS + 2).flights).toHaveLength(2);
    expect(r.moving(1000)).toBe(false);
    expect(n(r.frame(1000).left)).toBe(3);
  });

  it("nothing to send back: still", () => {
    const r = new ShareRetreat(8, 4, [], 0);
    expect(r.moving(0)).toBe(false);
    expect(n(r.frame(0).left)).toBe(4);
    expect(n(r.frame(0).right)).toBe(4);
  });
});
