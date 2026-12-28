import { describe, expect, it, vi } from "vitest";
import {
  REPLAY_LEAD_MS,
  REPLAY_RATES,
  ShareReplay,
  nextRate,
  validRate,
  replayShares,
} from "src/js/share-replay";
import { poolFlightMs } from "src/js/share-proofs";

const T0 = 1_700_000_000_000;
const shares = () =>
  replayShares([
    { seq: 2, credited_ms: T0 + 3000, filled_tih: 3, sent_ms: T0 + 2900 },
    { seq: 0, credited_ms: T0, filled_tih: 1, sent_ms: null },
    { seq: 1, credited_ms: T0 + 1000, filled_tih: 2 },
  ]);

describe("replayShares", () => {
  it("keeps only shares with an accepted time and total, in time order", () => {
    const s = replayShares([
      { seq: 0, credited_ms: null, filled_tih: 1 },
      { seq: 1, credited_ms: T0, filled_tih: null },
      { seq: 2, credited_ms: 0, filled_tih: 1 },
      { seq: 3, credited_ms: Number.NaN, filled_tih: 1 },
      { seq: 4, credited_ms: T0, filled_tih: -1 },
      { seq: 6, credited_ms: T0 + 5, filled_tih: 6 },
      { seq: 5, credited_ms: T0 + 5, filled_tih: 5, sent_ms: T0 },
    ]);
    expect(s.map((x) => x.filledTih)).toEqual([5, 6]);
    expect(s[0].flightMs).toBe(poolFlightMs(T0, T0 + 5));
    expect(s[1].flightMs).toBeNull();
  });

  it("gives each share its note, none for one that misses its target", () => {
    const header =
      "0100000000000000000000000000000000000000000000000000000000000000" +
      "000000003ba3edfd7a7b12b27ac72c3e67768f617fc81bc3888a51323a9fb8aa" +
      "4b1e5e4a29ab5f49ffff001d1dac2b7c";
    const row = {
      credited_ms: T0,
      filled_tih: 1,
      header,
      target_bits: 0x1d00ffff,
    };
    const [ok, bad, none] = replayShares([
      { seq: 0, ...row },
      { seq: 1, ...row, bad: true },
      { seq: 2, credited_ms: T0, filled_tih: 1 },
    ]);
    expect(ok).toMatchObject({ seq: 0, tone: { step: 11, targetStep: 0 } });
    // The difficulty its hash reached, for a jump's chime.
    expect(ok.d).toBeGreaterThanOrEqual(2 ** 11);
    expect(ok.d).toBeLessThan(2 ** 12);
    expect(bad.tone).toBeNull();
    expect(bad.d).toBeUndefined();
    expect(none.tone).toBeNull();
  });
});

