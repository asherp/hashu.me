import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import Dexie from "dexie";
import {
  parseBackupFile,
  restoreHistoryRows,
  restoreSettings,
  settingsKeys,
  sharesEntries,
  SHARES_KEY,
  summarize,
  walletShares,
} from "src/js/backup-restore";

const redemption = (id: string) => ({
  id,
  direction: "outgoing",
  quote: `q-${id}`,
  method: "hashrate",
  status: "paid",
  mint: "https://mine.example",
  unit: "tih",
  date: "2026-12-10 10:00:00",
});

function walletFile(over: Record<string, string> = {}) {
  return JSON.stringify({
    "cashu.mnemonic": "old seed words",
    "cashu.keysetCounters": JSON.stringify([
      { id: "a", counter: 900 },
      { id: "b", counter: 5 },
    ]),
    "cashu.mints": JSON.stringify([
      { url: "https://mine.example", keys: [] },
      { url: "https://old.example", keys: [] },
    ]),
    "cashu.P2PKKeys": JSON.stringify([{ publicKey: "02aa", privateKey: "x" }]),
    "cashu.ndk.seedSignerPrivateKey": "old-nostr",
    "cashu.worker.outgoing.queue": "[]",
    "cashu.welcome.showWelcome": "false",
    "hashu.settings.poolUrl": "stratum+tcp://old.pool:3333",
    "hashu.lastWalletBackup": "1",
    "cashu.dexie.db.proofs": JSON.stringify([{ secret: "s", amount: 1 }]),
    "cashu.dexie.db.paymentHistory": JSON.stringify([
      redemption("r1"),
      redemption("r2"),
      { id: "p1", method: "bolt11", quote: "qp", status: "paid" },
    ]),
    "cashu.dexie.db.meltQuotes": JSON.stringify([{ quote: "q-r1", amount: 5 }]),
    "cashu.dexie.db.mintQuotes": "[]",
    "cashu.dexie.db.ecashHistory": JSON.stringify([
      { id: "e1", status: "paid", amount: 3 },
    ]),
    ...over,
  });
}

