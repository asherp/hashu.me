// The terms popup before a first buy at a mine: the mine's terms as text
// in a scroll box (never as HTML), the box to agree, and Continue.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { Quasar } from "quasar";

const http = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("axios", () => ({ default: { get: http.get } }));

import MineTermsDialog from "src/components/MineTermsDialog.vue";
import { usePriceStore } from "src/stores/price";
import { useMineTermsStore } from "src/stores/mineTerms";

const MINE = "https://mine.example";

function render() {
  return mount(MineTermsDialog, {
    global: {
      plugins: [Quasar],
      stubs: { QDialog: { template: "<div><slot /></div>" } },
    },
  });
}

describe("MineTermsDialog", () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    http.get.mockReset();
    usePriceStore().hashuSeller = {
      [MINE]: { name: "S", termsUrl: `${MINE}/terms/` },
    };
  });

  it("shows the mine's terms as text and goes on once ticked", async () => {
    http.get.mockResolvedValue({
      data: "# Terms\n\n<script>x</script> **Hi**",
    });
    const terms = useMineTermsStore();
    const then = vi.fn();
    const w = render();
    terms.ask(MINE, then);
    await flushPromises();
    expect(http.get.mock.calls[0][0]).toBe(`${MINE}/terms.md`);
    const box = w.find('[data-testid="mine-terms-text"]');
    expect(box.text()).toContain("Terms");
    expect(box.text()).toContain("<script>x</script> Hi");
    expect(box.find("script").exists()).toBe(false);
    expect(w.text()).toContain("mine.example");

    const go = () => w.find('[data-testid="mine-terms-continue"]');
    expect(go().attributes("disabled")).toBeDefined();
    await w.find('[data-testid="mine-terms-agree"]').trigger("click");
    expect(go().attributes("disabled")).toBeUndefined();
    await go().trigger("click");
    expect(then).toHaveBeenCalled();
    expect(terms.termsDue(MINE)).toBeNull();
  });

  it("falls back to the link when the text can't load", async () => {
    http.get.mockRejectedValue(new Error("cors"));
    const w = render();
    useMineTermsStore().ask(MINE);
    await flushPromises();
    expect(w.find('[data-testid="mine-terms-text"]').exists()).toBe(false);
    expect(w.find('[data-testid="mine-terms-loading"]').exists()).toBe(false);
    expect(w.find("a").attributes("href")).toBe(`${MINE}/terms/`);
  });

  it("fetches nothing for terms on another host, and cancels", async () => {
    usePriceStore().hashuSeller = {
      [MINE]: { name: "S", termsUrl: "https://other.example/tos" },
    };
    const terms = useMineTermsStore();
    const w = render();
    terms.ask(MINE);
    await flushPromises();
    expect(http.get).not.toHaveBeenCalled();
    await w
      .findAll("button")
      .find((b) => b.text() === "Cancel")!
      .trigger("click");
    expect(terms.asking).toBeNull();
  });
});
