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
import { useMintsStore } from "src/stores/mints";
import { useUiStore } from "src/stores/ui";
import { useSendTokensStore } from "src/stores/sendTokensStore";
import { useReceiveTokensStore } from "src/stores/receiveTokensStore";
import { useCameraStore } from "src/stores/camera";
import { useBuyHashesStore } from "src/stores/buyHashes";
import { usePriceStore } from "src/stores/price";
import { useP2PKStore } from "src/stores/p2pk";
import { usePRStore } from "src/stores/payment-request";
import { useSettingsStore } from "src/stores/settings";
import { DEFAULT_MINT_URL } from "src/js/hashu";

const wallet = vi.hoisted(() => ({ store: null as any }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet.store }));
const n = vi.hoisted(() => ({
  warn: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
}));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  notifyWarning: n.warn,
  notifyError: n.error,
  notify: n.info,
}));
vi.mock("src/js/glossia", async (orig) => ({
  ...(await orig<any>()),
  scanWordsImage: vi.fn(),
}));
const { scanWordsImage } = (await import("src/js/glossia")) as any;

const KEY = "02" + "ab".repeat(32);
const SHARE = `hash_${KEY}_1`;
const satMint = {
  url: "https://cashu.example",
  keys: [],
  keysets: [{ id: "00a1", unit: "sat", active: true }],
  info: {
    nuts: {
      4: { methods: [{ method: "bolt11", unit: "sat" }] },
      5: { methods: [{ method: "bolt11", unit: "sat" }] },
    },
  },
};
const mine = (url: string) => ({
  url,
  keys: [],
  keysets: [{ id: "00b" + url.length, unit: "tih", active: true }],
  info: {
    nuts: {
      4: { methods: [{ method: "bolt11", unit: "tih" }] },
      5: { methods: [{ method: "hashrate", unit: "tih" }] },
    },
  },
});
const chainMint = {
  url: "https://chain.example",
  keys: [],
  keysets: [{ id: "00c1", unit: "sat", active: true }],
  info: { nuts: { 5: { methods: [{ method: "onchain", unit: "sat" }] } } },
};

