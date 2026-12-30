import { beforeEach, describe, expect, it, vi } from "vitest";
import { alertsFor, expiredStalledAlert, rigStatus } from "../alerts";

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

  it("lists numbered connections apart, with their user's sessions", () => {
    const rigs = rigStatus(
      {
        sessions: [{ rig: "x.mrr", start_ms: NOW - 9 * MIN, end_ms: null }],
        samples: [
          { t_ms: NOW - 5 * MIN, rigs: { "x.mrr": 0, "x.mrr#2": 0 } },
          { t_ms: NOW, rigs: { "x.mrr": 300, "x.mrr#2": 600 } },
        ],
      },
      NOW
    );
    expect(rigs).toEqual([
      { name: "mrr #2", online: true, since: NOW - 9 * MIN, hs: 2 },
      { name: "mrr", online: true, since: NOW - 9 * MIN, hs: 1 },
    ]);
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
    expect(alertsFor(op(), { error: "down" })).toEqual([
      {
        id: "unreachable",
        level: "error",
        title: "Can't reach the mine",
        detail: "down",
        quiet: true,
      },
    ]);
  });

  it("rides out a brief outage on the last read", () => {
    const last = { inbox: { unread: 1 }, op: {} };
    // One failed poll a minute ago: keep showing what the mine last said.
    expect(
      alertsFor(op(), {
        ...last,
        error: "timeout",
        failingSinceMs: NOW - MIN,
        failures: 3,
      }).map((a) => a.id)
    ).toEqual(["no-rigs", "unread:1"]);
    // Long enough but only twice (e.g. the phone slept in between).
    expect(
      alertsFor(op(), {
        ...last,
        error: "timeout",
        failingSinceMs: NOW - 30 * MIN,
        failures: 2,
      }).map((a) => a.id)
    ).toEqual(["no-rigs", "unread:1"]);
    expect(
      alertsFor(sup, {
        supplier: { selling: true },
        error: "timeout",
        failures: 1,
        failingSinceMs: NOW,
      })
    ).toEqual([]);
  });

  it("calls a mine down after 2 minutes and 3 failed polls", () => {
    expect(
      alertsFor(op(), {
        op: {},
        error: "timeout",
        failingSinceMs: NOW - 2 * MIN,
        failures: 3,
      })
    ).toEqual([
      {
        id: "unreachable",
        level: "error",
        title: "Can't reach the mine",
        detail: "timeout (since 2 min ago)",
        quiet: false,
      },
    ]);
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

  it("warns when a backup failed or is late", () => {
    const run = (name: string, ago: number, ok: boolean, error?: string) => ({
      name,
      finished_ms: NOW - ago,
      ok,
      error: error ?? null,
    });
    const base = { proxy: { metrics: { connections_accepted: 1 } } };
    const at = (backups: any) => alertsFor(op(), { op: { ...base, backups } });
    expect(at(null)).toEqual([]);
    expect(at({ last: null, last_ok: null, warning: null })).toEqual([]);
    const good = run("a", 60 * MIN, true);
    expect(at({ last: good, last_ok: good, warning: null })).toEqual([]);
    const failed = at({
      last: run("b", 5 * MIN, false, "rclone: 401"),
      last_ok: good,
      warning: "failed",
    });
    expect(failed).toEqual([
      {
        id: "backup-failed:b",
        level: "error",
        title: "Backup failed",
        detail: "rclone: 401",
        tab: "overview",
      },
    ]);
    const old = run("c", 40 * 60 * MIN, true);
    const late = at({ last: old, last_ok: old, warning: "late" });
    expect(late).toMatchObject([
      { id: "backup-late:c", level: "warning", title: "No backup in 36 hours" },
    ]);
    expect(late[0].detail).toBe("Last one 40 h ago.");
  });

  it("says when mining expired epochs is stuck, and why", () => {
    const base = {
      op: { proxy: { metrics: { connections_accepted: 1 } } },
    };
    expect(alertsFor(op(), { ...base, expired: { stalled: null } })).toEqual(
      []
    );
    const alerts = alertsFor(op(), {
      ...base,
      expired: {
        running_mint: "https://mint.hashpool.dev",
        stalled: { since_ms: NOW - 65 * MIN, why: "mint" },
      },
    });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      id: `expired-stalled:${NOW - 65 * MIN}`,
      level: "error",
      title: "Expired epochs are stuck",
      tab: "controls",
    });
    expect(alerts[0].detail).toContain(
      "The ehash pool's mint (mint.hashpool.dev) hasn't answered for 1 h 5 min."
    );
    expect(alerts[0].detail).toContain(
      "Releasing an epoch lets holders claim the ehash it already earned."
    );
    expect(alerts[0].detail).not.toContain("1:1");
    const work = expiredStalledAlert(
      { since_ms: NOW - 61 * MIN, why: "work" },
      null
    );
    expect(work.detail).toContain(
      "No work has reached the ehash pool for 1 h 1 min: the pool is refusing it, or no rigs are mining."
    );
    expect(
      expiredStalledAlert({ since_ms: NOW, why: "mint" }, "not a url").detail
    ).toContain("mint (not a url) hasn't answered for 0 s");
    expect(
      expiredStalledAlert({ since_ms: NOW, why: "mint" }).detail
    ).toContain("The ehash pool's mint hasn't answered");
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
