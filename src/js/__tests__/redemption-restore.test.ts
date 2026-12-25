import { describe, expect, it, vi } from "vitest";
import {
  findRedemptions,
  historyInvoiceFor,
  missingRedemptions,
  restoreUrl,
  SECRETS_PER_CALL,
} from "src/js/redemption-restore";
import { PaymentMethod } from "src/stores/walletTypes";

const r = (quote: string, state = "PAID", extra: any = {}) => ({
  redemption: "rid",
  quote,
  request: "{}",
  unit: "tih",
  amount: 1024,
  fee_reserve: 1024,
  state,
  created_time: 1766000000,
  paid_time: 1766000600,
  spent_tih: 1100,
  ...extra,
});

const reply = (status: number, body: any = {}) =>
  ({ ok: status < 300, status, json: async () => body } as any);

describe("redemption restore", () => {
  it("builds the route from the mine URL", () => {
    expect(restoreUrl("https://m.example/")).toBe(
      "https://m.example/v1/hashu/redemptions/restore"
    );
  });

  it("splits many secrets over calls and drops duplicates", async () => {
    const secrets = Array.from({ length: SECRETS_PER_CALL + 1 }, (_, i) =>
      String(i)
    );
    const f = vi
      .fn()
      .mockResolvedValueOnce(reply(200, { redemptions: [r("a"), { x: 1 }] }))
      .mockResolvedValueOnce(reply(200, { redemptions: [r("a"), r("b")] }));
    const out = await findRedemptions("https://m", secrets, f);
    expect(out.map((x) => x.quote)).toEqual(["a", "b"]);
    expect(f).toHaveBeenCalledTimes(2);
    expect(JSON.parse(f.mock.calls[1][1].body).secrets).toEqual([
      String(SECRETS_PER_CALL),
    ]);
  });

  it("answers none from a mine without the route, throws on errors", async () => {
    expect(
      await findRedemptions("https://m", ["s"], async () => reply(404))
    ).toEqual([]);
    expect(
      await findRedemptions("https://m", ["s"], async () => reply(405))
    ).toEqual([]);
    expect(
      await findRedemptions("https://m", ["s"], async () => reply(200, {}))
    ).toEqual([]);
    await expect(
      findRedemptions("https://m", ["s"], async () => reply(500))
    ).rejects.toThrow("HTTP 500");
  });

  it("writes rows like the wallet's own", () => {
    const paid = historyInvoiceFor(r("a"), "https://m");
    expect(paid).toMatchObject({
      amount: -1100,
      quote: "a",
      status: "paid",
      mint: "https://m",
      unit: "tih",
      type: PaymentMethod.Hashrate,
      memo: "Redeemed to pool",
    });
    expect(paid.meltQuote.fee_paid).toBe(76);
    expect(paid.date).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
    expect(paid.paidDate).toBeTruthy();

    const open = historyInvoiceFor(
      r("b", "PENDING", { spent_tih: null, paid_time: null }),
      "https://m"
    );
    expect(open).toMatchObject({ amount: -2048, status: "pending" });
    expect(open.paidDate).toBeUndefined();
    expect(open.meltQuote.fee_paid).toBeUndefined();
    // A paid melt the ledger forgot: charged in full.
    expect(
      historyInvoiceFor(r("c", "PAID", { spent_tih: null }), "m").amount
    ).toBe(-2048);
  });

  it("keeps only redemptions History lacks", () => {
    expect(
      missingRedemptions([r("a"), r("b")], ["b"]).map((x) => x.quote)
    ).toEqual(["a"]);
  });
});