let SendDialog: any;
let Drawer: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  SendDialog = (await import("../SendDialog.vue")).default;
  Drawer = (await import("../ReceiveEcashDrawer.vue")).default;
});
beforeEach(() => {
  localStorage.clear();
  Object.values(n).forEach((f) => f.mockReset());
  wallet.store = reactive({
    invoiceHistory: [],
    invoiceData: {},
    payInvoiceData: { input: {} } as any,
    redeem: vi.fn(),
  });
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

function setMints(list: any[], active: string, unit: string) {
  const mints = useMintsStore();
  mints.mints = list.map((m) => JSON.parse(JSON.stringify(m)));
  mints.activeMintUrl = active;
  mints.activeUnit = unit;
}

describe("SendDialog", () => {
  async function mountDialog() {
    wrapper = await mountApp(SendDialog);
    await settle();
    useUiStore().showSendDialog = true;
    await settle();
    return wrapper;
  }

  it("sends ecash, pays Lightning and on-chain, and buys hashes", async () => {
    setMints(
      [
        satMint,
        mine("https://other.example"),
        mine(DEFAULT_MINT_URL),
        chainMint,
      ],
      satMint.url,
      "sat"
    );
    const w = await mountDialog();
    const ui = useUiStore();
    expect(w.vm.canMakePayments).toBe(true);
    expect(w.vm.canSendLightning).toBe(true);
    expect(w.vm.canSendOnchain).toBe(true);
    expect(w.vm.canRedeemHashrate).toBe(false);
    expect(w.vm.activeIsShares).toBe(false);
    expect(w.vm.buyHashesTarget).toBe(DEFAULT_MINT_URL);

    w.vm.showSendTokensDialog();
    const send = useSendTokensStore();
    expect(send.showSendTokens).toBe(true);
    expect(send.sendData.memo).toBe("");
    expect(ui.showSendDialog).toBe(false);

    await w.vm.showParseDialog();
    expect(wallet.store.payInvoiceData.show).toBe(true);
    expect(wallet.store.payInvoiceData.paymentMethod).toBe("bolt11");
    expect(useCameraStore().camera.show).toBe(false);

    await w.vm.showOnchainPayDialog();
    expect(wallet.store.payInvoiceData.paymentMethod).toBe("onchain");
    expect(useMintsStore().activeMintUrl).toBe(chainMint.url);

    useMintsStore().activeMintUrl = satMint.url;
    const open = vi
      .spyOn(useBuyHashesStore(), "open")
      .mockImplementation(() => undefined as any);
    // The mine links no terms: nothing to agree to first.
    usePriceStore().hashuSeller = {
      [DEFAULT_MINT_URL]: { name: "S", termsUrl: null },
    };
    await w.vm.showBuyHashes();
    expect(open).toHaveBeenCalledWith(satMint.url, "sat", DEFAULT_MINT_URL);
  });

  it("on Mines is Send: Mine to pool, Transfer hashes", async () => {
    setMints([mine("https://m.example")], "https://m.example", "tih");
    useUiStore().tab = "mines";
    await mountDialog();
    const text = (id: string) =>
      document.querySelector(`[data-testid="${id}"]`)?.textContent?.trim();
    expect(document.body.textContent).toContain("Send");
    expect(text("send-hashrate-option")).toBe("Mine to pool");
    expect(text("send-ecash-option")).toBe("Transfer hashes");
  });

  it("redeems at a mine, and warns when nothing can pay", async () => {
    setMints([mine("https://m.example")], "https://m.example", "tih");
    const w = await mountDialog();
    expect(w.vm.canRedeemHashrate).toBe(true);
    expect(w.vm.buyHashesTarget).toBe("");
    w.vm.showRedeemPool();
    expect(useUiStore().showRedeemPoolDialog).toBe(true);

    await w.vm.showParseDialog();
    await w.vm.showOnchainPayDialog();
    expect(n.warn).toHaveBeenCalledTimes(2);

    setMints([satMint], satMint.url, SHARE);
    expect(w.vm.activeIsShares).toBe(true);
    setMints([satMint], satMint.url, "sat");
    expect(w.vm.buyHashesTarget).toBe("");
    useMintsStore().mints = [];
    expect(w.vm.canMakePayments).toBe(false);
    w.vm.showSendTokensDialog();
    expect(n.warn).toHaveBeenCalledTimes(3);
  });
});

describe("ReceiveEcashDrawer", () => {
  async function mountDrawer() {
    setMints([satMint], satMint.url, "sat");
    wrapper = await mountApp(Drawer, {
      global: { stubs: { P2PKDialog: true, PRDialog: true } },
    });
    await settle();
    useUiStore().showReceiveEcashDrawer = true;
    await settle();
    (wrapper.vm.$q as any).loading = { show: vi.fn(), hide: vi.fn() };
    return wrapper;
  }

  it("pastes, locks, requests and goes back", async () => {
    const w = await mountDrawer();
    const ui = useUiStore();
    useSettingsStore().autoPasteEcashReceive = true;
    w.vm.handlePasteBtn();
    const rx = useReceiveTokensStore();
    expect(rx.showReceiveTokens).toBe(true);
    expect(rx.watchClipboardPaste).toBe(true);
    expect(ui.showReceiveEcashDrawer).toBe(false);

    const p2pk = useP2PKStore();
    const gen = vi.spyOn(p2pk, "generateKeypair").mockImplementation(() => {});
    const last = vi.spyOn(p2pk, "showLastKey").mockImplementation(() => {});
    w.vm.handleLockBtn();
    expect(gen).toHaveBeenCalled();
    expect(last).toHaveBeenCalled();
    expect(w.vm.showP2PKDialog).toBe(true);

    const pr = usePRStore();
    const newPr = vi
      .spyOn(pr, "newPaymentRequest")
      .mockImplementation(() => undefined as any);
    w.vm.handlePaymentRequestBtn();
    expect(pr.showPRDialog).toBe(true);
    expect(newPr).toHaveBeenCalled();
    w.vm.handlePaymentRequestBtn();
    expect(newPr).toHaveBeenCalledTimes(1);

    const scan = vi.spyOn(rx, "toggleScanner").mockImplementation(() => {});
    w.vm.handleNFCBtn();
    expect(scan).toHaveBeenCalled();
    const close = vi
      .spyOn(useCameraStore(), "closeCamera")
      .mockImplementation(() => {});
    w.vm.handleQrCodeDecode("x");
    expect(close).toHaveBeenCalled();

    w.vm.goBack();
    expect(ui.showReceiveDialog).toBe(true);
    expect(ui.showReceiveEcashDrawer).toBe(false);

    Object.defineProperty(window.navigator, "userAgent", {
      configurable: true,
      value: "Mozilla (iPhone) Safari",
    });
    expect(w.vm.isiOsSafari()).toBe(true);
  });

  it("reads a voucher from a photo of Glossia words", async () => {
    const w = await mountDrawer();
    const rx = useReceiveTokensStore();
    const input = { files: [new File(["x"], "a.jpg")], value: "a.jpg" };

    scanWordsImage.mockImplementation(async (_f: any, show: any) => {
      show("recognizing text", 0.5);
      return { token: "cashuBwords", repaired: 2, words: 12 };
    });
    await w.vm.handleWordsPhoto({ target: input });
    expect(input.value).toBe("");
    expect(rx.receiveData.tokensBase64).toBe("cashuBwords");
    expect(rx.showReceiveTokens).toBe(true);
    expect(n.info).toHaveBeenCalled();
    expect((w.vm.$q as any).loading.hide).toHaveBeenCalled();

    scanWordsImage.mockResolvedValue({ token: "", repaired: 0, words: 3 });
    await w.vm.handleWordsPhoto({
      target: { files: [new File(["x"], "b.jpg")], value: "" },
    });
    expect(n.warn).toHaveBeenCalled();

    vi.spyOn(console, "error").mockImplementation(() => undefined);
    scanWordsImage.mockRejectedValue(new Error("ocr down"));
    await w.vm.handleWordsPhoto({
      target: { files: [new File(["x"], "c.jpg")], value: "" },
    });
    expect(n.error).toHaveBeenCalled();

    await w.vm.handleWordsPhoto({ target: { files: [], value: "" } });
    w.vm.pickWordsPhoto();
  });
});
