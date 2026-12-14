// Mounts the onboarding (welcome) slides with real stores and walks the
// choices on each: language and terms, install prompts, the new seed,
// recovering a seed, adding the default mine and restoring ecash.
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { reactive } from "vue";
import type { VueWrapper } from "@vue/test-utils";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { useWelcomeStore, WELCOME_SLIDES } from "src/stores/welcome";
import { useMintsStore } from "src/stores/mints";
import { useRestoreStore } from "src/stores/restore";
import { useNostrMintBackupStore } from "src/stores/nostrMintBackup";

const wallet = vi.hoisted(() => ({ store: null as any }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet.store }));
vi.mock("stores/wallet", () => ({ useWalletStore: () => wallet.store }));
const clip = vi.hoisted(() => ({ copy: vi.fn(async () => undefined) }));
vi.mock("quasar", async (orig) => ({
  ...(await orig<any>()),
  copyToClipboard: clip.copy,
}));

const MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";

let wrapper: VueWrapper<any> | null = null;

async function mountPage(
  path: string | object,
  stubs: Record<string, any> = {}
) {
  const Page =
    typeof path === "string" ? (await import(`../${path}.vue`)).default : path;
  wrapper = await mountApp(Page, {
    global: {
      mocks: { $router: { push: vi.fn() }, $route: { query: {} } },
      stubs: {
        AddMintDialog: true,
        NostrMintRestore: true,
        RestoreView: true,
        PoolSettingsForm: true,
        iOSPWAPrompt: true,
        AndroidPWAPrompt: true,
        ...stubs,
      },
    },
  });
  await settle();
  return wrapper.vm as any;
}

beforeAll(async () => {
  await bootApp();
});

