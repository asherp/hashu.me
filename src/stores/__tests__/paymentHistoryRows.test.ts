// Payment history rows: guessing the method of an old invoice that never
// recorded one, and the row updates (by quote, paid, removed, pruned).
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cashuDb } from "src/stores/dexie";
import {
  buildPaymentRowsFromLegacyInvoice,
  usePaymentHistoryStore,
} from "src/stores/paymentHistory";
import { PaymentMethod } from "src/stores/walletTypes";

vi.mock("src/stores/wallet", () => ({ useWalletStore: () => ({}) }));

const base = {
  amount: 21,
  memo: "",
  date: "2026-03-10T12:00:00.000Z",
  status: "pending",
  mint: "https://mint.example",
  unit: "sat",
} as any;

beforeEach(async () => {
  localStorage.clear();
  await cashuDb.paymentHistory.clear();
  await cashuDb.mintQuotes.clear();
  await cashuDb.meltQuotes.clear();
});

describe("guessing an old invoice's method", () => {
  const method = (inv: any) =>
    buildPaymentRowsFromLegacyInvoice({ ...base, ...inv }).payment.method;

  it("reads fee options, bc addresses, offers and plain invoices", () => {
    expect(method({ quote: "a", network: "bitcoin" })).toBe(
      PaymentMethod.Onchain
    );
    expect(
      method({ quote: "b", mintQuote: { quote: "b", fee_options: [] } })
    ).toBe(PaymentMethod.Onchain);
    expect(
      method({
        quote: "c",
        mintQuote: { quote: "c", amount_paid: 0, request: "bc1qxyz" },
      })
    ).toBe(PaymentMethod.Onchain);
    expect(
      method({ quote: "d", mintQuote: { quote: "d", amount_issued: 0 } })
    ).toBe(PaymentMethod.Bolt12);
    expect(method({ quote: "e", request: "lno1offer" })).toBe(
      PaymentMethod.Bolt12
    );
    expect(method({ quote: "f", request: "lnbc1" })).toBe(PaymentMethod.Bolt11);
    // A negative amount is a melt, and reads its melt quote.
    const melt = buildPaymentRowsFromLegacyInvoice({
      ...base,
      amount: -5,
      quote: "g",
      meltQuote: { quote: "g", request: "lnbc5", state: "PAID" },
    });
    expect(melt.payment.direction).toBe("melt");
    expect(melt.meltQuote?.quote).toBe("g");
  });
});

describe("updating rows", () => {
  it("updates, pays, removes and prunes by quote", async () => {
    const store = usePaymentHistoryStore();
    expect(await store.updatePayment("none", { memo: "x" })).toBe(false);
    expect(await store.removePaymentByQuote("none")).toBe(false);
    expect(await store.setPaymentPaid("none")).toBeUndefined();

    await store.addPayment({ ...base, quote: "q1", request: "lnbc1" });
    await store.addPayment({
      ...base,
      amount: -3,
      quote: "q2",
      meltQuote: { quote: "q2", request: "lnbc3", state: "UNPAID" },
    });
    expect(
      await store.updatePayment("q1", {
        memo: "coffee",
        mintQuote: { quote: "q1", request: "lnbc1", state: "PAID" },
      })
    ).toBe(true);
    await store.updatePayment("q2", {
      meltQuote: { quote: "q2", request: "lnbc3", state: "PAID" },
    });
    expect(store.findPaymentByQuote("q1")?.memo).toBe("coffee");
    expect((await cashuDb.mintQuotes.get("q1"))?.state).toBe("PAID");
    expect((await cashuDb.meltQuotes.get("q2"))?.state).toBe("PAID");

    const paidDate = await store.setPaymentPaid("q1", {
      amount: 22,
      mintQuote: { quote: "q1", request: "lnbc1", state: "ISSUED" },
      meltQuote: { quote: "q1m", request: "lnbc1", state: "PAID" },
    });
    expect(paidDate).toBeTruthy();
    expect(store.findPaymentByQuote("q1")).toMatchObject({
      status: "paid",
      amount: 22,
    });
    await store.upsertMeltQuote({ quote: "q9", state: "UNPAID" }, "bolt11");
    expect(await cashuDb.meltQuotes.get("q9")).toBeTruthy();

    // Two paid rows on the same date sort by id; keep only the newest one.
    await store.addPayment({ ...base, quote: "q3", status: "paid" });
    await store.deleteOldPaidPayments(5); // under the cap: nothing
    expect(
      store.paymentHistory.filter((p) => p.status === "paid")
    ).toHaveLength(2);
    await store.deleteOldPaidPayments(1);
    expect(
      store.paymentHistory.filter((p) => p.status === "paid")
    ).toHaveLength(1);

    expect(await store.removePaymentByQuote("q2")).toBe(true);
    expect(store.findPaymentByQuote("q2")).toBeUndefined();
  });
});
