import { describe, expect, it } from "vitest";
import {
  FLIGHT_MS,
  MIN_SLOTS,
  SHARES_PER_S,
  ShareTransfer,
  slotsFor,
} from "src/js/share-transfer";

/** Steps `m` every 50 ms from `from` to `to`; returns the last result. */
function run(m: ShareTransfer, from: number, to: number): boolean {
  let moving = false;
  for (let t = from; t <= to; t += 50) moving = m.step(t);
  return moving;
}

/** Nothing is created or lost: owed + moving + delivered = total. */
function conserved(m: ShareTransfer) {
  const moving = m.flights.reduce((a, f) => a + f.value, 0);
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
    m.update(4096, 1024, 0, 5000);
    expect([m.total, m.left, m.right, m.pending]).toEqual([
      4096, 3072, 1024, 0,
    ]);
    expect(m.step(0)).toBe(false);
    const f = m.frame(0);
    expect(f.left).toBe((3072).toString(2));
    // Delivered is drawn lowest bit first.
    expect(f.right).toBe("00000000001");
    expect(f.flights).toEqual([]);
  });

  it("cleans up bad and out-of-range numbers", () => {
    const m = new ShareTransfer();
    m.update(NaN, 5, 0, 5000);
    expect([m.total, m.left, m.right]).toEqual([0, 0, 0]);
    expect(m.frame(0)).toMatchObject({ left: "", right: "" });
    m.update(100.7, 250, 0, 5000);
    expect([m.total, m.left, m.right]).toEqual([100, 0, 100]);
    m.update(100, -3, 0, 5000);
    expect([m.total, m.left, m.right]).toEqual([100, 100, 0]);
  });

  it("sends an increase as shares over the next poll and lands them all", () => {
    const m = new ShareTransfer();
    m.update(1 << 20, 0, 0, 5000);
    m.update(1 << 20, 300_000, 1000, 5000);
    expect(m.pending).toBe(300_000);
    expect(m.step(1000)).toBe(true);
    // Shares leave a few at a time, not all at once.
    expect(m.flights.length).toBeGreaterThan(0);
    expect(m.flights.length).toBeLessThan(5);
    conserved(m);
    run(m, 1050, 3500);
    expect(m.pending).toBeGreaterThan(0);
    expect(m.right).toBeGreaterThan(0);
    conserved(m);
    for (let t = 3550; t <= 6000 + FLIGHT_MS; t += 50) {
      m.step(t);
      conserved(m);
    }
    expect(m.step(7000)).toBe(false);
    expect(m.right).toBe(300_000);
    expect(m.left).toBe((1 << 20) - 300_000);
  });

  it("sends about SHARES_PER_S shares a second", () => {
    const m = new ShareTransfer(42);
    m.update(1 << 20, 0, 0, 5000);
    m.update(1 << 20, 500_000, 0, 5000);
    const seen = new Set<object>();
    for (let t = 0; t <= 5000; t += 20) {
      m.step(t);
      for (const f of m.flights) seen.add(f);
    }
    const shares = seen.size;
    expect(shares).toBeGreaterThanOrEqual(SHARES_PER_S * 5 - 1);
    expect(shares).toBeLessThanOrEqual(SHARES_PER_S * 5 + 1);
  });

  it("never sends more shares than TiH", () => {
    const m = new ShareTransfer();
    m.update(4096, 0, 0, 5000);
    m.update(4096, 3, 0, 5000);
    run(m, 0, 5000);
    expect(m.step(5000 + FLIGHT_MS)).toBe(false);
    expect(m.right).toBe(3);
  });

  it("sends everything at once with no time to spread over", () => {
    const m = new ShareTransfer();
    m.update(4096, 0, 0, 0);
    m.update(4096, 2048, 10, 0);
    m.step(10);
    expect(m.pending).toBe(0);
    expect(m.flights).toHaveLength(1);
    expect(m.flights[0].value).toBe(2048);
  });

  it("adds a new increase to what's still waiting", () => {
    const m = new ShareTransfer();
    m.update(1 << 20, 0, 0, 5000);
    m.update(1 << 20, 100_000, 0, 5000);
    run(m, 0, 2000);
    m.update(1 << 20, 200_000, 2000, 5000);
    m.update(1 << 20, 200_000, 2100, 5000); // same number: no change
    run(m, 2000, 7000 + FLIGHT_MS);
    expect(m.step(8000)).toBe(false);
    expect(m.right).toBe(200_000);
  });

  it("jumps on a new total, a drop, or reduced motion", () => {
    const m = new ShareTransfer();
    m.update(4096, 0, 0, 5000);
    m.update(4096, 2000, 0, 5000);
    m.step(100);
    m.update(8192, 2000, 200, 5000);
    expect([m.left, m.right, m.flights.length, m.pending]).toEqual([
      6192, 2000, 0, 0,
    ]);
    m.update(8192, 1000, 300, 5000);
    expect([m.left, m.right]).toEqual([7192, 1000]);
    m.update(8192, 5000, 400, 5000, false);
    expect([m.left, m.right, m.pending]).toEqual([3192, 5000, 0]);
  });

  it("flies shares from the low end of what's owed to the far right", () => {
    const m = new ShareTransfer();
    m.update(1024, 0, 0, 0);
    m.update(1024, 4, 0, 0);
    m.step(0);
    // 1024 is 11 bits, 4 is 3: it leaves from slot 8 and lands on 44.
    expect(m.flights[0]).toMatchObject({ value: 4, from: 8, to: 44 });
    expect(m.frame(0).flights[0]).toEqual({ bits: "100", x: 8 });
    const mid = m.frame(FLIGHT_MS / 2).flights[0].x;
    // Eased: past halfway at half time.
    expect(mid).toBeGreaterThan(26);
    expect(mid).toBeLessThan(44);
    expect(m.frame(FLIGHT_MS * 2).flights[0].x).toBe(44);
    expect(m.frame(-5).flights[0].x).toBe(8);
  });

  it("sends a streamed share the moment it arrives, sized by what it added", () => {
    const m = new ShareTransfer();
    // Before any report it jumps.
    m.arrive(1024, 100, 0);
    expect([m.left, m.right, m.flights.length]).toEqual([924, 100, 0]);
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
    expect(run(m, 5400, 5400 + FLIGHT_MS)).toBe(false);
    expect([m.left, m.right]).toEqual([894, 130]);
  });

  it("ignores a poll that lags the stream, but takes one ahead of it", () => {
    const m = new ShareTransfer();
    m.update(1024, 100, 0, 5000);
    m.arrive(1024, 140, 100);
    // An older poll answer: no jump back.
    m.update(1024, 120, 200, 5000);
    expect(m.flights).toHaveLength(1);
    conserved(m);
    // A poll ahead (a share the stream missed) is spread as before.
    m.update(1024, 160, 300, 5000);
    expect(m.pending).toBe(20);
    run(m, 300, 6000);
    expect([m.left, m.right]).toEqual([864, 160]);
  });

  it("jumps on a streamed share for a new total or with reduced motion", () => {
    const m = new ShareTransfer();
    m.update(1024, 100, 0, 5000);
    m.arrive(2048, 300, 10);
    expect([m.total, m.right, m.flights.length]).toEqual([2048, 300, 0]);
    m.arrive(2048, 400, 20, false);
    expect([m.right, m.flights.length]).toEqual([400, 0]);
  });
});