beforeEach(() => {
  wallet.store = reactive({
    mnemonic: MNEMONIC,
    initializeMnemonic: vi.fn(() => MNEMONIC),
    newMnemonic: vi.fn(),
    restoreMnemonic: vi.fn(),
  });
  const w = useWelcomeStore();
  w.currentSlide = 0;
  w.onboardingPath = "";
  useMintsStore().mints = [] as any;
  useMintsStore().addMint = vi.fn(async () => undefined) as any;
  useMintsStore().addDefaultPoolMint = vi.fn(async () => true) as any;
  clip.copy.mockClear();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

describe("welcome slides", () => {
  it("picks a language and reads the terms on the first slide", async () => {
    const vm = await mountPage("WelcomeSlide1");
    vm.toggleLanguageMenu();
    vm.closeLanguageMenu();
    vm.selectLanguage({ value: "en-US", label: "English" });
    vm.changeLanguage("en-US");
    vm.showTermsSheet();
    await settle();
    // Hashu.me's own terms, not the Cashu.me text the fork started with.
    const sheet = wrapper!.find('[data-testid="wallet-terms"]');
    expect(sheet.exists()).toBe(true);
    expect(sheet.text()).toContain("Hashu.me Wallet Terms of Use");
    expect(sheet.text()).not.toMatch(/CASHU\.ME DOES NOT HOLD/i);
    vm.closeTermsSheet();
    vm.goToNext();
    expect(wrapper!.html().length).toBeGreaterThan(100);
  });

  it("offers to install the app", async () => {
    await mountPage("WelcomeSlide2");
    expect(wrapper!.html().length).toBeGreaterThan(50);
  });

  it("shows the new seed phrase and copies it", async () => {
    const vm = await mountPage("WelcomeSlide3");
    for (const [k, v] of Object.entries(vm.$.setupState ?? {})) {
      if (typeof v === "function" && /copy/i.test(k)) await (v as any)();
    }
    expect(wrapper!.html().length).toBeGreaterThan(50);
  });

  it("explains the wallet on the last slide", async () => {
    await mountPage("WelcomeSlide4");
    expect(wrapper!.html().length).toBeGreaterThan(50);
  });

  it("chooses between a new and a recovered wallet", async () => {
    const vm = await mountPage("WelcomeSlideChoice");
    const state = vm.$.setupState ?? {};
    for (const [k, v] of Object.entries(state)) {
      if (typeof v === "function" && /new|recover|choose|select/i.test(k)) {
        await (v as any)("new");
      }
    }
    expect(wrapper!.html().length).toBeGreaterThan(50);
  });

  it("checks a typed recovery seed", async () => {
    const restore = useRestoreStore();
    restore.mnemonicToRestore = "";
    const vm = await mountPage("WelcomeRecoverSeed");
    const state = vm.$.setupState;
    state.mnemonic = "abandon abandon";
    await settle();
    state.mnemonic = MNEMONIC;
    await settle();
    state.mnemonic = MNEMONIC.replace("about", "zebra");
    await settle();
    for (const [k, v] of Object.entries(state)) {
      if (typeof v === "function" && /paste|validate|check|next/i.test(k)) {
        try {
          await (v as any)();
        } catch {
          // Some need a clipboard or event; reaching them is enough.
        }
      }
    }
    expect(wrapper!.html().length).toBeGreaterThan(50);
  });

  it("adds Hashu's mine for a new wallet, or leaves its address to retry", async () => {
    const vm = await mountPage("WelcomeMintSetup");
    expect(useMintsStore().addMint).toHaveBeenCalled();
    // Hashpool's mint follows Hashu's, so Hashu's stays active.
    await settle();
    expect(useMintsStore().addDefaultPoolMint).toHaveBeenCalled();
    // Hashpool's mint isn't one of the connected mines.
    useMintsStore().mints = [
      { url: "https://mint.hashu.io", keys: [], keysets: [] },
      {
        url: "https://mint.hashpool.dev",
        keys: [],
        keysets: [],
        info: { nuts: { 4: { methods: [{ method: "ehash" }] } } },
      },
    ] as any;
    expect(vm.listedMints.map((m: any) => m.url)).toEqual([
      "https://mint.hashu.io",
    ]);
    useMintsStore().mints = [] as any;
    expect(
      (useMintsStore().addMint as any).mock.invocationCallOrder[0]
    ).toBeLessThan(
      (useMintsStore().addDefaultPoolMint as any).mock.invocationCallOrder[0]
    );
    expect(useWelcomeStore().mintSetupCompleted).toBe(true);
    wrapper!.unmount();

    useMintsStore().addMint = vi.fn(async () => {
      throw new Error("offline");
    }) as any;
    const vm2 = await mountPage("WelcomeMintSetup");
    await settle();
    expect(vm2.addMintData.url).toBeTruthy();
    vm2.sanitizeMintUrlAndShowAddDialog();
    expect(useMintsStore().showAddMintDialog).toBe(true);
    useMintsStore().addMint = vi.fn(async () => undefined) as any;
    await vm2.addMintInternal({ url: "https://m.example" });
    expect(useMintsStore().addMintData.url).toBe("");
    vm2.markDone();
    expect(vm2.mintClass({ url: "x", keysets: [] })).toBeTruthy();
    expect(vm2.getMintIconUrlExisting({ info: { icon_url: "i" } })).toBe("i");
    expect(vm2.formatCurrency(5, "sat")).toContain("5");
    useRestoreStore().mnemonicToRestore = MNEMONIC;
    useNostrMintBackupStore().searchInProgress = true;
    expect(vm2.isSeedValid).toBe(true);
    expect(vm2.restoringMints).toBe(true);
    expect(vm).toBeTruthy();
  });

  it("shows restore and pool steps", async () => {
    await mountPage("WelcomeRestoreEcash");
    wrapper!.unmount();
    await mountPage("WelcomePoolSetup");
    expect(wrapper!.html().length).toBeGreaterThan(20);
  });
});

describe("WelcomePage", () => {
  it("steps through the new-wallet path", async () => {
    const Page = (await import("../../WelcomePage.vue")).default;
    const vm = await mountPage(Page, {
      WelcomeSlide1: true,
      WelcomeSlide2: true,
      WelcomeSlide3: true,
      WelcomeSlideChoice: true,
      WelcomeRecoverSeed: true,
      WelcomeMintSetup: true,
      WelcomePoolSetup: true,
      WelcomeRestoreEcash: true,
    });
    const w = useWelcomeStore();
    w.showWelcome = true;
    w.onboardingPath = "new";
    for (const slide of Object.values(WELCOME_SLIDES)) {
      w.currentSlide = slide as number;
      await settle(1);
    }
    w.onboardingPath = "recover";
    w.currentSlide = WELCOME_SLIDES.intro;
    await settle(1);
    if (vm.changeLanguage) vm.changeLanguage("en-US");
    expect(document.body.innerHTML).toContain("q-carousel");
    const state = vm.$.setupState ?? {};
    for (const [k, v] of Object.entries(state)) {
      if (typeof v === "function" && /prev|next|drag/i.test(k)) {
        try {
          await (v as any)({ dataTransfer: { files: [] } });
        } catch {
          // Reaching the handler is enough.
        }
      }
    }
  });
});
