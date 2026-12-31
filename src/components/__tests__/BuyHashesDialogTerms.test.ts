// Buy hashes with sats: switching to a mine whose terms are due opens the
// terms popup, and Review asks first, then goes on once agreed.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const terms = vi.hoisted(() => ({
  due: null as string | null,
  ask: vi.fn(),
}));
vi.mock("src/stores/mineTerms", () => ({
  useMineTermsStore: () => ({ termsDue: () => terms.due, ask: terms.ask }),
}));
const price = vi.hoisted(() => ({ fetchHashuPrice: vi.fn() }));
vi.mock("src/stores/price", () => ({ usePriceStore: () => price }));

let C: any;
beforeAll(async () => {
  (globalThis as any).windowMixin = {};
  C = (await import("../BuyHashesDialog.vue")).default;
});

const MINE = "https://mine.hashu.io";

describe("BuyHashesDialog mine terms", () => {
  beforeEach(() => {
    terms.due = `${MINE}/terms/`;
    terms.ask.mockReset();
  });

  it("is due for the chosen mine only", () => {
    expect(C.computed.termsDue.call({ store: { toUrl: MINE } })).toBe(
      `${MINE}/terms/`
    );
    expect(C.computed.termsDue.call({ store: { toUrl: "" } })).toBeNull();
  });

  it("asks when a mine with terms due is picked while open", () => {
    C.watch.termsDue.call({ store: { show: true, toUrl: MINE } }, "x");
    expect(terms.ask).toHaveBeenCalledWith(MINE);
    terms.ask.mockReset();
    C.watch.termsDue.call({ store: { show: false, toUrl: MINE } }, "x");
    C.watch.termsDue.call({ store: { show: true, toUrl: MINE } }, null);
    expect(terms.ask).not.toHaveBeenCalled();
  });

  it("asks before Review, then reviews once agreed", async () => {
    const quote = vi.fn(async () => {});
    const self: any = {
      termsDue: "x",
      busy: false,
      store: { toUrl: MINE, quote },
    };
    self.review = () => C.methods.review.call(self);
    await self.review();
    expect(quote).not.toHaveBeenCalled();
    const [url, then] = terms.ask.mock.calls[0];
    expect(url).toBe(MINE);
    self.termsDue = null;
    await then();
    expect(quote).toHaveBeenCalledTimes(1);
    expect(self.busy).toBe(false);
  });

  it("fetches the price of a newly picked mine", () => {
    C.methods.onTargetChange.call({}, "https://other.example");
    expect(price.fetchHashuPrice).toHaveBeenCalledWith("https://other.example");
  });
});
