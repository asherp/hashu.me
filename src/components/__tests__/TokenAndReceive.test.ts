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
import { getEncodedToken } from "@cashu/cashu-ts";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { useMintsStore } from "src/stores/mints";
import { usePriceStore } from "src/stores/price";
import { useUiStore } from "src/stores/ui";
import { useReceiveTokensStore } from "src/stores/receiveTokensStore";
import { useNpubCashStore } from "src/stores/npubcash";
import { useP2PKStore } from "src/stores/p2pk";

const wallet = vi.hoisted(() => ({ store: null as any }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet.store }));
vi.mock("stores/wallet", () => ({ useWalletStore: () => wallet.store }));
const warn = vi.hoisted(() => vi.fn());
vi.mock("src/js/notify.ts", async (orig) => ({
  ...(await orig<any>()),
  notifyWarning: warn,
}));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  notifyWarning: warn,
}));

const KS = "00ad268c4d1f5826";
const C = "02" + "11".repeat(32);
const MINT = "https://cashu.example";
const KEY = "02" + "ab".repeat(32);
const SHARE = `hash_${KEY}_1`;

function encode(unit = "sat", memo?: string, amounts = [2, 8]) {
  return getEncodedToken({
    mint: MINT,
    unit,
    memo,
    proofs: amounts.map((amount, i) => ({
      id: KS,
      amount,
      secret: `s${i}`,
      C,
    })),
  } as any);
}

const satMint = {
  url: MINT,
  keys: [],
  keysets: [{ id: KS, unit: "sat", active: true, input_fee_ppk: 0 }],
  info: {
    nuts: {
      4: { methods: [{ method: "bolt11", unit: "sat" }] },
      5: { methods: [{ method: "bolt11", unit: "sat" }] },
    },
  },
};
const chainMint = {
  url: "https://chain.example",
  keys: [],
  keysets: [{ id: "00ff", unit: "sat", active: true }],
  info: { nuts: { 4: { methods: [{ method: "onchain", unit: "sat" }] } } },
};
const poolMint = {
  url: "https://pool.example",
  keys: [],
  keysets: [{ id: "00aa", unit: SHARE, active: true }],
  info: { nuts: { 4: { methods: [{ method: "ehash", unit: SHARE }] } } },
};

let TokenInformation: any;
let ReceiveDialog: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  TokenInformation = (await import("../TokenInformation.vue")).default;
  ReceiveDialog = (await import("../ReceiveDialog.vue")).default;
});
beforeEach(() => {
  localStorage.clear();
  warn.mockReset();
  wallet.store = reactive({
    invoiceData: {} as any,
    getFeesForProofs: vi.fn(() => 1),
    resetInvoiceData: vi.fn(),
  });
  const mints = useMintsStore();
  mints.mints = [satMint, chainMint, poolMint].map((m) =>
    JSON.parse(JSON.stringify(m))
  );
  mints.activeMintUrl = MINT;
  mints.activeUnit = "sat";
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("TokenInformation", () => {
  it("shows a sat token's amount, fiat, mint, memo and fee", async () => {
    usePriceStore().bitcoinPrice = 100_000;
    const encoded = encode("sat", "for coffee");
    wrapper = await mountApp(TokenInformation, {
      props: { encodedToken: encoded, paymentRequestId: "pr1" },
    });
    await settle();
    const w = wrapper;
    expect(w.vm.sumProofs).toBe(10);
    expect(w.vm.tokenUnit).toBe("sat");
    expect(w.vm.tokenMintUrl).toContain("cashu.example");
    expect(w.vm.displayMemo).toBe("for coffee");
    expect(w.vm.showFiat).toBe(true);
    expect(w.vm.fiatAmount).toBeCloseTo(0.01);
    expect(w.vm.proofsToShow).toHaveLength(2);
    expect(w.vm.receiveFee).toBe(1);
    expect(w.vm.displayUnit).toBeTruthy();
    expect(w.text()).toContain("for coffee");
    expect(w.emitted("notLockedToUs")?.at(-1)).toEqual([false]);
    expect(w.vm.mintKnownToUs([{ id: KS }])).toBe(true);
    expect(w.vm.mintKnownToUs([{ id: "nope" }])).toBe(false);
    expect(w.vm.getProofsMint([{ id: "nope" }])).toBe("");

    vi.spyOn(useP2PKStore(), "isLocked").mockReturnValue(true);
    vi.spyOn(useP2PKStore(), "isLockedToUs").mockReturnValue(false);
    await w.setProps({ encodedToken: encode("sat", undefined, [4]) });
    await settle();
    expect(w.emitted("notLockedToUs")?.at(-1)).toEqual([true]);

    wallet.store.getFeesForProofs = vi.fn(() => {
      throw new Error("no keys");
    });
    await w.setProps({ encodedToken: encode("sat", undefined, [1]) });
    await settle();
    expect(w.vm.receiveFee).toBe(0);

    await w.setProps({ encodedToken: "" });
    await settle();
    expect(w.vm.fullToken).toBeNull();
    expect(w.vm.sumProofs).toBe(0);
    expect(w.vm.tokenUnit).toBe("");
    expect(w.vm.receiveFee).toBe(0);
    expect(w.emitted("notLockedToUs")?.at(-1)).toEqual([false]);
  });

  it("copies and shares the token", async () => {
    const encoded = encode("usd");
    wrapper = await mountApp(TokenInformation, {
      props: { encodedToken: encoded, hideFee: true },
    });
    await settle();
    const w = wrapper;
    expect(w.vm.showFiat).toBe(false);
    expect(w.vm.fiatAmount).toBe(0);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const notify = vi.spyOn(w.vm.$q, "notify");
    await w.vm.copyToken();
    expect(writeText).toHaveBeenCalledWith(encoded);
    expect(notify).toHaveBeenCalled();
    writeText.mockRejectedValueOnce(new Error("denied"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await w.vm.copyToken();

    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: share,
    });
    await w.vm.shareToken();
    expect(share).toHaveBeenCalledWith({ text: encoded });
    share.mockRejectedValueOnce(
      Object.assign(new Error("x"), { name: "AbortError" })
    );
    await w.vm.shareToken();
    share.mockRejectedValueOnce(new Error("boom"));
    await w.vm.shareToken();
    expect(console.error).toHaveBeenCalled();
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: undefined,
    });
  });

  it("forgets a token that fails to decode", async () => {
    const token = (await import("src/js/token")).default;
    vi.spyOn(token, "decodeFull").mockRejectedValue(new Error("bad"));
    wrapper = await mountApp(TokenInformation, {
      props: { encodedToken: encode() },
    });
    await settle();
    expect(wrapper.vm.fullToken).toBeNull();
    expect(wrapper.vm.proofsToShow).toEqual([]);
  });
});

