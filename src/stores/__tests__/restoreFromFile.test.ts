import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { cashuDb } from "src/stores/dexie";
import {
  sharesDb,
  useRedemptionSharesStore,
} from "src/stores/redemptionShares";
import { useStorageStore } from "src/stores/storage";
import { usePaymentHistoryStore } from "src/stores/paymentHistory";
import { useTokensStore } from "src/stores/tokens";
import { parseBackupFile, SHARES_KEY } from "src/js/backup-restore";
import { leafHash, merkleRootHex, type MinedShare } from "src/js/share-proofs";

const wallet = vi.hoisted(() => ({ syncPaymentHistoryCache: vi.fn() }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet }));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
}));

const GENESIS =
  "0100000000000000000000000000000000000000000000000000000000000000" +
  "000000003ba3edfd7a7b12b27ac72c3e67768f617fc81bc3888a51323a9fb8aa" +
  "4b1e5e4a29ab5f49ffff001d1dac2b7c";
const URL_ = "https://mine.example/checkout/api/redemption/ab";
const share = (seq: number): MinedShare => ({
  seq,
  header: GENESIS,
  target_bits: 0x1d00ffff,
  ntime: 1231006505 + seq,
});

beforeEach(async () => {
  setActivePinia(createPinia());
  await sharesDb.shares.clear();
  await sharesDb.records.clear();
  await sharesDb.rejected.clear();
  await cashuDb.paymentHistory.clear();
  await cashuDb.ecashHistory.clear();
  await cashuDb.meltQuotes.clear();
  localStorage.clear();
});

describe("restore shares from a file", () => {
  it("adds shares past what's held and keeps a verified root", async () => {
    const s = useRedemptionSharesStore();
    const all = [0, 1, 2].map(share);
    const root = merkleRootHex(all.map(leafHash));
    const n = await s.importJson({
      progress_url: URL_,
      status: "verified",
      leaf_count: 3,
      mine_root: root,
      shares: [all[2], all[0], all[1]],
      rejected: [{ seq: 0, target_bits: 0x1d00ffff, ntime: 1, header: null }],
    });
    expect(n).toBe(3);
    const rec = await s.load(URL_);
    expect(rec.held).toBe(3);
    expect(rec.status).toBe("verified");
    expect(rec.rejectedHeld).toBe(1);
    // Again: nothing new.
    expect(
      await s.importJson({ progress_url: URL_, shares: all.map((x) => x) })
    ).toBe(0);
  });

  it("leaves a file with a broken share out whole", async () => {
    const s = useRedemptionSharesStore();
    const n = await s.importJson({
      progress_url: URL_,
      shares: [share(0), { ...share(1), header: "zz" }],
    });
    expect(n).toBe(0);
    expect((await s.load(URL_)).status).toBe("pending");
    expect(await s.importJson({ progress_url: URL_, shares: [{}] })).toBe(0);
  });
});

describe("storage restoreParts", () => {
  it("adds missing history rows and refreshes the lists", async () => {
    const backup = parseBackupFile(
      JSON.stringify({
        "cashu.mnemonic": "old",
        "hashu.settings.poolUrl": "stratum+tcp://p:1",
        "cashu.dexie.db.paymentHistory": JSON.stringify([
          {
            id: "r1",
            direction: "outgoing",
            method: "hashrate",
            quote: "q1",
            status: "paid",
            mint: "https://mine.example",
            unit: "tih",
            amount: -5,
            date: "2026-12-10 10:00:00",
          },
        ]),
        "cashu.dexie.db.meltQuotes": JSON.stringify([
          { quote: "q1", amount: 5, request: "{}" },
        ]),
        "cashu.dexie.db.ecashHistory": JSON.stringify([
          { id: "e1", status: "paid", amount: 3, token: "t", date: "x" },
        ]),
      })
    )!;
    const storage = useStorageStore();
    const sync = wallet.syncPaymentHistoryCache;
    const done = await storage.restoreParts(backup, ["history"]);
    expect(done).toEqual({ history: 2, shares: 0, settings: 0 });
    expect(await cashuDb.paymentHistory.get("r1")).toBeTruthy();
    expect(usePaymentHistoryStore().paymentHistory.map((p) => p.id)).toEqual([
      "r1",
    ]);
    expect(useTokensStore().historyTokens.map((t: any) => t.id)).toEqual([
      "e1",
    ]);
    expect(sync).toHaveBeenCalled();
    expect(localStorage.getItem("hashu.settings.poolUrl")).toBeNull();

    const settings = await storage.restoreParts(backup, ["settings"]);
    expect(settings.settings).toBe(1);
    expect(localStorage.getItem("hashu.settings.poolUrl")).toBe(
      "stratum+tcp://p:1"
    );
    expect(localStorage.getItem("cashu.mnemonic")).not.toBe("old");
  });

  it("restores shares from a shares file, only when picked", async () => {
    const backup = parseBackupFile(
      JSON.stringify({
        kind: "hashu-wallet-shares",
        redemptions: [{ progress_url: URL_, shares: [share(0)] }],
      })
    )!;
    const storage = useStorageStore();
    expect((await storage.restoreParts(backup, [])).shares).toBe(0);
    expect((await storage.restoreParts(backup, ["shares"])).shares).toBe(1);
  });

  it("restores shares from a wallet backup that holds them", async () => {
    const s = useRedemptionSharesStore();
    await s.importJson({ progress_url: URL_, shares: [share(0), share(1)] });
    const held = await s.exportAllJson(false);
    expect(held).not.toContain("\n");
    await sharesDb.shares.clear();
    await sharesDb.records.clear();
    setActivePinia(createPinia());
    const backup = parseBackupFile(
      JSON.stringify({ "cashu.mints": "[]", [SHARES_KEY]: held })
    )!;
    const storage = useStorageStore();
    expect((await storage.restoreParts(backup, ["history"])).shares).toBe(0);
    expect((await storage.restoreParts(backup, ["shares"])).shares).toBe(2);
    expect(localStorage.getItem(SHARES_KEY)).toBeNull();
  });

  it("old import puts backup shares in their database, not localStorage", async () => {
    const s = useRedemptionSharesStore();
    await s.importJson({ progress_url: URL_, shares: [share(0)] });
    const held = await s.exportAllJson(false);
    await sharesDb.shares.clear();
    await sharesDb.records.clear();
    setActivePinia(createPinia());
    const loc = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...loc, reload: vi.fn() },
    });
    await useStorageStore().restoreFromBackup({ [SHARES_KEY]: held });
    expect(localStorage.getItem(SHARES_KEY)).toBeNull();
    expect((await useRedemptionSharesStore().load(URL_)).held).toBe(1);
    await useStorageStore().restoreFromBackup({ [SHARES_KEY]: "{oops" });
    Object.defineProperty(window, "location", {
      configurable: true,
      value: loc,
    });
  });
});
