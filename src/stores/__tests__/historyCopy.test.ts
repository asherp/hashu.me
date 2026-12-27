import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

vi.mock("src/stores/wallet", () => ({ useWalletStore: () => ({}) }));

const { cashuDb } = await import("src/stores/dexie");
const { useHistoryCopyStore, COPY_DEBOUNCE_MS } = await import(
  "src/stores/historyCopy"
);
const { COPY_KEY } = await import("src/js/history-copy");
const { storageFull } = await import("src/js/storage-full");

async function clearAll() {
  await Promise.all([
    cashuDb.paymentHistory.clear(),
    cashuDb.ecashHistory.clear(),
    cashuDb.mintQuotes.clear(),
    cashuDb.meltQuotes.clear(),
  ]);
}

beforeEach(async () => {
  setActivePinia(createPinia());
  localStorage.clear();
  await clearAll();
});
afterEach(() => {
  useHistoryCopyStore().stop();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("history copy store", () => {
  it("never copies an empty History", async () => {
    const s = useHistoryCopyStore();
    localStorage.setItem(COPY_KEY, "older");
    expect(await s.save()).toBe(false);
    expect(localStorage.getItem(COPY_KEY)).toBe("older");
    expect(await s.restoreIfEmpty()).toBe(0);
  });

  it("brings an emptied History back, quotes too", async () => {
    const s = useHistoryCopyStore();
    await cashuDb.paymentHistory.bulkAdd([
      { id: "r1", quote: "m1", status: "paid", method: "hashrate" },
      { id: "r2", quote: "m2", status: "paid", method: "hashrate" },
    ]);
    await cashuDb.meltQuotes.put({
      quote: "m1",
      amount: 5,
      method: "hashrate",
    });
    await cashuDb.ecashHistory.put({ id: "e1", amount: 3 });
    expect(await s.save()).toBe(true);
    // History still there: nothing to do.
    expect(await s.restoreIfEmpty()).toBe(0);
    await clearAll();
    expect(await s.restoreIfEmpty()).toBe(3);
    expect(await cashuDb.paymentHistory.count()).toBe(2);
    expect(await cashuDb.ecashHistory.count()).toBe(1);
    expect((await cashuDb.meltQuotes.get("m1"))?.amount).toBe(5);
  });

  it("does nothing with a broken copy", async () => {
    localStorage.setItem(COPY_KEY, "gz1:???");
    expect(await useHistoryCopyStore().restoreIfEmpty()).toBe(0);
  });

  it("keeps the older copy when it can't write", async () => {
    const s = useHistoryCopyStore();
    await cashuDb.ecashHistory.put({ id: "e1", amount: 3 });
    localStorage.setItem(COPY_KEY, "older");
    vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    expect(await s.save()).toBe(false);
    expect(s.error).toContain("QuotaExceeded");
    expect(storageFull.at).toBeGreaterThan(0);
    vi.restoreAllMocks();
    expect(localStorage.getItem(COPY_KEY)).toBe("older");
  });

  it("follows History while the wallet is open", async () => {
    const s = useHistoryCopyStore();
    const save = vi.spyOn(s, "save").mockResolvedValue(true);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    s.start();
    s.start(); // once
    await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1));
    vi.advanceTimersByTime(COPY_DEBOUNCE_MS);
    expect(save).toHaveBeenCalledTimes(1);
    s.schedule();
    s.schedule();
    vi.advanceTimersByTime(COPY_DEBOUNCE_MS);
    expect(save).toHaveBeenCalledTimes(2);
    s.schedule();
    s.stop();
    vi.advanceTimersByTime(COPY_DEBOUNCE_MS);
    expect(save).toHaveBeenCalledTimes(2);
  });
});
