import { describe, expect, it } from "vitest";
import {
  FLIGHT_MS,
  MAX_FLIGHT_MS,
  MAX_LAG_MS,
  MIN_FLIGHT_MS,
  MIN_SLOTS,
  BIT_STEP_MS,
  ShareTransfer,
  digitGroups,
  digitSpanMs,
  partialSum,
  slotsFor,
} from "src/js/share-transfer";

const S = BIT_STEP_MS;
/** How long the owed side takes to go a -> b, and the delivered side. */
const subMs = (a: number, b: number) => digitSpanMs(a, b, -1);
const addMs = (a: number, b: number) => digitSpanMs(a, b, 1);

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

describe("digitGroups", () => {
  const g = (a: number, b: number, sign: 1 | -1) =>
    digitGroups(BigInt(a), BigInt(b), sign);

  it("steps only through digits that change, lowest first", () => {
    // 1100 - 100 = 1000: one digit.
    expect(g(12, 8, -1)).toEqual([[2]]);
    // 1001 + 110 = 1111: digits 1 and 2.
    expect(g(9, 15, 1)).toEqual([[1], [2]]);
    // 101 - 101 = 0.
    expect(g(5, 0, -1)).toEqual([[0], [2]]);
    expect(g(5, 5, 1)).toEqual([]);
  });

  it("flips a new top digit with the changed digit below it", () => {
    // 111 + 1 = 1000.
    expect(g(7, 8, 1)).toEqual([[0], [1], [2, 3]]);
    // A subtraction never grows; a single change stays alone.
    expect(g(8, 7, -1)).toEqual([[0], [1], [2], [3]]);
    expect(g(0, 4, 1)).toEqual([[2]]);
  });

  it("times a sum from its first flip to its last", () => {
    expect(digitSpanMs(8, 7, -1)).toBe(3 * S);
    expect(digitSpanMs(7, 8, 1)).toBe(2 * S);
    expect(digitSpanMs(12, 8, -1)).toBe(0);
    expect(digitSpanMs(5, 5, 1)).toBe(0);
    expect(digitSpanMs(8, 7, -1, 0)).toBe(0);
  });
});

