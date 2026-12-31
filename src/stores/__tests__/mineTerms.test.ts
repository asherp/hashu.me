// Seller terms agreed per mine: asked on the first buy, and again only
// when the mine links new terms.
import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useMineTermsStore } from "src/stores/mineTerms";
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
});
