import "fake-indexeddb/auto";
// The wallet's data migrations: registering them, running pending ones in
// order (stopping at a failure), and each migration's effect.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reactive } from "vue";

const wallet = vi.hoisted(() => ({ store: null as any }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet.store }));
vi.mock("./wallet", () => ({ useWalletStore: () => wallet.store }));

const { useMigrationsStore } = await import("src/stores/migrations");
const { useMintsStore } = await import("src/stores/mints");
const { useSettingsStore } = await import("src/stores/settings");
const { useNostrMintBackupStore } = await import("src/stores/nostrMintBackup");
const { usePaymentHistoryStore } = await import("src/stores/paymentHistory");
const { useTokensStore } = await import("src/stores/tokens");

beforeEach(() => {
  wallet.store = reactive({ syncPaymentHistoryCache: vi.fn() });
  localStorage.clear();
  const m = useMigrationsStore();
  m.migrations = [];
  m.currentVersion = 0;
});

describe("running migrations", () => {
  it("runs pending migrations in order and stops at a failure", async () => {
    const m = useMigrationsStore();
    const ran: number[] = [];
    const add = (version: number, fail = false) =>
      m.registerMigration({
        version,
        name: `v${version}`,
        description: "",
        execute: async () => {
          if (fail) throw new Error("broken");
          ran.push(version);
        },
      });
    add(3);
    add(1);
    add(1);
    add(2, true);
    add(4);
    expect(m.migrations.map((x) => x.version)).toEqual([1, 2, 3, 4]);
    await m.runMigrations();
    expect(ran).toEqual([1]);
    expect(m.currentVersion).toBe(1);

    m.migrations = [];
    m.currentVersion = 9;
    add(5);
    await m.runMigrations();
    expect(ran).toEqual([1]);
  });

  it("registers the app's five migrations", () => {
    const m = useMigrationsStore();
    m.initMigrations();
    expect(m.migrations.map((x) => x.version)).toEqual([1, 2, 3, 4, 5]);
  });

  it("runs the app's migrations end to end", async () => {
    const m = useMigrationsStore();
    m.initMigrations();
    useNostrMintBackupStore().forceBackup = vi.fn(async () => undefined) as any;
    usePaymentHistoryStore().migrateLegacyInvoiceHistoryFromLocalStorage =
      vi.fn(async () => undefined) as any;
    useTokensStore().migrateHistoryTokensFromLocalStorage = vi.fn(
      async () => undefined
    ) as any;
    await m.runMigrations();
    expect(m.currentVersion).toBe(5);
    expect(wallet.store.syncPaymentHistoryCache).toHaveBeenCalled();
  });
});

describe("each migration", () => {
  it("moves the old stablenut mint to its new address", async () => {
    const ms = useMintsStore();
    const m = useMigrationsStore();
    ms.mints = [
      { url: "https://stablenut.umint.cash", keys: [], keysets: [] },
      { url: "https://other.example", keys: [], keysets: [] },
    ] as any;
    ms.activeMintUrl = "https://stablenut.umint.cash";
    await m.migrateStablenutsToCash();
    expect(ms.mints[0].url).toBe("https://stablenut.cashu.network");
    expect(ms.activeMintUrl).toBe("https://stablenut.cashu.network");
    await m.migrateStablenutsToCash();
  });

  it("adds the Primal relay, turns on mint backup and clears recs", async () => {
    const settings = useSettingsStore();
    const backup = useNostrMintBackupStore();
    backup.forceBackup = vi.fn(async () => undefined) as any;
    settings.defaultNostrRelays = ["wss://a.example"] as any;
    settings.nostrMintBackupEnabled = false;
    localStorage.setItem("cashu.ndk.mintRecommendations", "[]");
    const m = useMigrationsStore();
    await m.migrateAddPrimalRelayAndEnableBackupAndClearMintRecs();
    expect(settings.defaultNostrRelays).toContain("wss://relay.primal.net ");
    expect(settings.nostrMintBackupEnabled).toBe(true);
    expect(backup.forceBackup).toHaveBeenCalled();
    expect(localStorage.getItem("cashu.ndk.mintRecommendations")).toBe(null);

    // Second run: already there.
    await m.migrateAddPrimalRelayAndEnableBackupAndClearMintRecs();
    expect(backup.forceBackup).toHaveBeenCalledTimes(1);

    // A non-array relay setting is replaced.
    settings.defaultNostrRelays = "bad" as any;
    await m.migrateAddPrimalRelayAndEnableBackupAndClearMintRecs();
    expect(settings.defaultNostrRelays).toEqual(["wss://relay.primal.net "]);
  });

  it("renames bolt11 to request in the legacy invoice history", async () => {
    const m = useMigrationsStore();
    await m.migrateInvoiceHistoryRequestField();
    localStorage.setItem(
      "cashu.invoiceHistory",
      JSON.stringify([
        { bolt11: "lnbc1", amount: 1 },
        { request: "lno1", amount: 2 },
        { amount: 3 },
      ])
    );
    await m.migrateInvoiceHistoryRequestField();
    const rows = JSON.parse(localStorage.getItem("cashu.invoiceHistory")!);
    expect(rows[0]).toEqual({ request: "lnbc1", amount: 1 });
    expect(rows[1]).toEqual({ request: "lno1", amount: 2 });
    expect(rows[2]).toEqual({ amount: 3 });
    // Nothing left to change.
    await m.migrateInvoiceHistoryRequestField();
  });
});