class FakeStorage {
  map = new Map<string, string>();
  getItem(k: string) {
    return this.map.has(k) ? (this.map.get(k) as string) : null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}

class TestDb extends Dexie {
  paymentHistory!: Dexie.Table<any, any>;
  mintQuotes!: Dexie.Table<any, any>;
  meltQuotes!: Dexie.Table<any, any>;
  ecashHistory!: Dexie.Table<any, any>;
  constructor(name: string) {
    super(name);
    this.version(1).stores({
      paymentHistory: "id, quote",
      mintQuotes: "quote",
      meltQuotes: "quote",
      ecashHistory: "id",
    });
  }
}

describe("parseBackupFile", () => {
  it("reads a wallet backup", () => {
    const b = parseBackupFile(walletFile());
    expect(b?.kind).toBe("wallet");
  });

  it("reads a mined-shares file and a single redemption export", () => {
    const all = parseBackupFile(
      JSON.stringify({
        v: 1,
        kind: "hashu-wallet-shares",
        redemptions: [
          { progress_url: "https://m/x", shares: [{ seq: 0 }] },
          { progress_url: "not a url", shares: [] },
        ],
      })
    );
    expect(all?.kind).toBe("shares");
    if (all?.kind !== "shares") throw new Error();
    expect(sharesEntries(all.data)).toHaveLength(1);
    expect(summarize(all)).toEqual({
      kind: "shares",
      redemptions: 1,
      shares: 1,
    });
    const one = parseBackupFile(
      JSON.stringify({
        kind: "hashu-redemption-shares",
        progress_url: "https://m/y",
        shares: [],
      })
    );
    expect(one?.kind).toBe("shares");
  });

  it("refuses anything else", () => {
    expect(parseBackupFile("not json")).toBeNull();
    expect(parseBackupFile("[1,2]")).toBeNull();
    expect(parseBackupFile('{"other":"x"}')).toBeNull();
    expect(parseBackupFile("null")).toBeNull();
  });
});

describe("summarize", () => {
  it("counts redemptions apart from other rows", () => {
    const b = parseBackupFile(walletFile());
    expect(summarize(b!)).toEqual({
      kind: "wallet",
      redemptions: 2,
      payments: 1,
      vouchers: 1,
      // poolUrl + nostr key + merged counters/mines/keys
      settings: 3,
      shares: 0,
      shareRedemptions: 0,
    });
  });

  it("counts the shares a newer wallet backup holds", () => {
    const shares = JSON.stringify({
      v: 1,
      kind: "hashu-wallet-shares",
      redemptions: [
        { progress_url: "https://m/x", shares: [{ seq: 0 }, { seq: 1 }] },
        { progress_url: "nope", shares: [{ seq: 0 }] },
      ],
    });
    const b = parseBackupFile(walletFile({ [SHARES_KEY]: shares }));
    if (b?.kind !== "wallet") throw new Error();
    expect(summarize(b)).toMatchObject({ shares: 2, shareRedemptions: 1 });
    // Never a setting.
    expect(settingsKeys(b.data)).not.toContain(SHARES_KEY);
    expect(walletShares({ [SHARES_KEY]: "{oops" })).toBeNull();
    expect(walletShares({ [SHARES_KEY]: '{"kind":"other"}' })).toBeNull();
    expect(walletShares({})).toBeNull();
  });

  it("treats broken tables as empty", () => {
    const b = parseBackupFile(
      walletFile({
        "cashu.dexie.db.paymentHistory": "{oops",
        "cashu.dexie.db.ecashHistory": '{"a":1}',
      })
    );
    expect(summarize(b!)).toMatchObject({ redemptions: 0, vouchers: 0 });
  });
});

describe("settingsKeys", () => {
  it("leaves out seed, vouchers, history, queues and welcome", () => {
    const b = parseBackupFile(walletFile());
    if (b?.kind !== "wallet") throw new Error();
    expect(settingsKeys(b.data).sort()).toEqual([
      "cashu.ndk.seedSignerPrivateKey",
      "hashu.settings.poolUrl",
    ]);
  });
});

describe("restoreHistoryRows", () => {
  it("adds only rows the wallet lacks, keeping its own", async () => {
    const db = new TestDb("restore-history-1");
    await db.paymentHistory.put({ ...redemption("r1"), status: "pending" });
    const b = parseBackupFile(walletFile());
    if (b?.kind !== "wallet") throw new Error();
    const added = await restoreHistoryRows(b.data, db, (q) => ({
      ...q,
      normalized: true,
    }));
    expect(added).toEqual({
      paymentHistory: 2,
      mintQuotes: 0,
      meltQuotes: 1,
      ecashHistory: 1,
    });
    expect((await db.paymentHistory.get("r1")).status).toBe("pending");
    expect(await db.paymentHistory.get("r2")).toBeTruthy();
    expect((await db.meltQuotes.get("q-r1")).normalized).toBe(true);
    // Again: nothing more.
    const again = await restoreHistoryRows(b.data, db);
    expect(again.paymentHistory + again.ecashHistory).toBe(0);
  });

  it("skips rows without a key and repeats", async () => {
    const db = new TestDb("restore-history-2");
    const b = parseBackupFile(
      walletFile({
        "cashu.dexie.db.paymentHistory": JSON.stringify([
          { quote: "nokey" },
          redemption("r1"),
          redemption("r1"),
        ]),
      })
    );
    if (b?.kind !== "wallet") throw new Error();
    const added = await restoreHistoryRows(b.data, db);
    expect(added.paymentHistory).toBe(1);
  });
});

describe("restoreSettings", () => {
  it("never moves counters back or drops current mines and keys", () => {
    const s = new FakeStorage();
    s.setItem("cashu.mnemonic", "current seed");
    s.setItem(
      "cashu.keysetCounters",
      JSON.stringify([
        { id: "a", counter: 1000 },
        { id: "c", counter: 7 },
      ])
    );
    s.setItem(
      "cashu.mints",
      JSON.stringify([{ url: "https://mine.example", keys: ["new"] }])
    );
    s.setItem("cashu.ndk.seedSignerPrivateKey", "current-nostr");
    const b = parseBackupFile(walletFile());
    if (b?.kind !== "wallet") throw new Error();
    const written = restoreSettings(b.data, s);
    expect(written.sort()).toEqual([
      "cashu.P2PKKeys",
      "cashu.keysetCounters",
      "cashu.mints",
      "hashu.settings.poolUrl",
    ]);
    expect(s.getItem("cashu.mnemonic")).toBe("current seed");
    expect(s.getItem("cashu.ndk.seedSignerPrivateKey")).toBe("current-nostr");
    expect(JSON.parse(s.getItem("cashu.keysetCounters")!)).toEqual([
      { id: "a", counter: 1000 },
      { id: "c", counter: 7 },
      { id: "b", counter: 5 },
    ]);
    const mints = JSON.parse(s.getItem("cashu.mints")!);
    expect(mints).toEqual([
      { url: "https://mine.example", keys: ["new"] },
      { url: "https://old.example", keys: [] },
    ]);
    expect(s.getItem("hashu.settings.poolUrl")).toBe(
      "stratum+tcp://old.pool:3333"
    );
    expect(s.getItem("hashu.lastWalletBackup")).toBeNull();
    expect(s.getItem("cashu.worker.outgoing.queue")).toBeNull();
    // Again: nothing changes.
    expect(restoreSettings(b.data, s)).toEqual([]);
  });

  it("writes sign-in keys only where none are held", () => {
    const s = new FakeStorage();
    const b = parseBackupFile(walletFile());
    if (b?.kind !== "wallet") throw new Error();
    restoreSettings(b.data, s);
    expect(s.getItem("cashu.ndk.seedSignerPrivateKey")).toBe("old-nostr");
  });

  it("ignores malformed counter rows", () => {
    const s = new FakeStorage();
    s.setItem("cashu.keysetCounters", "not json");
    const b = parseBackupFile(
      walletFile({
        "cashu.keysetCounters": JSON.stringify([
          { id: "a", counter: "x" },
          null,
          { id: "b", counter: 2 },
        ]),
      })
    );
    if (b?.kind !== "wallet") throw new Error();
    restoreSettings(b.data, s);
    expect(JSON.parse(s.getItem("cashu.keysetCounters")!)).toEqual([
      { id: "b", counter: 2 },
    ]);
  });
});
