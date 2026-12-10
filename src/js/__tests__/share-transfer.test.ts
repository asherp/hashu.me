import { describe, expect, it } from "vitest";
import {
  FLIGHT_MS,
  MAX_FLIGHT_MS,
  MAX_LAG_MS,
  MIN_FLIGHT_MS,
  MIN_SLOTS,
  ShareTransfer,
  partialSum,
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

describe("partialSum", () => {
  const op = (value: number, startMs = 0, durationMs = 400) => ({
    value,
    startMs,
    durationMs,
  });
  const at = (base: number, ops: any[], sign: 1 | -1, t: number) =>
    partialSum(base, ops, sign, t).toString(2);

  it("subtracts one digit at a time from the lowest bit", () => {
    // 1000 - 1 = 0111 touches 4 digits: one per 100 ms. The borrow isn't
    // drawn; the top digit clears last, which drops it.
    const steps = [0, 100, 200, 300, 400].map((t) => at(8, [op(1)], -1, t));
    expect(steps).toEqual(["1000", "1001", "1011", "1111", "111"]);
  });

  it("adds one digit at a time from the lowest bit", () => {
    // 0111 + 1 = 1000: the carry runs through, then the new top digit.
    const steps = [0, 100, 200, 300, 400].map((t) => at(7, [op(1)], 1, t));
    expect(steps).toEqual(["111", "110", "100", "0", "1000"]);
  });

  it("paces by the digits touched, so every sum takes the same time", () => {
    // 1001 + 110 = 1111 touches 3 digits: digit j at (j + 1) × 400/3 ms.
    expect(at(9, [op(6)], 1, 266)).toBe("1001");
    expect(at(9, [op(6)], 1, 267)).toBe("1011");
    expect(at(9, [op(6)], 1, 399)).toBe("1011");
    expect(at(9, [op(6)], 1, 400)).toBe("1111");
  });

  it("runs overlapping sums one after another, digit by digit", () => {
    // 0 + 1 + 1: the second can't pass the first.
    const ops = [op(1, 0, 400), op(1, 100, 100)];
    expect(at(0, ops, 1, 150)).toBe("0");
    expect(at(0, ops, 1, 400)).toBe("10");
    // Not started yet: nothing changes.
    expect(at(5, [op(1, 1000)], -1, 0)).toBe("101");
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
    m.arrive(1024, 112.9, 2000);
    // It starts subtracting now and leaves one crossing later.
    expect(m.flights.map((f) => [f.value, f.bornMs])).toEqual([
      [12, 2000 + FLIGHT_MS],
    ]);
    // A share under 1 TiH moves nothing yet; the next carries it.
    m.arrive(1024, 112.95, 2400);
    expect(m.flights).toHaveLength(1);
    m.arrive(1024, 130, 5400);
    expect(m.flights.map((f) => f.value)).toEqual([12, 18]);
    conserved(m);
    // Without the mine's timing each crosses in the assumed flight time,
    // after its subtraction and before its addition, as long each.
    m.step(5400 + 2 * FLIGHT_MS - 1);
    expect(m.right).toBe(112);
    expect(m.step(5400 + 3 * FLIGHT_MS - 1)).toBe(true);
    expect(m.right).toBe(130);
    expect(m.step(5400 + 3 * FLIGHT_MS)).toBe(false);
    expect([m.left, m.right]).toEqual([894, 130]);
    expect([m.leftBase, m.rightBase]).toEqual([894, 130]);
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
    m.step(FLIGHT_MS);
    // 1024 - 4 = 1020 is 10 bits once its leading zero has gone, 4 is 3:
    // it leaves from slot 7 (lowest bits lined up) and lands on 44.
    expect(m.flights[0]).toMatchObject({ value: 4, from: 7, to: 44 });
    // Highest bit first, like what's owed; the delivered side stays
    // lowest bit first.
    expect(m.frame(FLIGHT_MS).flights[0]).toEqual({ bits: "100", x: 7 });
    // Steady speed: halfway at half time.
    expect(m.frame(FLIGHT_MS * 1.5).flights[0].x).toBe(25.5);
    expect(m.frame(FLIGHT_MS * 3).flights[0].x).toBe(44);
    expect(m.frame(-5).flights[0].x).toBe(7);
    expect(m.step(2 * FLIGHT_MS - 1)).toBe(true);
    expect(m.right).toBe(0);
    expect(m.frame(2 * FLIGHT_MS - 1).right).toBe("");
    // The first share onto an empty delivered side shows whole the
    // moment it lands, not digit by digit.
    expect(m.step(2 * FLIGHT_MS)).toBe(false);
    expect(m.right).toBe(4);
    expect([m.rightBase, m.adds.length]).toEqual([4, 0]);
    expect(m.frame(2 * FLIGHT_MS).right).toBe("001");
  });

  it("adds later shares digit by digit after the first lands whole", () => {
    const m = new ShareTransfer();
    m.update(1024, 0);
    m.arrive(1024, 7, 0);
    m.step(2 * FLIGHT_MS);
    expect(m.frame(2 * FLIGHT_MS).right).toBe("111");
    m.arrive(1024, 8, 3 * FLIGHT_MS);
    m.step(5 * FLIGHT_MS);
    // 111 + 1 = 1000 touches 4 digits: the carry runs through first.
    expect(m.adds).toHaveLength(1);
    expect(m.frame(5 * FLIGHT_MS).right).toBe("111");
    expect(m.frame(5 * FLIGHT_MS + FLIGHT_MS / 4).right).toBe("011");
    expect(m.step(6 * FLIGHT_MS)).toBe(false);
    expect(m.frame(6 * FLIGHT_MS).right).toBe("0001");
  });

  it("crosses in the assumed flight time without the mine's timing", () => {
    const m = new ShareTransfer();
    m.update(4096, 0);
    m.arrive(4096, 512, 0);
    m.arrive(4096, 1024, 4000);
    m.arrive(4096, 1100, 4010 + 10 * 60_000);
    // Whatever the gap between them.
    expect(m.flights.map((f) => f.durationMs)).toEqual([
      FLIGHT_MS,
      FLIGHT_MS,
      FLIGHT_MS,
    ]);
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

    it("lands each share at its accepted time, subtracting and adding around its crossing", () => {
      const m = new ShareTransfer();
      m.update(4096, 0);
      // Accepted at 0, seen at 1000, taking 5 s to cross: its subtraction
      // (5 s) starts now, so the bar plays 10 s behind; it leaves at 6000
      // and lands at 11000.
      m.arrive(4096, 100, 1000, true, at(0, 5000));
      expect(m.lagMs).toBe(10_000);
      expect(m.flights[0]).toMatchObject({
        bornMs: 6000,
        durationMs: 5000,
        launched: false,
        subtracting: true,
      });
      // Accepted 2 s later, taking 3 s: it lands 2 s after the first (at
      // 13000), leaves at 10000 and starts subtracting at 7000.
      m.arrive(4096, 300, 3000, true, at(2000, 3000));
      expect(m.flights[1]).toMatchObject({
        bornMs: 10_000,
        durationMs: 3000,
        launched: false,
        subtracting: false,
      });
      // Mid-subtraction: 4096 - 100 = 3996 touches 13 digits, 2/5 of the
      // way through the low 5 are done; the rest still show 4096.
      m.step(3000);
      expect(m.left).toBe(4096);
      expect(m.frame(3000).left).toBe("1000000011100");
      expect(m.frame(3000).flights).toHaveLength(0);
      conserved(m);
      // Done when it leaves: the leading zeros are gone.
      m.step(6000);
      expect(m.left).toBe(3996);
      expect(m.frame(6000).left).toBe((3996).toString(2));
      expect(m.frame(6000).flights).toHaveLength(1);
      conserved(m);
      // From 10000 both are in the air at once.
      m.step(7000);
      expect(m.subs).toHaveLength(1);
      m.step(10_000);
      expect(m.left).toBe(3796);
      expect(m.frame(10_500).flights).toHaveLength(2);
      conserved(m);
      // The first lands at 11000, the second at 13000; each addition then
      // takes its crossing time.
      m.step(10_999);
      expect(m.right).toBe(0);
      m.step(11_000);
      expect(m.right).toBe(100);
      expect(m.step(12_999)).toBe(true);
      m.step(13_000);
      expect(m.right).toBe(300);
      expect(m.step(15_999)).toBe(true);
      expect(m.step(16_000)).toBe(false);
      expect([m.left, m.right, m.leftBase, m.rightBase]).toEqual([
        3796, 300, 3796, 300,
      ]);
      expect(m.frame(16_000).right).toBe("001101001");
    });

    it("keeps a round-trip flight as is, between one frame and a minute", () => {
      const m = new ShareTransfer();
      m.update(4096, 0);
      m.arrive(4096, 1, 0, true, at(0, 120));
      m.arrive(4096, 2, 1000, true, at(1000, 0));
      m.arrive(4096, 4, 2000, true, at(2000, 999_999));
      expect(m.flights.map((f) => f.durationMs)).toEqual([
        120,
        MIN_FLIGHT_MS,
        MAX_FLIGHT_MS,
      ]);
    });

    it("plays further behind when a share needs longer to cross", () => {
      const m = new ShareTransfer();
      m.update(4096, 0);
      m.arrive(4096, 100, 0, true, at(0, 2000));
      expect(m.lagMs).toBe(4000);
      // A share that takes 10 s, seen 500 ms after it was accepted.
      m.arrive(4096, 200, 1500, true, at(1000, 10_000));
      expect(m.lagMs).toBe(20_500);
      // It starts subtracting now, leaves 10 s later and lands 10 s after
      // that; the spacing behind live stays for every later share.
      expect(m.flights[1]).toMatchObject({
        bornMs: 11_500,
        durationMs: 10_000,
        subtracting: true,
      });
      m.arrive(4096, 300, 3000, true, at(3000, 1000));
      expect(m.flights[2].bornMs + m.flights[2].durationMs).toBe(23_500);
    });

    it("draws faster shares behind slower ones", () => {
      const m = new ShareTransfer();
      m.update(4096, 0);
      // Shares of 1, 2 and 4 TiH taking 10 s, 2 s and 5 s to cross: by
      // 19 s all three are in the air.
      m.arrive(4096, 1, 0, true, at(0, 10_000));
      m.arrive(4096, 3, 100, true, at(100, 2_000));
      m.arrive(4096, 7, 200, true, at(200, 5_000));
      m.step(19_000);
      expect(m.flights.map((f) => [f.durationMs, f.launched])).toEqual([
        [10_000, true],
        [2_000, true],
        [5_000, true],
      ]);
      // SVG paints in order: fastest first (behind), slowest last (on top).
      expect(m.frame(19_000).flights.map((f) => f.bits)).toEqual([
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
      expect(m.lagMs).toBe(4000);
      // It starts subtracting now.
      expect(m.flights[1].bornMs - m.flights[1].durationMs).toBe(
        MAX_LAG_MS + 5000
      );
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
