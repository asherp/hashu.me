// The mine's terms on the buy screen: a mine whose terms are due (switched
// to here, or its terms just loaded) opens the terms popup, and creating
// asks first, then goes on once agreed.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const terms = vi.hoisted(() => ({
  due: null as string | null,
  ask: vi.fn(),
}));

vi.mock("src/stores/mineTerms", () => ({
  useMineTermsStore: () => ({ termsDue: () => terms.due, ask: terms.ask }),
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

describe("CreateInvoiceDialog mine terms", () => {
  beforeEach(() => {
    terms.due = `${MINE}/terms/`;
    terms.ask.mockReset();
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

  it("opens the popup when terms become due while the screen is open", () => {
    C.watch.termsDue.call(
      { showCreateInvoiceDialog: true, activeMintUrl: MINE },
      "x"
    );
    expect(terms.ask).toHaveBeenCalledWith(MINE);
    terms.ask.mockReset();
    C.watch.termsDue.call(
      { showCreateInvoiceDialog: false, activeMintUrl: MINE },
      "x"
    );
    C.watch.termsDue.call(
      { showCreateInvoiceDialog: true, activeMintUrl: MINE },
      null
    );
    expect(terms.ask).not.toHaveBeenCalled();
  });

  it("asks before creating, then creates once agreed", async () => {
    const requestHashuOnchain = vi.fn();
    const self: any = {
      canCreate: true,
      termsDue: "x",
      activeMintUrl: MINE,
      isHashuOnchain: true,
      requestHashuOnchain,
    };
    self.requestMintButton = () => C.methods.requestMintButton.call(self);
    await self.requestMintButton();
    expect(requestHashuOnchain).not.toHaveBeenCalled();
    const [url, then] = terms.ask.mock.calls[0];
    expect(url).toBe(MINE);
    self.termsDue = null;
    await then();
    expect(requestHashuOnchain).toHaveBeenCalledTimes(1);
  });
});