describe("ShareReplay", () => {
  it("spans the recorded shares, starting a little before the first", () => {
    const r = new ShareReplay(shares());
    expect(r.startMs).toBe(T0 - REPLAY_LEAD_MS);
    expect(r.endMs).toBe(T0 + 3000);
    expect(r.positionAt(0)).toBe(r.startMs);
    expect(r.playing).toBe(false);
  });

  it("an empty replay sits at zero", () => {
    const r = new ShareReplay([]);
    expect(r.startMs).toBe(-REPLAY_LEAD_MS);
    expect(r.endMs).toBe(0);
    expect(r.filledAt(5)).toBe(0);
    expect(r.due(10)).toEqual([]);
  });

  it("delivered total at any moment is the last share's by then", () => {
    const r = new ShareReplay(shares());
    expect(r.filledAt(T0 - 1)).toBe(0);
    expect(r.filledAt(T0)).toBe(1);
    expect(r.filledAt(T0 + 2999)).toBe(2);
    expect(r.filledAt(T0 + 1e9)).toBe(3);
  });

  it("plays in real time, sending each share once at its time, then stops", () => {
    const r = new ShareReplay(shares());
    r.play(100);
    expect(r.due(100)).toEqual([]);
    expect(r.positionAt(100 + REPLAY_LEAD_MS)).toBe(T0);
    expect(r.due(100 + REPLAY_LEAD_MS).map((s) => s.filledTih)).toEqual([1]);
    expect(r.due(100 + REPLAY_LEAD_MS)).toEqual([]);
    expect(r.due(100 + REPLAY_LEAD_MS + 5000).map((s) => s.filledTih)).toEqual([
      2, 3,
    ]);
    expect(r.playing).toBe(false);
    expect(r.endedAt(1e12)).toBe(true);
    expect(r.positionAt(1e12)).toBe(r.endMs);
  });

  it("plays faster at a higher rate, carrying on from where it is", () => {
    const r = new ShareReplay(shares());
    r.seek(T0, 0);
    r.setRate(2, 0);
    r.play(0);
    expect(r.positionAt(500)).toBe(T0 + 1000);
    expect(r.due(500).map((s) => s.filledTih)).toEqual([2]);
    r.setRate(4, 500);
    expect(r.positionAt(1000)).toBe(T0 + 3000);
    expect(r.due(1000).map((s) => s.filledTih)).toEqual([3]);
    // Paused, a new rate leaves the playhead where it is.
    r.seek(T0, 2000);
    r.pause(2000);
    r.setRate(8, 3000);
    expect(r.positionAt(9000)).toBe(T0);
    // Nonsense or unchanged rates are ignored.
    const fn = vi.fn();
    r.subscribe(fn);
    r.setRate(8, 0);
    r.setRate(0, 0);
    r.setRate(NaN, 0);
    expect(fn).not.toHaveBeenCalled();
    expect(r.rate).toBe(8);
  });

  it("speeds cycle 1x, 2x, 4x ... 64x and back to 1x", () => {
    expect(REPLAY_RATES).toEqual([1, 2, 4, 8, 16, 32, 64]);
    expect(nextRate(1)).toBe(2);
    expect(nextRate(32)).toBe(64);
    expect(nextRate(64)).toBe(1);
    expect(nextRate(3)).toBe(1);
    expect(validRate(8)).toBe(8);
    expect(validRate(3)).toBe(1);
    expect(validRate("8")).toBe(1);
    expect(validRate(null)).toBe(1);
  });

  it("pauses where it is and plays on from there", () => {
    const r = new ShareReplay(shares());
    r.play(0);
    r.pause(REPLAY_LEAD_MS + 500);
    r.pause(1e9); // already paused
    expect(r.positionAt(1e9)).toBe(T0 + 500);
    expect(r.due(1e9).map((s) => s.filledTih)).toEqual([1]);
    r.play(1e9);
    r.play(1e9 + 1); // already playing
    expect(r.due(1e9 + 500).map((s) => s.filledTih)).toEqual([2]);
  });

  it("seeks: skips shares before the spot, clamps to the timeline, counts seeks", () => {
    const r = new ShareReplay(shares());
    const seen = vi.fn();
    const undo = r.subscribe(seen);
    r.seek(T0 + 1500, 0);
    expect(r.seeks).toBe(1);
    expect(r.filledAt(r.positionAt(0))).toBe(2);
    expect(r.due(0)).toEqual([]);
    r.play(0);
    expect(r.due(1500).map((s) => s.filledTih)).toEqual([3]);
    r.seek(-1, 0);
    expect(r.positionAt(0)).toBe(r.startMs);
    r.seek(1e15, 0);
    expect(r.positionAt(0)).toBe(r.endMs);
    expect(seen).toHaveBeenCalled();
    undo();
    seen.mockClear();
    r.seek(T0, 0);
    expect(seen).not.toHaveBeenCalled();
  });

  it("play at the end starts again from the start", () => {
    const r = new ShareReplay(shares());
    r.seek(r.endMs, 0);
    r.play(0);
    expect(r.positionAt(0)).toBe(r.startMs);
    expect(r.due(REPLAY_LEAD_MS).map((s) => s.filledTih)).toEqual([1]);
  });

  it("a seek lists the shares dragged over, in crossing order, sized", () => {
    const r = new ShareReplay(shares());
    // Forward from the start: every share, earliest first, from 0.
    r.seek(r.endMs, 0);
    const last = {
      value: 1,
      atMs: T0 + 3000,
      flightMs: poolFlightMs(T0 + 2900, T0 + 3000),
      seq: 2,
      tone: null,
    };
    expect(r.dragged).toEqual({
      dir: 1,
      filled: 0,
      shares: [
        { value: 1, atMs: T0, flightMs: 0, seq: 0, tone: null },
        { value: 1, atMs: T0 + 1000, flightMs: 0, seq: 1, tone: null },
        last,
      ],
    });
    // Back: latest first, from the total there.
    r.seek(T0 + 500, 0);
    expect(r.dragged).toEqual({
      dir: -1,
      filled: 3,
      shares: [
        last,
        { value: 1, atMs: T0 + 1000, flightMs: 0, seq: 1, tone: null },
      ],
    });
    // Over no share, or nowhere: nothing crosses.
    r.seek(T0 + 900, 0);
    expect(r.dragged).toBeNull();
    r.seek(T0 + 900, 0);
    expect(r.dragged).toBeNull();
    r.seek(T0 + 600, 0);
    expect(r.dragged).toBeNull();
    // Forward from mid-way: from the total before the first crossed.
    r.seek(T0 + 2000, 0);
    expect(r.dragged).toEqual({
      dir: 1,
      filled: 1,
      shares: [{ value: 1, atMs: T0 + 1000, flightMs: 0, seq: 1, tone: null }],
    });
  });

  it("a drag's release lists every share from where it started", () => {
    const r = new ShareReplay(shares());
    r.seek(T0 + 1500, 0);
    expect(r.dragSpan).toBeNull();
    // Steps back past the start, then on to the end: only the shares
    // between the drag's start and its release.
    r.seek(T0 - 1, 10, true);
    r.seek(r.endMs, 20, true);
    expect(r.dragSpan).toBeNull();
    r.seek(r.endMs, 30);
    expect(r.dragSpan?.dir).toBe(1);
    expect(r.dragSpan?.shares.map((s) => s.seq)).toEqual([2]);
    // A plain seek after it: none.
    r.seek(T0, 40);
    expect(r.dragSpan).toBeNull();
  });

  it("a long drag sends every share between the points", () => {
    const n = 500;
    const many = replayShares(
      Array.from({ length: n }, (_, i) => ({
        seq: i,
        credited_ms: T0 + i * 10,
        filled_tih: i + 1,
      }))
    );
    const r = new ShareReplay(many);
    r.seek(r.endMs, 0);
    expect(r.dragged?.shares).toHaveLength(n);
    expect(r.dragged?.filled).toBe(0);
    expect(r.dragged?.shares[n - 1].atMs).toBe(r.endMs);
    r.seek(r.startMs, 0);
    expect(r.dragged?.shares).toHaveLength(n);
    expect(r.dragged?.filled).toBe(n);
    expect(r.dragged?.shares[n - 1].atMs).toBe(T0);
  });
});

