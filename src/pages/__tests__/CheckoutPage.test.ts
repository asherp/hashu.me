// Checkout for buyers a mine's website sends to the wallet.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { Quasar } from "quasar";
import { createI18n } from "vue-i18n";
import messages from "src/i18n";
import CheckoutPage from "src/pages/CheckoutPage.vue";
import { useWelcomeStore } from "src/stores/welcome";
import { useMintsStore } from "src/stores/mints";

const wallet = vi.hoisted(() => ({ initializeMnemonic: null as any }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet }));
vi.mock("stores/wallet", () => ({ useWalletStore: () => wallet }));
const useWalletStore = () => wallet;

const notifyError = vi.hoisted(() => vi.fn());
vi.mock("src/js/notify", async (orig) => ({
  ...((await orig()) as any),
  notifyError,
}));

const MINE = "https://mine.example";
let replace: ReturnType<typeof vi.fn>;

function render(query: Record<string, string>) {
  const i18n = createI18n({ locale: "en-US", legacy: true, messages });
  return mount(CheckoutPage, {
    global: {
      plugins: [Quasar, i18n],
      mocks: { $route: { query }, $router: { replace } },
      stubs: { "router-link": { template: "<a><slot /></a>" } },
    },
  });
}

describe("CheckoutPage", () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    replace = vi.fn(async () => undefined);
    notifyError.mockReset();
    const mints = useMintsStore();
    mints.addMint = vi.fn(async (d: any) => ({ url: d.url })) as any;
    mints.activateMintUrl = vi.fn(async () => undefined) as any;
    wallet.initializeMnemonic = vi.fn(() => "seed");
  });

  it("names the mine by host and shows the amount", () => {
    const w = render({ mint: MINE, amount: "32768" });
    expect(w.find('[data-testid="checkout-host"]').text()).toBe("mine.example");
    expect(w.find('[data-testid="checkout-amount"]').text()).toContain("PiH");
    expect(w.text()).toContain("By continuing, you agree to the");
  });

  it("makes a wallet for a new buyer and opens the buy screen", async () => {
    const w = render({ mint: MINE, amount: "1024" });
    await w.find('[data-testid="checkout-continue"]').trigger("click");
    await flushPromises();
    const welcome = useWelcomeStore();
    expect(welcome.setupDeferred).toBe(true);
    expect(welcome.showWelcome).toBe(false);
    expect(useWalletStore().initializeMnemonic).toHaveBeenCalled();
    expect(useMintsStore().addMint).toHaveBeenCalledWith({ url: MINE });
    expect(useMintsStore().activateMintUrl).toHaveBeenCalledWith(
      MINE,
      false,
      true,
      "tih"
    );
    expect(replace).toHaveBeenCalledWith({
      path: "/",
      query: { buy: "1024" },
    });
  });

  it("leaves a set-up wallet's onboarding alone", async () => {
    const welcome = useWelcomeStore();
    welcome.termsAccepted = true;
    welcome.showWelcome = false;
    const w = render({ mint: MINE });
    expect(w.text()).not.toContain("By continuing");
    expect(w.find('[data-testid="checkout-amount"]').exists()).toBe(false);
    await w.find('[data-testid="checkout-continue"]').trigger("click");
    await flushPromises();
    expect(welcome.setupDeferred).toBe(false);
    expect(useWalletStore().initializeMnemonic).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledWith({ path: "/", query: { buy: "" } });
  });

  it("says why when the mine can't be added", async () => {
    useMintsStore().addMint = vi.fn(async () => {
      throw new Error("offline");
    }) as any;
    const w = render({ mint: MINE });
    await w.find('[data-testid="checkout-continue"]').trigger("click");
    await flushPromises();
    expect(notifyError).toHaveBeenCalledWith(
      "offline",
      "Could not open the mine"
    );
    expect(replace).not.toHaveBeenCalled();
  });

  it("says so for a link with no mine", () => {
    const w = render({ amount: "5" });
    expect(w.find('[data-testid="checkout-bad-link"]').exists()).toBe(true);
    expect(w.find('[data-testid="checkout-continue"]').exists()).toBe(false);
  });
});
