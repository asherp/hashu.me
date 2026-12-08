import { describe, expect, it } from "vitest";
import {
  FLIGHT_MS,
  MAX_FLIGHT_MS,
  MAX_LAG_MS,
  MIN_FLIGHT_MS,
  MIN_EXACT_FLIGHT_MS,
  MIN_SLOTS,
  ShareTransfer,
  slotsFor,
} from "src/js/share-transfer";

/** Steps `m` every 50 ms from `from` to `to`; returns the last result. */
function run(m: ShareTransfer, from: number, to: number): boolean {
  let moving = false;
  for (let t = from; t <= to; t += 50) moving = m.step(t);
  return moving;
}

/** Nothing is created or lost: owed + moving + delivered = total (a
 * share that hasn't left yet is still owed). */
function conserved(m: ShareTransfer) {
  const moving = m.flights
    .filter((f) => f.launched)
    .reduce((a, f) => a + f.value, 0);
  expect(m.left + moving + m.right).toBe(m.total);
}

describe("slotsFor", () => {
  it("leaves room for both piles and a gap", () => {
    expect(slotsFor(0)).toBe(MIN_SLOTS);
    expect(slotsFor(1024)).toBe(MIN_SLOTS);
    // 2^30 needs 31 bits each side.
    expect(slotsFor(2 ** 30)).toBe(65);
  });
});

