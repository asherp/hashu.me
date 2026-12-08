import { beforeEach, describe, expect, it, vi } from "vitest";
import { alertsFor, rigStatus } from "../alerts";

const NOW = 1_800_000_000_000;
const MIN = 60_000;
const op = (extra: any = {}) => ({ kind: "operator", ...extra } as any);
const sup = { kind: "supplier" } as any;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  localStorage.clear();
});

describe("rig status", () => {
  it("is empty without data", () => {
    expect(rigStatus(undefined)).toEqual([]);
  });

  it("tracks connections and rates per rig over the window", () => {
    const hashrate = {
      sessions: [
        { rig: "acct.a", start_ms: NOW - 30 * MIN, end_ms: NOW - 20 * MIN },
        { rig: "acct.a", start_ms: NOW - 10 * MIN, end_ms: null },
        { rig: "acct.b", start_ms: NOW - 50 * MIN, end_ms: NOW - 40 * MIN },
        { rig: "acct.b", start_ms: NOW - 39 * MIN, end_ms: NOW - 5 * MIN },
        { rig: "acct.old", start_ms: NOW - 300 * MIN, end_ms: NOW - 200 * MIN },
      ],
      samples: [
        { t_ms: NOW - 10 * MIN, rigs: { "acct.a": 0 } },
        { t_ms: NOW - 5 * MIN, rigs: { "acct.a": 100, "acct.c": 0 } },
        { t_ms: NOW, rigs: { "acct.a": 400, "acct.c": 300 } },
      ],
    };
    const rigs = rigStatus(hashrate, NOW);
    expect(rigs.map((r) => [r.name, r.online])).toEqual([
      ["a", true],
      ["c", true],
      ["b", false],
    ]);
    expect(rigs[0].hs).toBeCloseTo(300 / 300);
    expect(rigs[0].since).toBe(NOW - 10 * MIN);
    expect(rigs[2].since).toBe(NOW - 5 * MIN);
  });

  it("goes back online when a later session is open", () => {
    const rigs = rigStatus(
      {
        sessions: [
          { rig: "x.r", start_ms: NOW - 9 * MIN, end_ms: NOW - 8 * MIN },
          { rig: "x.r", start_ms: NOW - 7 * MIN, end_ms: null },
        ],
      },
      NOW
    );
    expect(rigs).toEqual([{ name: "r", online: true, since: NOW - 7 * MIN }]);
  });
});

describe("operator alerts", () => {
  it("shows nothing before the first poll", () => {
    expect(alertsFor(op(), undefined)).toEqual([]);
    expect(alertsFor(op(), {})).toEqual([]);
  });

  it("puts sign-out and reach errors first and alone", () => {
    expect(
      alertsFor(op(), { signedOut: true, error: "again", op: {} })
    ).toEqual([
      {
        id: "signed-out",
        level: "error",
        title: "Signed out",
        detail: "again",
      },
    ]);
    expect(alertsFor(op(), { error: "down" }).map((a) => a.id)).toEqual([
      "unreachable",
    ]);
  });

  it("waits out a brief outage before alerting", () => {
    const at = (sinceMs: number) =>
      alertsFor(op(), { error: "Failed to fetch", errorSinceMs: sinceMs })[0];
    expect(at(NOW - 30_000)).toEqual({
      id: "reconnecting",
      level: "info",
      title: "Reconnecting to the mine",
      detail: "Failed to fetch",
    });
    const long = at(NOW - 5 * MIN);
    expect(long.id).toBe("unreachable");
    expect(long.level).toBe("error");
    expect(long.detail).toMatch(/^Failed to fetch\. Not answering for 5/);
  });

  it("blames this device, quietly, when it is offline", () => {
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const a = alertsFor(op(), { error: "x", errorSinceMs: NOW - 60 * MIN });
    expect(a.map((x) => [x.id, x.level])).toEqual([["offline", "info"]]);
    onLine.mockRestore();
  });

  it("asks a supplier for what's missing to sell", () => {
    const detail = (supplier: any) => alertsFor(sup, { supplier })[0]?.detail;
    expect(detail({ selling: false })).toBe("Set an ask price to sell.");
    expect(detail({ selling: false, ask_sats_per_eih: 5 })).toBe(
      "Add a Lightning address to get paid."
    );
    expect(
      detail({ selling: false, ask_sats_per_eih: 5, pays_by_lightning: true })
    ).toMatch(/No stock/);
    expect(alertsFor(sup, { supplier: { selling: true } })).toEqual([]);
  });

  it("warns about offline rigs, an empty proxy and a queue", () => {
    const alerts = alertsFor(op(), {
      op: {
        proxy: { stratum: { url: "stratum+tcp://m:3333" } },
        capacity: { limit: true, available_tih: 10, mrr_error: "401" },
        redemptions: [
          { state: "active", rigs: [] },
          { state: "pending" },
          { state: "active", rigs: ["a"] },
          { state: "active", paused_by: "op" },
          { state: "completed" },
        ],
      },
      inbox: { unread: 2 },
      hashrate: {
        sessions: [
          { rig: "a.r1", start_ms: NOW - 9 * MIN, end_ms: NOW - 5 * MIN },
        ],
      },
    });
    expect(alerts.map((a) => [a.id, a.title])).toEqual([
      ["rig-offline:r1", "Rig r1 offline"],
      ["no-rigs", "No rigs connected"],
      ["low-stock", "Out of stock"],
      ["queue:2", "2 redemptions waiting for a rig"],
      ["unread:2", "2 unread messages"],
      ["mrr", "MiningRigRentals sync failed"],
    ]);
    expect(alerts[1].detail).toBe("Point rigs at stratum+tcp://m:3333.");
  });

  it("says when sales are paused instead of out of stock", () => {
    const alerts = alertsFor(op(), {
      op: {
        mint: { controls: { issuance_paused: true } },
        proxy: { metrics: { connections_accepted: 1 } },
        capacity: { limit: true, available_tih: 0 },
        redemptions: [{ state: "pending" }],
      },
      inbox: { unread: 1 },
    });
    expect(alerts.map((a) => [a.id, a.level, a.title])).toEqual([
      ["paused", "info", "Sales paused"],
      ["queue:1", "warning", "1 redemption waiting for a rig"],
      ["unread:1", "warning", "1 unread message"],
    ]);
  });
});
