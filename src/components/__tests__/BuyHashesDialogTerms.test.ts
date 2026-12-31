// Buy hashes with sats from another mint: a first buy at the mine asks for
// the seller's terms, and paying records the agreement.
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
const price = vi.hoisted(() => ({ fetchHashuPrice: vi.fn() }));
vi.mock("src/stores/price", () => ({ usePriceStore: () => price }));

let C: any;
beforeAll(async () => {
  (globalThis as any).windowMixin = {};
  C = (await import("../BuyHashesDialog.vue")).default;
});

const MINE = "https://mine.hashu.io";

describe("BuyHashesDialog seller terms", () => {
  beforeEach(() => {
    terms.due = `${MINE}/terms/`;
    terms.agree.mockReset();
  });

  it("is due for the chosen mine only", () => {
    expect(C.computed.termsDue.call({ store: { toUrl: MINE } })).toBe(
      `${MINE}/terms/`
    );
    expect(C.computed.termsDue.call({ store: { toUrl: "" } })).toBeNull();
  });

  it("clears the tick when the mine changes", () => {
    const self = { termsAgreed: true };
    C.methods.onTargetChange.call(self, "https://other.example");
    expect(self.termsAgreed).toBe(false);
    expect(price.fetchHashuPrice).toHaveBeenCalledWith("https://other.example");
  });

  it("records agreement on pay, only when ticked", async () => {
    const pay = vi.fn(async () => {});
    await C.methods.pay.call({
      termsAgreed: true,
      store: { toUrl: MINE, pay },
    });
    expect(terms.agree).toHaveBeenCalledWith(MINE);
    expect(pay).toHaveBeenCalledTimes(1);
    terms.agree.mockReset();
    await C.methods.pay.call({
      termsAgreed: false,
      store: { toUrl: MINE, pay },
    });
    expect(terms.agree).not.toHaveBeenCalled();
    expect(pay).toHaveBeenCalledTimes(2);
  });
});
