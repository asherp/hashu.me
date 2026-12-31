// Mine terms agreed per mine: asked in a popup before a first buy, and
// again only when the mine links new terms.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { gateBuy, useMineTermsStore } from "src/stores/mineTerms";
import { usePriceStore } from "src/stores/price";

const MINE = "https://mine.example";

describe("mineTerms store", () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  it("asks once per mine and terms link", () => {
    const price = usePriceStore();
    const terms = useMineTermsStore();
    expect(terms.termsDue(MINE)).toBeNull();

    price.hashuSeller = { [MINE]: { name: "S", termsUrl: `${MINE}/terms/` } };
    expect(terms.termsDue(MINE)).toBe(`${MINE}/terms/`);
    terms.agree(MINE);
    expect(terms.termsDue(MINE)).toBeNull();

    price.hashuSeller = {
      [MINE]: { name: "S", termsUrl: `${MINE}/terms-v2/` },
    };
    expect(terms.termsDue(MINE)).toBe(`${MINE}/terms-v2/`);
  });

  it("records nothing when the mine links no terms", () => {
    const price = usePriceStore();
    const terms = useMineTermsStore();
    price.hashuSeller = { [MINE]: { name: "S", termsUrl: null } };
    terms.agree(MINE);
    expect(terms.agreed).toEqual({});
    expect(terms.termsDue(MINE)).toBeNull();
  });

  it("gates a buy: asks when due, goes on once agreed or cancelled", async () => {
    const price = usePriceStore();
    const terms = useMineTermsStore();
    price.hashuSeller = { [MINE]: { name: "S", termsUrl: `${MINE}/terms/` } };
    const then = vi.fn();
    await terms.gate(MINE, then);
    expect(then).not.toHaveBeenCalled();
    expect(terms.asking?.mintUrl).toBe(MINE);

    terms.cancel();
    expect(terms.asking).toBeNull();
    expect(terms.termsDue(MINE)).not.toBeNull();

    await terms.gate(MINE, then);
    terms.confirm();
    expect(then).toHaveBeenCalledTimes(1);
    expect(terms.asking).toBeNull();
    expect(terms.termsDue(MINE)).toBeNull();

    await terms.gate(MINE, then);
    expect(then).toHaveBeenCalledTimes(2);
    terms.confirm(); // nothing asked: no-op
    expect(then).toHaveBeenCalledTimes(2);
  });

  it("learns an unknown mine's seller before deciding", async () => {
    const price = usePriceStore();
    const terms = useMineTermsStore();
    const fetch = vi
      .spyOn(price, "fetchHashuInfo")
      .mockImplementation(async (url: string) => {
        price.hashuSeller = { [url]: { name: "S", termsUrl: `${url}/terms/` } };
      });
    const then = vi.fn();
    await terms.gate(MINE, then);
    expect(fetch).toHaveBeenCalledWith(MINE);
    expect(then).not.toHaveBeenCalled();
    expect(terms.asking?.mintUrl).toBe(MINE);
  });

  it("goes on at once without a mine, or for units other than TiH", async () => {
    const terms = useMineTermsStore();
    const then = vi.fn();
    await terms.gate("", then);
    await gateBuy(MINE, "sat", then);
    expect(then).toHaveBeenCalledTimes(2);
    usePriceStore().hashuSeller = {
      [MINE]: { name: "S", termsUrl: `${MINE}/terms/` },
    };
    await gateBuy(MINE, "tih", then);
    expect(then).toHaveBeenCalledTimes(2);
    expect(terms.asking?.mintUrl).toBe(MINE);
  });
});
