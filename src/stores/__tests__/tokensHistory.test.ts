import "fake-indexeddb/auto";
// Sent and received voucher history: sorted live from IndexedDB, edited
// (amount keeps its sign, added amounts grow away from zero), marked paid,
// deleted, and looked up by token.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cashuDb } from "src/stores/dexie";
import { useTokensStore } from "src/stores/tokens";

const settle = () => new Promise((r) => setTimeout(r, 20));

beforeEach(async () => {
  localStorage.clear();
  await cashuDb.ecashHistory.clear();
});

describe("voucher history", () => {
  it("loads sorted by date then id, and follows the table", async () => {
    await cashuDb.ecashHistory.bulkPut([
      { id: "b", date: "2026-01-02", amount: 1, status: "paid" } as any,
      { id: "a", date: "2026-01-02", amount: 2, status: "paid" } as any,
      { id: "c", date: "2026-01-01", amount: 3, status: "paid" } as any,
    ]);
    const store = useTokensStore();
    await store.initEcashHistory();
    expect(store.historyTokens.map((t) => t.id)).toEqual(["c", "a", "b"]);
    await store.initEcashHistory(); // subscribes once
    await cashuDb.ecashHistory.put({
      id: "d",
      date: "2025-12-31",
      amount: 4,
      status: "pending",
    } as any);
    await settle();
    expect(store.historyTokens[0].id).toBe("d");
    // Nothing in localStorage to migrate: just reloads.
    await store.migrateHistoryTokensFromLocalStorage();
    expect(store.historyTokens).toHaveLength(4);
  });

  it("edits amounts keeping their sign, status, token and fee", async () => {
    const store = useTokensStore();
    store.addPendingToken({ amount: -8, token: "t1", mint: "m", unit: "sat" });
    store.addPaidToken({ amount: 5, token: "t2", mint: "m", unit: "sat" });
    expect(store.editHistoryToken("t1", { newAmount: 3 })!.amount).toBe(-3);
    expect(store.editHistoryToken("t1", { addAmount: 2 })!.amount).toBe(-5);
    expect(store.editHistoryToken("t2", { addAmount: 2 })!.amount).toBe(7);
    const edited = store.editHistoryToken("t1", {
      newToken: "t1b",
      newStatus: "paid",
      newFee: 1,
    })!;
    expect(edited).toMatchObject({ token: "t1b", status: "paid", fee: 1 });
    expect(store.editHistoryToken("t2")!.amount).toBe(7);
    expect(store.editHistoryToken("missing", { newAmount: 1 })).toBeUndefined();
    await settle();
    const rows = await cashuDb.ecashHistory.toArray();
    expect(rows.find((r) => r.token === "t1b")).toMatchObject({ amount: -5 });
  });

  it("marks pending vouchers paid, deletes, and finds by token", async () => {
    const store = useTokensStore();
    store.addPendingToken({ amount: -8, token: "t1", mint: "m", unit: "sat" });
    store.setTokenPaid("t1");
    store.setTokenPaid("nope");
    expect(store.tokenAlreadyInHistory("t1")).toMatchObject({ status: "paid" });
    expect(store.tokenAlreadyInHistory("t1")!.paidDate).toBeTruthy();
    store.deleteToken("t1");
    store.deleteToken("nope");
    expect(store.tokenAlreadyInHistory("t1")).toBeUndefined();
    await settle();
    expect(await cashuDb.ecashHistory.count()).toBe(0);
  });

  it("logs, not throws, when IndexedDB refuses a write", async () => {
    const store = useTokensStore();
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const put = vi
      .spyOn(cashuDb.ecashHistory, "put")
      .mockRejectedValueOnce(new Error("quota") as never);
    store.addPaidToken({ amount: 1, token: "t", mint: "m", unit: "sat" });
    const del = vi
      .spyOn(cashuDb.ecashHistory, "delete")
      .mockRejectedValueOnce(new Error("locked") as never);
    store.deleteToken("t");
    await settle();
    expect(err).toHaveBeenCalledTimes(2);
    put.mockRestore();
    del.mockRestore();
  });
});