describe("ReceiveDialog", () => {
  async function mountDialog() {
    wrapper = await mountApp(ReceiveDialog, {
      global: { stubs: { ReceiveEcashDrawer: true } },
    });
    await settle();
    useUiStore().showReceiveDialog = true;
    await settle();
    return wrapper;
  }

  it("opens ecash, Lightning and on-chain receive", async () => {
    const w = await mountDialog();
    const ui = useUiStore();
    expect(w.vm.canReceivePayments).toBe(true);
    expect(w.vm.canReceiveLightning).toBe(true);
    expect(w.vm.canReceiveOnchain).toBe(true);
    expect(w.vm.activeIsShares).toBe(false);
    // Mining lives on the Pools tab (Mine), not in Receive.
    expect(
      document.querySelector('[data-testid="receive-ecash-option"]')
    ).not.toBeNull();
    expect(
      document.querySelector('[data-testid="receive-mine-option"]')
    ).toBeNull();

    w.vm.showReceiveTokensDialog();
    expect(useReceiveTokensStore().showReceiveTokens).toBe(true);
    expect(ui.showReceiveDialog).toBe(false);

    w.vm.toggleReceiveEcashDrawer();
    expect(ui.showReceiveEcashDrawer).toBe(true);
    expect(useReceiveTokensStore().showReceiveTokens).toBe(false);

    await w.vm.showInvoiceCreateDialog();
    expect(wallet.store.resetInvoiceData).toHaveBeenCalledWith("bolt11");
    expect(ui.showCreateInvoiceDialog).toBe(true);
    expect(wallet.store.invoiceData.amount).toBe("");

    ui.showCreateInvoiceDialog = false;
    await w.vm.showOnchainCreateDialog();
    expect(wallet.store.resetInvoiceData).toHaveBeenCalledWith("onchain");
    expect(useMintsStore().activeMintUrl).toBe("https://chain.example");
    expect(ui.showCreateInvoiceDialog).toBe(true);
  });

  it("on Mines is Receive: Receive hashes, Buy with Lightning", async () => {
    const tihMine = {
      url: "https://mine.example",
      keys: [],
      keysets: [{ id: "00b1", unit: "tih", active: true }],
      info: { nuts: { 4: { methods: [{ method: "bolt11", unit: "tih" }] } } },
    };
    useMintsStore().mints = [tihMine] as any;
    useMintsStore().activeMintUrl = tihMine.url;
    useMintsStore().activeUnit = "tih";
    useUiStore().tab = "mines";
    await mountDialog();
    const text = (id: string) =>
      document.querySelector(`[data-testid="${id}"]`)?.textContent?.trim();
    expect(document.body.textContent).toContain("Receive");
    expect(text("receive-ecash-option")).toBe("Receive hashes");
    expect(text("receive-lightning-option")).toBe("Buy with Lightning");
  });

  it("uses the npub.cash mint, and warns when nothing can receive", async () => {
    const npc = useNpubCashStore();
    Object.assign(npc, {
      enabled: true,
      address: "me@npub.cash",
      mintUrl: MINT,
      showAddressOnReceive: true,
    });
    useMintsStore().activeMintUrl = "https://pool.example";
    useMintsStore().activeUnit = SHARE;
    const w = await mountDialog();
    expect(w.vm.activeIsShares).toBe(true);
    expect(w.vm.hasConfiguredNpubCashAddress).toBe(true);
    await w.vm.showInvoiceCreateDialog();
    expect(useMintsStore().activeMintUrl).toBe(MINT);

    useMintsStore().mints = [poolMint] as any;
    useMintsStore().activeMintUrl = poolMint.url;
    useMintsStore().activeUnit = SHARE;
    await settle();
    expect(w.vm.canReceiveLightning).toBe(false);
    await w.vm.showInvoiceCreateDialog();
    await w.vm.showOnchainCreateDialog();
    expect(warn).toHaveBeenCalledTimes(2);
    useMintsStore().mints = [];
    expect(w.vm.canReceivePayments).toBe(false);
  });
});
