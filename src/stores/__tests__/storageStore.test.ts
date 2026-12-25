import "fake-indexeddb/auto";
// The storage store: exporting the wallet (localStorage + Dexie tables) as
// a backup file, restoring one, and the local storage clean-up.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reactive } from "vue";

const wallet = vi.hoisted(() => ({ store: null as any }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet.store }));
vi.mock("./wallet", () => ({ useWalletStore: () => wallet.store }));
const notes = vi.hoisted(() => ({
  notifyError: vi.fn(),
  notifySuccess: vi.fn(),
}));
vi.mock("../js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));

const { useStorageStore } = await import("src/stores/storage");
const { useProofsStore } = await import("src/stores/proofs");
const { useTokensStore } = await import("src/stores/tokens");
const { usePaymentHistoryStore } = await import("src/stores/paymentHistory");
const { cashuDb } = await import("src/stores/dexie");

const reload = vi.fn();
const plainStorage = window.localStorage;

/** A Storage-like object whose items are enumerable own properties, so
 * key(), length and JSON.stringify(localStorage) work as in a browser. */
function browserStorage() {
  const s: any = {};
  const def = (k: string, fn: any) =>
    Object.defineProperty(s, k, { value: fn, enumerable: false });
  def("getItem", (k: string) => (k in s ? s[k] : null));
  def("setItem", (k: string, v: any) => (s[k] = String(v)));
  def("removeItem", (k: string) => delete s[k]);
  def("clear", () => Object.keys(s).forEach((k) => delete s[k]));
  def("key", (i: number) => Object.keys(s)[i] ?? null);
  Object.defineProperty(s, "length", { get: () => Object.keys(s).length });
  return s;
}

beforeEach(async () => {
  wallet.store = reactive({ syncPaymentHistoryCache: vi.fn() });
  Object.values(notes).forEach((n) => n.mockClear());
  localStorage.clear();
  await Promise.all([
    cashuDb.paymentHistory.clear(),
    cashuDb.mintQuotes.clear(),
    cashuDb.meltQuotes.clear(),
    cashuDb.ecashHistory.clear(),
  ]);
  Object.defineProperty(window, "location", {
    value: { ...window.location, reload },
    configurable: true,
  });
  reload.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(window, "localStorage", {
    value: plainStorage,
    writable: true,
  });
});

function useBrowserStorage() {
  Object.defineProperty(window, "localStorage", {
    value: browserStorage(),
    writable: true,
  });
}

describe("restoring a backup", () => {
  it("refuses an empty backup", async () => {
    await useStorageStore().restoreFromBackup(null);
    expect(notes.notifyError).toHaveBeenCalledWith(
      "Unrecognized Backup Format!"
    );
  });

  it("puts each table and key back and reloads", async () => {
    const proofs = useProofsStore();
    proofs.addProofs = vi.fn(async () => undefined) as any;
    const backup = {
      "cashu.dexie.db.proofs": JSON.stringify([
        { id: "ks", amount: 8, secret: "s", C: "c" },
      ]),
      "cashu.dexie.db.paymentHistory": JSON.stringify([
        { id: "p1", quote: "q1", amount: 5 },
      ]),
      "cashu.dexie.db.mintQuotes": JSON.stringify([
        { quote: "q1", amount: 5, state: "PAID", mintUrl: "m" },
      ]),
      "cashu.dexie.db.meltQuotes": JSON.stringify([
        { quote: "q2", amount: 3, fee_reserve: 1, state: "PAID" },
      ]),
      "cashu.dexie.db.ecashHistory": JSON.stringify([
        { id: "e1", amount: 2, token: "cashuB1" },
      ]),
      "cashu.invoiceHistory": JSON.stringify([
        {
          amount: 21,
          bolt11: "lnbc1",
          quote: "legacy-q",
          memo: "",
          date: "2024-01-01",
          status: "paid",
          mint: "https://mint.example",
          unit: "sat",
        },
      ]),
      "cashu.historyTokens": JSON.stringify([
        { amount: 4, token: "cashuB2", status: "paid" },
        { id: "keep", amount: 1, token: "cashuB3", status: "paid" },
      ]),
      "cashu.settings.theme": "dark",
    };
    await useStorageStore().restoreFromBackup(backup);
    expect(proofs.addProofs).toHaveBeenCalled();
    expect(await cashuDb.mintQuotes.get("q1")).toBeTruthy();
    expect(await cashuDb.meltQuotes.get("q2")).toBeTruthy();
    const ecash = await cashuDb.ecashHistory.toArray();
    expect(ecash.map((e: any) => e.id)).toContain("keep");
    expect(ecash).toHaveLength(3);
    expect(await cashuDb.paymentHistory.count()).toBeGreaterThan(1);
    expect(localStorage.getItem("cashu.settings.theme")).toBe("dark");
    expect(notes.notifySuccess).toHaveBeenCalledWith("Backup restored");
    expect(reload).toHaveBeenCalled();
  });
});

describe("exporting a backup", () => {
  it("downloads localStorage and every table as one JSON file", async () => {
    useBrowserStorage();
    localStorage.setItem("cashu.mints", "[]");
    await cashuDb.ecashHistory.put({ id: "e1", amount: 1 } as any);
    useProofsStore().getProofs = vi.fn(async () => [
      { id: "ks", amount: 8, secret: "s", C: "c" },
    ]) as any;
    let saved = "";
    const RealBlob = Blob;
    vi.stubGlobal(
      "Blob",
      class extends RealBlob {
        constructor(parts: any[], opts?: any) {
          super(parts, opts);
          saved = parts.join("");
        }
      }
    );
    URL.createObjectURL = vi.fn(() => "blob:backup") as any;
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);
    const before = Date.now();
    await useStorageStore().exportWalletState();
    vi.unstubAllGlobals();
    expect(click).toHaveBeenCalled();
    // The menu's Backup item reads when this last ran.
    expect(useStorageStore().lastWalletBackup).toBeGreaterThanOrEqual(before);
    const json = JSON.parse(saved);
    expect(json["cashu.mints"]).toBe("[]");
    expect(JSON.parse(json["cashu.dexie.db.proofs"])).toHaveLength(1);
    expect(JSON.parse(json["cashu.dexie.db.ecashHistory"])).toHaveLength(1);
    // Shares ride along, so one file restores redemptions whole.
    expect(JSON.parse(json["hashu.dexie.shares"]).kind).toBe(
      "hashu-wallet-shares"
    );
    const link = document.querySelector("a[download]") as HTMLAnchorElement;
    expect(link.download).toMatch(/^cashu_me_backup_.*\.json$/);
    (globalThis as any).event = { target: link };
    link.onclick?.(new MouseEvent("click"));
    expect(document.querySelector("a[download]")).toBe(null);
    expect(notes.notifySuccess).toHaveBeenCalledWith("Wallet backup exported");
  });
});

