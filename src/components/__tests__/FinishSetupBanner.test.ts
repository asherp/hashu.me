import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { Quasar } from "quasar";
import { createI18n } from "vue-i18n";
import messages from "src/i18n";
import FinishSetupBanner from "src/components/FinishSetupBanner.vue";
import { useWelcomeStore, WELCOME_SLIDES } from "src/stores/welcome";
import { useUiStore } from "src/stores/ui";
import { useMineTermsStore } from "src/stores/mineTerms";

let push: ReturnType<typeof vi.fn>;
function render() {
  const i18n = createI18n({ locale: "en-US", legacy: true, messages });
  return mount(FinishSetupBanner, {
    global: { plugins: [Quasar, i18n], mocks: { $router: { push } } },
  });
}

describe("FinishSetupBanner", () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    push = vi.fn();
  });

  it("hides for a set-up wallet and while buying", async () => {
    expect(render().find('[data-testid="finish-setup-banner"]').exists()).toBe(
      false
    );
    useWelcomeStore().startFromCheckout();
    useUiStore().showCreateInvoiceDialog = true;
    expect(render().find('[data-testid="finish-setup-banner"]').exists()).toBe(
      false
    );
    useUiStore().showCreateInvoiceDialog = false;
    useMineTermsStore().asking = { mintUrl: "https://m.example" };
    expect(render().find('[data-testid="finish-setup-banner"]').exists()).toBe(
      false
    );
  });

  it("finishes setup from the seed", async () => {
    useWelcomeStore().startFromCheckout();
    const w = render();
    expect(w.text()).toContain("Back up your wallet");
    await w.find('[data-testid="finish-setup"]').trigger("click");
    expect(useWelcomeStore().showWelcome).toBe(true);
    expect(useWelcomeStore().currentSlide).toBe(WELCOME_SLIDES.seed);
    expect(push).toHaveBeenCalledWith("/welcome");
  });
});