describe("ShareReplay while the redemption is open", () => {
  it("runs on to the estimated finish, reachable only up to now", () => {
    let wall = T0 + 5000;
    const r = new ShareReplay(shares(), () => wall);
    r.live(true, T0 + 60_000);
    expect(r.endMs).toBe(T0 + 60_000);
    expect(r.liveMs).toBe(T0 + 5000);
    r.seek(T0 + 50_000, 0);
    expect(r.positionAt(0)).toBe(T0 + 5000);
    expect(r.endedAt(0)).toBe(false);
    wall = T0 + 70_000; // past the estimate: the end is now
    expect(r.endMs).toBe(T0 + 70_000);
  });

  it("paused: the finish keeps moving later, the playhead stays at now", () => {
    let wall = T0 + 5000;
    const r = new ShareReplay(shares(), () => wall);
    r.live(true, null, 30_000);
    expect(r.pausedLeftMs).toBe(30_000);
    expect(r.endMs).toBe(T0 + 35_000);
    expect(r.liveMs).toBe(T0 + 5000);
    wall = T0 + 65_000; // a minute paused: a minute later
    expect(r.endMs).toBe(T0 + 95_000);
    expect(r.liveMs).toBe(T0 + 65_000);
    r.live(true, null, Number.NaN);
    expect(r.pausedLeftMs).toBeNull();
    r.live(false, null, 30_000);
    expect(r.pausedLeftMs).toBeNull();
  });

  it("with no estimate the timeline ends now", () => {
    const r = new ShareReplay(shares(), () => T0 + 9000);
    r.live(true, null);
    expect(r.endMs).toBe(T0 + 9000);
    r.live(true, Number.NaN);
    expect(r.etaMs).toBeNull();
  });

  it("new shares join and play at their real times; it follows live", () => {
    let wall = T0 + 3000;
    const r = new ShareReplay(shares(), () => wall);
    const seen = vi.fn();
    r.subscribe(seen);
    r.live(true, T0 + 20_000);
    r.seek(T0 + 3000, 0);
    r.play(0);
    expect(r.due(0)).toEqual([]);
    wall = T0 + 5000;
    expect(r.due(1000)).toEqual([]); // nothing new yet: keeps playing
    expect(r.playing).toBe(true);
    r.add(
      replayShares([
        { seq: 0, credited_ms: T0, filled_tih: 1 },
        { seq: 1, credited_ms: T0 + 1000, filled_tih: 2 },
        { seq: 2, credited_ms: T0 + 3000, filled_tih: 3 },
        { seq: 3, credited_ms: T0 + 4500, filled_tih: 4 },
      ])
    );
    expect(r.due(2000).map((s) => s.filledTih)).toEqual([4]);
    expect(r.positionAt(2000)).toBe(T0 + 5000);
    expect(seen).toHaveBeenCalled();
  });

  it("ignores nothing-new and out-of-order adds", () => {
    const r = new ShareReplay(shares(), () => T0);
    const seen = vi.fn();
    r.subscribe(seen);
    r.add(shares());
    r.add([...shares(), { creditedMs: T0 - 1, filledTih: 9, flightMs: null }]);
    expect(r.shares).toHaveLength(3);
    r.live(false, null);
    expect(seen).not.toHaveBeenCalled();
  });

  it("closing ends it at the last share; play then restarts", () => {
    const r = new ShareReplay(shares(), () => T0 + 10_000);
    r.live(true, T0 + 20_000);
    r.seek(T0 + 8000, 0);
    r.live(false, T0 + 20_000);
    expect(r.etaMs).toBeNull();
    expect(r.endMs).toBe(T0 + 3000);
    expect(r.endedAt(0)).toBe(true);
    r.play(0);
    expect(r.positionAt(0)).toBe(r.startMs);
  });
});