describe("local storage clean-up", () => {
  function fakeCleanUp() {
    const ph = usePaymentHistoryStore();
    ph.deleteOldPaidPayments = vi.fn(async () => undefined) as any;
    const tokens = useTokensStore();
    tokens.redactOldPaidTokens = vi.fn(async () => {
      localStorage.removeItem("cashu.big");
    }) as any;
  }

  it("cleans up weekly and reports what it freed", async () => {
    fakeCleanUp();
    useBrowserStorage();
    const storage = useStorageStore();
    storage.lastLocalStorageCleanUp = new Date(0) as any;
    localStorage.setItem("cashu.spentProofs", "x".repeat(100));
    await storage.checkLocalStorage();
    expect(localStorage.getItem("cashu.spentProofs")).toBe(null);
    expect(wallet.store.syncPaymentHistoryCache).toHaveBeenCalled();
    expect(
      new Date(storage.lastLocalStorageCleanUp as any).getTime()
    ).toBeGreaterThan(0);

    // Cleaned recently: nothing to do.
    wallet.store.syncPaymentHistoryCache.mockClear();
    await storage.cleanUpLocalStorageScheduler();
    expect(wallet.store.syncPaymentHistoryCache).not.toHaveBeenCalled();

    localStorage.setItem("cashu.big", "y".repeat(50));
    await storage.cleanUpLocalStorage(true);
    expect(notes.notifySuccess).toHaveBeenCalledWith(
      expect.stringContaining("Cleaned up")
    );
  });

  it("cleans up at once when storage is full", async () => {
    fakeCleanUp();
    const storage = useStorageStore();
    const setItem = vi
      .spyOn(localStorage, "setItem")
      .mockImplementationOnce(() => {
        throw new Error("QuotaExceededError");
      });
    await storage.checkLocalStorage();
    expect(setItem).toHaveBeenCalled();
    expect(notes.notifyError).toHaveBeenCalledWith(
      expect.stringContaining("quota exceeded")
    );
    expect(usePaymentHistoryStore().deleteOldPaidPayments).toHaveBeenCalled();
  });

  it("knows when it may read the clipboard", () => {
    expect(useStorageStore().canPasteFromClipboard).toBeFalsy();
  });
});
