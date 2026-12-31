// The seller's terms box on a first buy at a mine.
import { beforeEach, describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { Quasar } from "quasar";
import MineTermsCheck from "src/components/MineTermsCheck.vue";
import { usePriceStore } from "src/stores/price";
import { useMineTermsStore } from "src/stores/mineTerms";

const MINE = "https://mine.example";

function render(props: Record<string, unknown> = {}) {
  return mount(MineTermsCheck, {
    props: { mintUrl: MINE, modelValue: false, ...props },
    global: { plugins: [Quasar] },
  });
}

describe("MineTermsCheck", () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    usePriceStore().hashuSeller = {
      [MINE]: { name: "Pembroke Creative, LLC", termsUrl: `${MINE}/terms/` },
    };
  });

  it("names the seller and links the terms", () => {
    const w = render();
    expect(w.text()).toContain("Sold by Pembroke Creative, LLC");
    expect(w.text()).toContain("I agree to the Terms of Service");
    expect(w.find("a").attributes("href")).toBe(`${MINE}/terms/`);
  });

  it("emits the tick", async () => {
    const w = render();
    await w.find('[data-testid="mine-terms-agree"]').trigger("click");
    expect(w.emitted("update:modelValue")?.[0]).toEqual([true]);
  });

  it("shows nothing once agreed, without terms, or without a mine", () => {
    useMineTermsStore().agree(MINE);
    expect(render().find('[data-testid="mine-terms"]').exists()).toBe(false);
    localStorage.clear();
    setActivePinia(createPinia());
    expect(render().find('[data-testid="mine-terms"]').exists()).toBe(false);
    expect(
      render({ mintUrl: "" }).find('[data-testid="mine-terms"]').exists()
    ).toBe(false);
  });
});