describe("partialSum", () => {
  const op = (value: number, startMs = 0, stepMs = 100) => ({
    value,
    startMs,
    stepMs,
    endMs: 0,
  });
  const at = (base: number, ops: any[], sign: 1 | -1, t: number) =>
    partialSum(base, ops, sign, t).toString(2);

  it("subtracts one digit at a time from the lowest bit", () => {
    // 1000 - 1 = 0111 changes 4 digits: the first at once, then one per
    // 100 ms. The borrow isn't drawn; the top digit clears last.
    const steps = [-1, 0, 100, 200, 300].map((t) => at(8, [op(1)], -1, t));
    expect(steps).toEqual(["1000", "1001", "1011", "1111", "111"]);
  });

  it("adds one digit at a time, a new top digit with the one below", () => {
    // 0111 + 1 = 1000: the carry runs through, the last step grows.
    const steps = [0, 100, 200].map((t) => at(7, [op(1)], 1, t));
    expect(steps).toEqual(["110", "100", "1000"]);
  });

  it("gives digits that don't change no time", () => {
    // 1001 + 110 = 1111: digit 1 at once, digit 2 100 ms later.
    expect(at(9, [op(6)], 1, 0)).toBe("1011");
    expect(at(9, [op(6)], 1, 99)).toBe("1011");
    expect(at(9, [op(6)], 1, 100)).toBe("1111");
    // A single change is instant.
    expect(at(12, [op(4)], -1, 0)).toBe("1000");
  });

  it("shows each digit from the latest sum that flipped it", () => {
    // 100 + 11 (digit 1 at 100 ms), then + 1 = 1000 from 10 ms (10 ms
    // steps) flips digit 1 before the first sum gets to it.
    const ops = [op(3, 0, 100), op(1, 10, 10)];
    expect(at(4, ops, 1, 5)).toBe("101");
    expect(at(4, ops, 1, 20)).toBe("100");
    expect(at(4, ops, 1, 30)).toBe("1000");
    expect(at(4, ops, 1, 100)).toBe("1000");
    // Not started yet, or no step time: nothing, or all at once.
    expect(at(5, [op(1, 1000)], -1, 0)).toBe("101");
    expect(at(7, [op(1, 0, 0)], 1, 0)).toBe("1000");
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
    // Delivered is drawn highest bit first, like what's owed.
    expect(f.right).toBe((1024).toString(2));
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
    // It starts subtracting now and leaves as its last digit flips.
    expect(m.flights.map((f) => [f.value, f.bornMs])).toEqual([
      [12, 2000 + subMs(924, 912)],
    ]);
    // A share under 1 TiH moves nothing yet; the next carries it.
    m.arrive(1024, 112.95, 2400);
    expect(m.flights).toHaveLength(1);
    m.arrive(1024, 130, 5400);
    expect(m.flights.map((f) => f.value)).toEqual([12, 18]);
    conserved(m);
    // Without the mine's timing each crosses in the assumed flight time
    // after its subtraction, then the delivered side adds it.
    const land = 5400 + subMs(912, 894) + FLIGHT_MS;
    expect(m.step(land - 1)).toBe(true);
    expect(m.right).toBe(112);
    expect(m.step(land)).toBe(true);
    expect(m.right).toBe(130);
    expect(m.step(land + addMs(112, 130))).toBe(false);
    expect([m.left, m.right, m.leftBase, m.rightBase]).toEqual([
      894, 130, 894, 130,
    ]);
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
    // 1024 - 4 changes 9 digits: it leaves as the last flips.
    const born = subMs(1024, 1020);
    expect(born).toBe(8 * S);
    expect(m.step(born - 1)).toBe(true);
    expect(m.flights[0].launched).toBe(false);
    m.step(born);
    // 1020 is 10 bits once its leading zero has gone, 4 is 3: it leaves
    // from slot 7 (lowest bits lined up) and lands on 44.
    expect(m.flights[0]).toMatchObject({ value: 4, from: 7, to: 44 });
    // Highest bit first, like what's owed and what's delivered.
    expect(m.frame(born).flights[0]).toEqual({ bits: "100", x: 7 });
    // Steady speed: halfway at half time.
    expect(m.frame(born + FLIGHT_MS / 2).flights[0].x).toBe(25.5);
    expect(m.frame(born + FLIGHT_MS * 3).flights[0].x).toBe(44);
    expect(m.frame(-5).flights[0].x).toBe(7);
    expect(m.step(born + FLIGHT_MS - 1)).toBe(true);
    expect(m.right).toBe(0);
    expect(m.frame(born + FLIGHT_MS - 1).right).toBe("");
    // A one-digit add shows the moment it lands.
    expect(m.step(born + FLIGHT_MS)).toBe(false);
    expect(m.right).toBe(4);
    expect(m.frame(born + FLIGHT_MS).right).toBe("100");
  });

  it("adds each share to the delivered side from the moment it lands", () => {
    const m = new ShareTransfer();
    m.update(1024, 0);
    m.arrive(1024, 7, 0);
    const land = subMs(1024, 1017) + FLIGHT_MS;
    m.step(land);
    // 0 + 111: first digit at once, the rest (growing) one step later.
    expect(m.frame(land).right).toBe("1");
    expect(m.step(land + S - 1)).toBe(true);
    expect(m.step(land + S)).toBe(false);
    expect(m.frame(land + S).right).toBe("111");
    // 1017 - 1 is one digit: it leaves at once.
    m.arrive(1024, 8, 2000);
    const land2 = 2000 + FLIGHT_MS;
    m.step(land2 - 1);
    expect(m.frame(land2 - 1).right).toBe("111");
    expect(m.step(land2)).toBe(true);
    // 111 + 1 = 1000: the new top digit comes with the last carry.
    expect(m.frame(land2).right).toBe("110");
    expect(m.frame(land2 + S).right).toBe("100");
    expect(m.step(land2 + 2 * S)).toBe(false);
    expect(m.frame(land2 + 2 * S).right).toBe("1000");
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
      // starts now, it leaves as that ends and lands 5 s later, so the bar
      // plays that far behind.
      const sub1 = subMs(4096, 3996);
      m.arrive(4096, 100, 1000, true, at(0, 5000));
      expect(m.lagMs).toBe(sub1 + 5000);
      const land1 = 1000 + sub1 + 5000;
      expect(m.flights[0]).toMatchObject({
        bornMs: 1000 + sub1,
        durationMs: 5000,
        launched: false,
        subtracting: true,
      });
      // Mid-subtraction: 4096 - 100 = 3996; 3 steps in, the low changed
      // digits (2, 3, 4) are done, the rest still show 4096.
      m.step(1000 + 2 * S);
      expect(m.left).toBe(4096);
      expect(m.frame(1000 + 2 * S).left).toBe("1000000011100");
      expect(m.frame(1000 + 2 * S).flights).toHaveLength(0);
      conserved(m);
      // Done when it leaves: the leading zeros are gone.
      m.step(1000 + sub1);
      expect(m.left).toBe(3996);
      expect(m.frame(1000 + sub1).left).toBe((3996).toString(2));
      expect(m.frame(1000 + sub1).flights).toHaveLength(1);
      conserved(m);
      // Accepted 2 s later, taking 3 s: it lands 2 s after the first.
      const sub2 = subMs(3996, 3796);
      m.arrive(4096, 300, 3000, true, at(2000, 3000));
      expect(m.flights[1]).toMatchObject({
        bornMs: land1 + 2000 - 3000,
        durationMs: 3000,
        launched: false,
        subtracting: false,
      });
      // The second subtracts, then both are in the air at once.
      const born2 = land1 - 1000;
      m.step(born2 - sub2);
      expect(m.subs).toHaveLength(1);
      m.step(born2);
      expect(m.left).toBe(3796);
      expect(m.frame(born2 + 100).flights).toHaveLength(2);
      conserved(m);
      // Each lands at its time and is added digit by digit from there.
      m.step(land1 - 1);
      expect(m.right).toBe(0);
      m.step(land1);
      expect(m.right).toBe(100);
      expect(m.frame(land1).right).toBe("100");
      m.step(land1 + 2000);
      expect(m.right).toBe(300);
      expect(m.step(land1 + 2000 + addMs(100, 300))).toBe(false);
      expect([m.left, m.right, m.leftBase, m.rightBase]).toEqual([
        3796, 300, 3796, 300,
      ]);
      expect(m.frame(land1 + 2000 + addMs(100, 300)).right).toBe("100101100");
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
      expect(m.lagMs).toBe(subMs(4096, 3996) + 2000);
      // A share that takes 10 s, seen 500 ms after it was accepted.
      const sub = subMs(3996, 3896);
      m.arrive(4096, 200, 1500, true, at(1000, 10_000));
      const lag = 500 + sub + 10_000;
      expect(m.lagMs).toBe(lag);
      // It starts subtracting now, leaves as that ends and lands 10 s
      // later; the spacing behind live stays for every later share.
      expect(m.flights[1]).toMatchObject({
        bornMs: 1500 + sub,
        durationMs: 10_000,
        subtracting: true,
      });
      m.arrive(4096, 300, 3000, true, at(3000, 1000));
      expect(m.flights[2].bornMs + m.flights[2].durationMs).toBe(3000 + lag);
    });

    it("draws faster shares behind slower ones", () => {
      const m = new ShareTransfer();
      m.update(4096, 0);
      // Shares of 1, 2 and 4 TiH taking 10 s, 2 s and 5 s to cross: at
      // 10 s all three are in the air.
      m.arrive(4096, 1, 0, true, at(0, 10_000));
      m.arrive(4096, 3, 100, true, at(100, 2_000));
      m.arrive(4096, 7, 200, true, at(200, 5_000));
      m.step(10_000);
      expect(m.flights.map((f) => [f.durationMs, f.launched])).toEqual([
        [10_000, true],
        [2_000, true],
        [5_000, true],
      ]);
      // SVG paints in order: fastest first (behind), slowest last (on top).
      expect(m.frame(10_000).flights.map((f) => f.bits)).toEqual([
        "10",
        "100",
        "1",
      ]);
    });

    it("lists the shares that just landed, with their notes", () => {
      const m = new ShareTransfer();
      m.update(4096, 0);
      const tone = { step: 14, targetStep: 13 };
      m.arrive(4096, 100, 1000, true, { ...at(0, 500), tone, key: "r#0" });
      m.arrive(4096, 200, 1000, true, at(10, 500));
      m.step(1000);
      expect(m.landed).toEqual([]);
      m.step(60_000);
      expect(m.landed.map((f) => [f.tone, f.key])).toEqual([
        [tone, "r#0"],
        [null, undefined],
      ]);
      m.step(60_001);
      expect(m.landed).toEqual([]);
    });

    it("marks a share shown only once it's drawn between the piles", () => {
      const m = new ShareTransfer();
      m.update(4096, 0);
      m.arrive(4096, 100, 1000, true, at(0, 500));
      const f = m.flights[0];
      m.step(1000);
      m.frame(1000);
      expect(f.shown).toBeFalsy();
      m.step(f.bornMs + 250);
      m.frame(f.bornMs + 250);
      expect(f.shown).toBe(true);
      // One that lands before any frame draws it was never seen.
      m.arrive(4096, 200, 2000, true, at(10, 500));
      const g = m.flights[m.flights.length - 1];
      m.step(60_000);
      expect(m.landed).toContain(g);
      expect(g.shown).toBeFalsy();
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
      const sub = subMs(3996, 3896);
      expect(m.lagMs).toBe(sub + 2000);
      // It starts subtracting now.
      expect(m.flights[1].bornMs - m.flights[1].subMs).toBe(MAX_LAG_MS + 5000);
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