describe("ShareTransfer", () => {
  it("starts on the mine's numbers without animating them", () => {
    const m = new ShareTransfer();
    m.update(4096, 1024);
    expect([m.total, m.left, m.right]).toEqual([4096, 3072, 1024]);
    expect(m.step(0)).toBe(false);
    const f = m.frame(0);
    expect(f.left).toBe((3072).toString(2));
    // Delivered is drawn lowest bit first.
    expect(f.right).toBe("00000000001");
    expect(f.flights).toEqual([]);
  });

  it("cleans up bad and out-of-range numbers", () => {
    const m = new ShareTransfer();
    m.update(NaN, 5);
    expect([m.total, m.left, m.right]).toEqual([0, 0, 0]);
    expect(m.frame(0)).toMatchObject({ left: "", right: "" });
    m.update(100.7, 250);
    expect([m.total, m.left, m.right]).toEqual([100, 0, 100]);
    m.update(100, -3);
    expect([m.total, m.left, m.right]).toEqual([100, 100, 0]);
  });

  it("never invents shares: a polled number is a jump", () => {
    const m = new ShareTransfer();
    m.update(4096, 0);
    m.update(4096, 2048);
    expect([m.left, m.right, m.flights.length]).toEqual([2048, 2048, 0]);
    m.update(4096, 100);
    expect(m.right).toBe(100);
  });

  it("while shares drive it, only a first report or a new total counts", () => {
    const m = new ShareTransfer();
    m.update(4096, 1000, true);
    expect(m.right).toBe(1000);
    m.arrive(4096, 1100, 0);
    // An older or newer poll: the shares bring the number.
    m.update(4096, 1050, true);
    m.update(4096, 1300, true);
    expect(m.flights.map((f) => f.value)).toEqual([100]);
    conserved(m);
    m.update(8192, 1300, true);
    expect([m.total, m.right, m.flights.length]).toEqual([8192, 1300, 0]);
  });

  it("sends each real share the moment it arrives, sized by what it added", () => {
    const m = new ShareTransfer();
    // Before any report it jumps.
    m.arrive(1024, 100, 0);
    expect([m.left, m.right, m.flights.length]).toEqual([924, 100, 0]);
    expect(m.lastGapMs).toBeNull();
    m.arrive(1024, 112.9, 2000);
    expect(m.flights.map((f) => [f.value, f.bornMs])).toEqual([[12, 2000]]);
    expect(m.lastGapMs).toBe(2000);
    // A share under 1 TiH moves nothing yet; the next carries it.
    m.arrive(1024, 112.95, 2400);
    expect(m.flights).toHaveLength(1);
    m.arrive(1024, 130, 5400);
    expect(m.flights.map((f) => f.value)).toEqual([12, 18]);
    expect(m.lastGapMs).toBe(3000);
    conserved(m);
    // The last one takes its 3 s gap to cross.
    expect(run(m, 5400, 5400 + 2999)).toBe(true);
    expect(run(m, 5400, 5400 + 3000)).toBe(false);
    expect([m.left, m.right]).toEqual([894, 130]);
  });

  it("jumps on a share for a new total or with reduced motion", () => {
    const m = new ShareTransfer();
    m.update(1024, 100);
    m.arrive(2048, 300, 10);
    expect([m.total, m.right, m.flights.length]).toEqual([2048, 300, 0]);
    m.arrive(2048, 400, 20, false);
    expect([m.right, m.flights.length]).toEqual([400, 0]);
  });

  it("flies shares from the low end of what's owed to the far right", () => {
    const m = new ShareTransfer();
    m.update(1024, 0);
    m.arrive(1024, 4, 0);
    // 1024 is 11 bits, 4 is 3: it leaves from slot 8 and lands on 44.
    expect(m.flights[0]).toMatchObject({ value: 4, from: 8, to: 44 });
    // Highest bit first, like what's owed; the delivered side stays
    // lowest bit first.
    expect(m.frame(0).flights[0]).toEqual({ bits: "100", x: 8 });
    // Steady speed: halfway at half time.
    expect(m.frame(FLIGHT_MS / 2).flights[0].x).toBe(26);
    expect(m.frame(FLIGHT_MS * 2).flights[0].x).toBe(44);
    expect(m.frame(-5).flights[0].x).toBe(8);
    expect(m.step(FLIGHT_MS - 1)).toBe(true);
    expect(m.step(FLIGHT_MS)).toBe(false);
    expect(m.right).toBe(4);
  });

  it("takes as long to cross as the real gap before each share", () => {
    const m = new ShareTransfer();
    m.update(4096, 0);
    m.arrive(4096, 512, 0);
    // No gap yet: the default.
    expect(m.flights[0].durationMs).toBe(FLIGHT_MS);
    m.arrive(4096, 1024, 4000);
    expect(m.flights[1].durationMs).toBe(4000);
    // Still moving at 3.9 s after leaving, landed at 4 s.
    expect(m.step(4000 + 3900)).toBe(true);
    expect(m.step(4000 + 4000)).toBe(false);
    expect(m.right).toBe(1024);
    // Kept to a visible, bounded range.
    m.arrive(4096, 1100, 4010);
    expect(m.flights[0].durationMs).toBe(MIN_FLIGHT_MS);
    m.arrive(4096, 1200, 4010 + 10 * 60_000);
    expect(m.flights[1].durationMs).toBe(MAX_FLIGHT_MS);
  });

  it("lands each share where the delivered side starts", () => {
    const m = new ShareTransfer();
    m.update(4096, 1000);
    m.arrive(4096, 1003, 0);
    // 4096 needs 47 slots; 1003 is 10 bits, so the pile starts at 37.
    expect(m.flights[0]).toMatchObject({ value: 3, to: 37 });
  });

  describe("with the mine's timing", () => {
    /** The mine's clock: share i accepted at T0 + accepted. */
    const T0 = 1_700_000_000_000;
    const at = (acceptedMs: number, travelMs: number) => ({
      acceptedMs: T0 + acceptedMs,
      travelMs,
    });

    it("lands each share at its accepted time, leaving its find time earlier", () => {
      const m = new ShareTransfer();
      m.update(4096, 0);
      // Accepted at 0, seen at 1000, expected to take 5 s: the bar plays
      // 5 s behind, so it leaves now and lands at 6000.
      m.arrive(4096, 100, 1000, true, at(0, 5000));
      expect(m.lagMs).toBe(5000);
      expect(m.flights[0]).toMatchObject({
        bornMs: 1000,
        durationMs: 5000,
        launched: true,
      });
      // Accepted 2 s later, expected to take 3 s: it lands 2 s after the
      // first (at 8000), so it leaves at 5000, not when it arrived.
      m.arrive(4096, 300, 3000, true, at(2000, 3000));
      expect(m.flights[1]).toMatchObject({
        bornMs: 5000,
        durationMs: 3000,
        launched: false,
      });
      // Not left yet: still owed, not drawn.
      expect(m.left).toBe(3996);
      expect(m.frame(3000).flights).toHaveLength(1);
      conserved(m);
      // From 5000 both are in the air at once.
      m.step(5000);
      expect(m.left).toBe(3796);
      expect(m.frame(5500).flights).toHaveLength(2);
      conserved(m);
      // The first lands at 6000, the second at 8000.
      m.step(5999);
      expect(m.right).toBe(0);
      m.step(6000);
      expect(m.right).toBe(100);
      expect(m.step(7999)).toBe(true);
      expect(m.step(8000)).toBe(false);
      expect([m.left, m.right]).toEqual([3796, 300]);
    });

    it("keeps a round-trip flight as is, above one frame", () => {
      const m = new ShareTransfer();
      m.update(4096, 0);
      const exact = (acceptedMs: number, travelMs: number) => ({
        ...at(acceptedMs, travelMs),
        exact: true,
      });
      m.arrive(4096, 1, 0, true, exact(0, 120));
      m.arrive(4096, 2, 1000, true, exact(1000, 0));
      m.arrive(4096, 4, 2000, true, exact(2000, 999_999));
      expect(m.flights.map((f) => f.durationMs)).toEqual([
        120,
        MIN_EXACT_FLIGHT_MS,
        MAX_FLIGHT_MS,
      ]);
      // A find time gets the usual floor.
      m.arrive(4096, 8, 3000, true, at(3000, 120));
      expect(m.flights[3].durationMs).toBe(MIN_FLIGHT_MS);
    });

    it("plays further behind when a share needs longer to cross", () => {
      const m = new ShareTransfer();
      m.update(4096, 0);
      m.arrive(4096, 100, 0, true, at(0, 2000));
      expect(m.lagMs).toBe(2000);
      // A share that takes 10 s, seen 500 ms after it was accepted.
      m.arrive(4096, 200, 1500, true, at(1000, 10_000));
      expect(m.lagMs).toBe(10_500);
      // It leaves now and lands 10 s later; the spacing behind live
      // stays for every later share.
      expect(m.flights[1]).toMatchObject({ bornMs: 1500, durationMs: 10_000 });
      m.arrive(4096, 300, 3000, true, at(3000, 1000));
      expect(m.flights[2].bornMs + m.flights[2].durationMs).toBe(13_500);
    });

    it("draws faster shares behind slower ones", () => {
      const m = new ShareTransfer();
      m.update(4096, 0);
      // Shares of 1, 2 and 4 TiH taking 10 s, 2 s and 5 s to cross: by
      // 9 s all three are in the air.
      m.arrive(4096, 1, 0, true, at(0, 10_000));
      m.arrive(4096, 3, 100, true, at(100, 2_000));
      m.arrive(4096, 7, 200, true, at(200, 5_000));
      m.step(9_000);
      expect(m.flights.map((f) => [f.durationMs, f.launched])).toEqual([
        [10_000, true],
        [2_000, true],
        [5_000, true],
      ]);
      // SVG paints in order: fastest first (behind), slowest last (on top).
      expect(m.frame(9_000).flights.map((f) => f.bits)).toEqual([
        "10",
        "100",
        "1",
      ]);
    });

    it("lands shares in the order the pool accepted them", () => {
      const m = new ShareTransfer();
      m.update(4096, 0);
      m.arrive(4096, 100, 0, true, at(5000, 5000));
      // Stamped earlier than the one before (clocks): it lands no sooner.
      m.arrive(4096, 200, 0, true, at(4000, 300));
      const lands = m.flights.map((f) => f.bornMs + f.durationMs);
      expect(lands[1]).toBe(lands[0]);
    });

    it("catches up instead of falling far behind", () => {
      const m = new ShareTransfer();
      m.update(4096, 0);
      m.arrive(4096, 100, 0, true, at(0, 1000));
      // Replayed long after it was accepted.
      m.arrive(4096, 200, MAX_LAG_MS + 5000, true, at(1000, 2000));
      expect(m.lagMs).toBe(2000);
      expect(m.flights[1].bornMs).toBe(MAX_LAG_MS + 5000);
    });

    it("keeps crossing times visible and bounded", () => {
      const m = new ShareTransfer();
      m.update(4096, 0);
      m.arrive(4096, 100, 0, true, at(0, 5));
      expect(m.flights[0].durationMs).toBe(MIN_FLIGHT_MS);
      m.arrive(4096, 200, 0, true, at(10, 10 * 60_000));
      expect(m.flights[1].durationMs).toBe(MAX_FLIGHT_MS);
    });

    it("a new total clears what was waiting to leave", () => {
      const m = new ShareTransfer();
      m.update(4096, 0);
      m.arrive(4096, 100, 0, true, at(0, 5000));
      m.arrive(4096, 200, 10, true, at(3000, 1000));
      m.update(8192, 200);
      expect([m.left, m.right, m.flights.length]).toEqual([7992, 200, 0]);
      m.arrive(8192, 300, 20, true, at(3100, 1000));
      expect(m.flights[0].launched).toBe(false);
      conserved(m);
    });
  });
});
