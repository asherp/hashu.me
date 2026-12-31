// The seller's terms box on a first buy at a mine: it gates the create
// button, and creating records the agreement.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const terms = vi.hoisted(() => ({
  due: null as string | null,
  agree: vi.fn(),
}));

vi.mock("src/stores/mineTerms", () => ({
  useMineTermsStore: () => ({
    termsDue: () => terms.due,
    agree: terms.agree,
  }),
}));

let C: any;

beforeAll(async () => {
  (globalThis as any).windowMixin = {};
  C = (await import("../CreateInvoiceDialog.vue")).default;
});

const MINE = "https://mine.hashu.io";

function ctx(over: Record<string, unknown> = {}) {
  return {
    isHashuBuy: true,
    showAmountInput: true,
    activeMintUrl: MINE,
    ...over,
  };
}

describe("CreateInvoiceDialog seller terms", () => {
  beforeEach(() => {
    terms.due = `${MINE}/terms/`;
    terms.agree.mockReset();
  });

  it("is due on a Hashu buy until agreed, never elsewhere", () => {
    expect(C.computed.termsDue.call(ctx())).toBe(`${MINE}/terms/`);
    expect(C.computed.termsDue.call(ctx({ isHashuBuy: false }))).toBeNull();
    expect(
      C.computed.termsDue.call(ctx({ showAmountInput: false }))
    ).toBeNull();
    terms.due = null;
    expect(C.computed.termsDue.call(ctx())).toBeNull();
  });

  it("blocks create until ticked", () => {
    const base = {
      activeMintErrored: false,
      isHashuOnchain: false,
      isOnchain: false,
      isBolt12: false,
      buyAmountError: "",
      invoiceData: { amount: 5 },
    };
    expect(
      C.computed.canCreate.call({ ...base, termsDue: "x", termsAgreed: false })
    ).toBe(false);
    expect(
      C.computed.canCreate.call({ ...base, termsDue: "x", termsAgreed: true })
    ).toBe(true);
    expect(
      C.computed.canCreate.call({ ...base, termsDue: null, termsAgreed: false })
    ).toBe(true);
  });

  it("records agreement when the buy starts", async () => {
    const requestHashuOnchain = vi.fn();
    await C.methods.requestMintButton.call({
      canCreate: true,
      termsDue: "x",
      activeMintUrl: MINE,
      isHashuOnchain: true,
      requestHashuOnchain,
    });
    expect(terms.agree).toHaveBeenCalledWith(MINE);
    expect(requestHashuOnchain).toHaveBeenCalled();

    terms.agree.mockReset();
    await C.methods.requestMintButton.call({
      canCreate: false,
      termsDue: "x",
      activeMintUrl: MINE,
    });
    expect(terms.agree).not.toHaveBeenCalled();
  });
});
