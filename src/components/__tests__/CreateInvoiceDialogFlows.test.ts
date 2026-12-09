// Mounts CreateInvoiceDialog with the real mints, price, settings, epochs
// and npub.cash stores to drive its receive flows end to end: Lightning
// (bolt11 + bolt12), on-chain deposits, Hashu purchases and the npub.cash
// address preview.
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
import { usePriceStore } from "src/stores/price";
import { useSettingsStore } from "src/stores/settings";
import { useEpochsStore } from "src/stores/epochs";
import { useNpubCashStore } from "src/stores/npubcash";
import { useHashuOnchainStore } from "src/stores/hashuOnchain";
import { useUiStore } from "src/stores/ui";
import { PaymentMethod } from "src/stores/walletTypes";

const wallet = vi.hoisted(() => ({ store: null as any }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet.store }));
const clip = vi.hoisted(() => ({ copy: vi.fn(async () => undefined) }));
vi.mock("quasar", async (orig) => ({
  ...(await orig<any>()),
  copyToClipboard: clip.copy,
}));
const notes = vi.hoisted(() => ({ notifyError: vi.fn() }));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));

const MINT = "https://mint.example";
const HASHU = "https://hashu.example";
const NPC = "https://npc.example";

/** A mint record whose NUT-04 lists the given methods (per unit). */
const mintRec = (
  url: string,
  unit: string,
  methods: Array<Record<string, any>>
) => ({
  url,
  keys: [],
  keysets: [{ id: `${url}-ks`, unit, active: true }],
  info: { name: url, nuts: { 4: { methods } } },
});

let Dialog: any;
let wrapper: VueWrapper<any> | null = null;

async function open(
  mints: any[],
  opts: { url?: string; unit?: string; type?: PaymentMethod } = {}
) {
  const ms = useMintsStore();
  ms.mints = mints as any;
  ms.activeMintUrl = opts.url ?? mints[0].url;
  ms.activeUnit = opts.unit ?? "sat";
  wallet.store.invoiceData.type = opts.type ?? PaymentMethod.Bolt11;
  wrapper = await mountApp(Dialog, {
    global: {
      stubs: {
        ChooseMint: true,
        NumericKeyboard: true,
        AmountInputComponent: true,
        OnchainDepositLimits: true,
        EpochPicker: true,
        HashuAmountSlider: true,
        VueQrcode: true,
      },
    },
  });
  useUiStore().showCreateInvoiceDialog = true;
  await settle(4);
  return wrapper.vm as any;
}

beforeAll(async () => {
  await bootApp();
  Dialog = (await import("../CreateInvoiceDialog.vue")).default;
});

beforeEach(() => {
  const fakeWallet = { mint: { mintUrl: MINT }, unit: "sat" };
  wallet.store = reactive({
    invoiceData: { amount: 0, type: PaymentMethod.Bolt11 } as any,
    invoiceHistory: [] as any[],
    activeWallet: vi.fn(async () => fakeWallet),
    requestMintBolt11: vi.fn(async () => ({ quote: "q11" })),
    mintOnPaid: vi.fn(async () => undefined),
    requestMintBolt12: vi.fn(async () => ({ quote: "q12" })),
    mintOnPaidBolt12: vi.fn(async () => undefined),
    requestMintOnchain: vi.fn(async () => ({ quote: "qoc" })),
    mintOnPaidOnchain: vi.fn(async () => undefined),
  });
  usePriceStore().fetchHashuInfo = vi.fn(async () => undefined) as any;
  notes.notifyError.mockClear();
  clip.copy.mockClear();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  useUiStore().showCreateInvoiceDialog = false;
  vi.useRealTimers();
});

describe("CreateInvoiceDialog Lightning", () => {
  it("creates a bolt11 invoice and waits for payment", async () => {
    const vm = await open([
      mintRec(MINT, "sat", [{ method: "bolt11", unit: "sat" }]),
    ]);
    expect(vm.bolt11Supported).toBe(true);
    expect(vm.bolt12Supported).toBe(false);
    expect(vm.canCreate).toBe(false);
    wallet.store.invoiceData.amount = 21;
    await settle();
    expect(vm.canCreate).toBe(true);
    expect(vm.createButtonLabel).toBeTruthy();
    await vm.requestMintButton();
    expect(wallet.store.requestMintBolt11).toHaveBeenCalledWith(
      21,
      expect.anything(),
      undefined
    );
    expect(wallet.store.mintOnPaid).toHaveBeenCalledWith("q11");
    expect(useUiStore().showInvoiceDetails).toBe(true);
    expect(vm.createInvoiceButtonBlocked).toBe(false);
  });

  it("logs and unblocks when the mint refuses the quote", async () => {
    const vm = await open([
      mintRec(MINT, "sat", [{ method: "bolt11", unit: "sat" }]),
    ]);
    wallet.store.requestMintBolt11.mockRejectedValueOnce(new Error("down"));
    wallet.store.invoiceData.amount = 5;
    await vm.requestMintButton();
    expect(wallet.store.mintOnPaid).not.toHaveBeenCalled();
    expect(vm.createInvoiceButtonBlocked).toBe(false);
  });

  it("switches to bolt12 when the mint only offers that", async () => {
    const vm = await open([
      mintRec(MINT, "sat", [{ method: "bolt12", unit: "sat" }]),
    ]);
    expect(vm.isBolt12).toBe(true);
    expect(vm.canCreate).toBe(true);
    expect(vm.createButtonLabel).toBe("Create Offer");
    await vm.requestMintButton();
    expect(wallet.store.requestMintBolt12).toHaveBeenCalled();
    expect(wallet.store.mintOnPaidBolt12).toHaveBeenCalledWith("q12");
  });

  it("offers a stored amountless bolt12 offer again and copies it", async () => {
    const offer = {
      type: PaymentMethod.Bolt12,
      mint: MINT,
      unit: "sat",
      request: "lno1abc",
      mintQuote: { amount: 0, expiry: 0 },
    };
    const expired = {
      ...offer,
      request: "lno1old",
      mintQuote: { amount: 0, expiry: 1 },
    };
    const priced = { ...offer, request: "lno1x", mintQuote: { amount: 5 } };
    wallet.store.invoiceHistory = [expired, priced, offer];
    const vm = await open(
      [
        mintRec(MINT, "sat", [
          { method: "bolt11", unit: "sat" },
          { method: "bolt12", unit: "sat" },
        ]),
      ],
      { type: PaymentMethod.Bolt12 }
    );
    expect(vm.reusableBolt12Offer.request).toBe("lno1abc");
    expect(vm.showReusableQuote).toBe(true);
    expect(vm.reusableQrValue).toBe("lightning:LNO1ABC");
    expect(vm.createButtonLabel).toBe("New Offer");
    expect(vm.qrPreview.kind).toBe("reusable");

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vm.copyQrPreview();
    await Promise.resolve();
    await Promise.resolve();
    expect(clip.copy).toHaveBeenCalledWith("lno1abc");
    expect(vm.copyButtonCopied).toBe(true);
    await vm.onCopyReusableOffer();
    vi.advanceTimersByTime(3000);
    expect(vm.copyButtonCopied).toBe(false);
    vi.useRealTimers();

    // The B11/B12 toggle flips between the two.
    vm.toggleInvoiceType();
    expect(vm.isBolt12).toBe(false);
    vm.toggleInvoiceType();
    expect(vm.isBolt12).toBe(true);
    expect(wallet.store.invoiceData.amount).toBe(0);
  });

  it("does not copy from a mint that is offline", async () => {
    wallet.store.invoiceHistory = [
      {
        type: PaymentMethod.Bolt12,
        mint: MINT,
        unit: "sat",
        request: "lno1abc",
        mintQuote: {},
      },
    ];
    const m = {
      ...mintRec(MINT, "sat", [{ method: "bolt12", unit: "sat" }]),
      errored: true,
    };
    const vm = await open([m], { type: PaymentMethod.Bolt12 });
    expect(vm.activeMintErrored).toBe(true);
    expect(vm.canCreate).toBe(false);
    await vm.onCopyReusableOffer();
    expect(clip.copy).not.toHaveBeenCalled();
  });

  it("refreshes the active mint once at a time", async () => {
    const vm = await open([
      mintRec(MINT, "sat", [{ method: "bolt11", unit: "sat" }]),
    ]);
    const ms = useMintsStore();
    let release: () => void = () => undefined;
    ms.activateMintUrl = vi.fn(
      () => new Promise<void>((r) => (release = r))
    ) as any;
    const first = vm.refreshActiveMint();
    expect(vm.refreshingMint).toBe(true);
    await vm.refreshActiveMint();
    expect(ms.activateMintUrl).toHaveBeenCalledTimes(1);
    release();
    await first;
    expect(vm.refreshingMint).toBe(false);

    ms.activateMintUrl = vi.fn(async () => {
      throw new Error("offline");
    }) as any;
    await vm.refreshActiveMint();
    expect(vm.refreshingMint).toBe(false);
  });
});

describe("CreateInvoiceDialog on-chain", () => {
  const onchainMint = () =>
    mintRec(MINT, "sat", [
      { method: "bolt11", unit: "sat" },
      { method: "onchain", unit: "sat", min_amount: 1000, max_amount: 50000 },
    ]);

  it("creates a deposit address after checking the amount", async () => {
    const vm = await open([onchainMint()], { type: PaymentMethod.Onchain });
    expect(vm.isOnchain).toBe(true);
    expect(vm.showAmountInput).toBe(true);
    expect(vm.createButtonLabel).toBe("Create Address");
    wallet.store.invoiceData.amount = 10;
    await settle();
    expect(vm.onchainAmountError).toBeTruthy();
    expect(vm.showOnchainAmountWarning).toBe(true);
    expect(vm.canCreate).toBe(false);

    wallet.store.invoiceData.amount = 5000;
    await settle();
    expect(vm.onchainAmountError).toBe("");
    expect(vm.canCreate).toBe(true);
    await vm.requestMintButton();
    expect(wallet.store.requestMintOnchain).toHaveBeenCalledWith(
      expect.anything(),
      5000
    );
    expect(wallet.store.mintOnPaidOnchain).toHaveBeenCalledWith("qoc");
  });

  it("refuses when the refreshed mint dropped on-chain or the amount", async () => {
    const vm = await open([onchainMint()], { type: PaymentMethod.Onchain });
    wallet.store.invoiceData.amount = 5000;
    await settle();
    wallet.store.activeWallet.mockResolvedValueOnce({
      mint: { mintUrl: "https://gone.example" },
      unit: "sat",
    });
    await vm.requestMintButton();
    expect(notes.notifyError).toHaveBeenCalledWith(
      expect.stringContaining("does not support on-chain")
    );
    wallet.store.activeWallet.mockResolvedValueOnce({
      mint: { mintUrl: MINT },
      unit: "sat",
    });
    // The mint now wants more than the amount.
    useMintsStore().mints = [
      mintRec(MINT, "sat", [
        { method: "onchain", unit: "sat", min_amount: 9000 },
      ]),
    ] as any;
    await vm.requestMintButton();
    expect(wallet.store.requestMintOnchain).not.toHaveBeenCalled();
  });

  it("shows a pending unpaid address again instead of a new one", async () => {
    const pending = {
      type: PaymentMethod.Onchain,
      mint: MINT,
      unit: "sat",
      amount: 0,
      status: "pending",
      request: "bc1qpending",
      mintQuote: { expiry: 0 },
    };
    wallet.store.invoiceHistory = [
      { ...pending, status: "paid", request: "bc1qpaid" },
      { ...pending, amount: -1, request: "bc1qout" },
      { ...pending, request: "bc1qexpired", mintQuote: { expiry: 1 } },
      { ...pending, mint: "https://other", request: "bc1qother" },
      { ...pending, unit: "usd", request: "bc1qusd" },
      { ...pending, request: "" },
      pending,
    ];
    const vm = await open([onchainMint()], { type: PaymentMethod.Onchain });
    expect(vm.reusableOnchainQuote.request).toBe("bc1qpending");
    expect(vm.showReusableQuote).toBe(true);
    expect(vm.createButtonLabel).toBe("Create New Address");
    expect(vm.reusableQrValue).toContain("bc1qpending");
    expect(vm.canCreate).toBe(true);

    // "Create New Address" switches to entering an amount first.
    await vm.requestMintButton();
    expect(vm.onchainAddAmount).toBe(true);
    expect(wallet.store.requestMintOnchain).not.toHaveBeenCalled();

    // Closing the dialog forgets the reusable address.
    useUiStore().showCreateInvoiceDialog = false;
    await settle();
    expect(vm.reusableOnchainQuote).toBe(null);
  });

  it("falls back to Lightning on a mint without on-chain", async () => {
    const vm = await open(
      [mintRec(MINT, "sat", [{ method: "bolt12", unit: "sat" }])],
      { type: PaymentMethod.Onchain }
    );
    expect(vm.isBolt12).toBe(true);
    useMintsStore().mints = [
      mintRec(MINT, "sat", [{ method: "bolt11", unit: "sat" }]),
    ] as any;
    wallet.store.invoiceData.type = PaymentMethod.Onchain;
    vm.syncInvoiceTypeWithActiveMint();
    expect(wallet.store.invoiceData.type).toBe(PaymentMethod.Bolt11);
    expect(vm.mintFilterMethod).toEqual([
      PaymentMethod.Bolt11,
      PaymentMethod.Bolt12,
    ]);
  });
});

describe("CreateInvoiceDialog Hashu purchases", () => {
  const hashuMint = (methods?: any[]) =>
    mintRec(
      HASHU,
      "tih",
      methods ?? [
        { method: "bolt11", unit: "tih" },
        { method: "onchain", unit: "tih" },
      ]
    );

  it("buys hashes over Lightning within the mint's stock", async () => {
    usePriceStore().hashuStock = {
      [HASHU]: { availableTih: 5000, maxTih: 4096, updated: Date.now() },
    } as any;
    const vm = await open([hashuMint()], { unit: "tih" });
    expect(usePriceStore().fetchHashuInfo).toHaveBeenCalledWith(HASHU);
    expect(vm.isHashuBuy).toBe(true);
    expect(vm.hashuSupplyText).toContain("for sale");
    expect(vm.buyLimits).toEqual({ min: 1024, max: null });
    expect(vm.buySliderRange).toEqual({ min: 1024, max: 4096 });

    wallet.store.invoiceData.amount = 100;
    await settle();
    expect(vm.buyAmountError).toContain("Minimum purchase is 1 PiH");
    expect(vm.showBuyAmountWarning).toBe(true);
    expect(vm.canCreate).toBe(false);

    wallet.store.invoiceData.amount = 2048;
    await settle();
    expect(vm.buyAmountError).toBe("");
    await vm.requestMintButton();
    expect(wallet.store.requestMintBolt11).toHaveBeenCalledWith(
      2048,
      expect.anything(),
      undefined
    );
  });

  it("caps purchases at the mint's NUT-04 maximum", async () => {
    const vm = await open(
      [hashuMint([{ method: "bolt11", unit: "tih", max_amount: 1500 }])],
      { unit: "tih" }
    );
    wallet.store.invoiceData.amount = 2000;
    await settle();
    expect(vm.buyAmountError).toBe("Maximum purchase is 1,500 TiH");
  });

  it("reads a future epoch's free hashes and says when sold out", async () => {
    usePriceStore().hashuStock = {
      [HASHU]: { availableTih: 0, updated: Date.now() },
    } as any;
    useEpochsStore().indexes = {
      [HASHU]: {
        index: { epochs: [{ epoch: 7, free_tih: 3000 }] },
        fetchedAt: Date.now(),
      },
    } as any;
    const vm = await open([hashuMint()], { unit: "tih" });
    expect(vm.hashuSupplyText).toBe("Sold out");
    vm.buyEpoch = 7;
    await settle();
    expect(vm.hashuSupplyText).toContain("for sale");
    expect(vm.buySliderRange).toEqual({ min: 1024, max: 3000 });
    // Reopening forgets the chosen epoch.
    useUiStore().showCreateInvoiceDialog = false;
    await settle();
    useUiStore().showCreateInvoiceDialog = true;
    await settle();
    expect(vm.buyEpoch).toBe(null);
  });

  it("buys the future epoch picked on the mine's card", async () => {
    const epochs = useEpochsStore();
    epochs.indexes = {
      [HASHU]: {
        index: {
          epoch: 6,
          ends_at: Date.now() / 1000 + 3600,
          keysets: {},
          epochs: [
            {
              epoch: 7,
              keyset_id: "k7",
              free_tih: 3000,
              starts_at: Date.now() / 1000 + 3600,
            },
            {
              epoch: 8,
              keyset_id: "k8",
              free_tih: 0,
              starts_at: Date.now() / 1000 + 7200,
            },
          ],
        },
        fetchedAt: Date.now(),
      },
    } as any;
    epochs.select(HASHU, 7);
    const vm = await open([hashuMint()], { unit: "tih" });
    useUiStore().showCreateInvoiceDialog = false;
    await settle();
    useUiStore().showCreateInvoiceDialog = true;
    await settle();
    expect(vm.buyEpoch).toBe(7);
    // Nothing picked, or picked but not on sale: now.
    epochs.select(HASHU, null);
    expect(vm.pickedEpoch()).toBe(null);
    epochs.indexes[HASHU].index.epochs[0].free_tih = 0;
    epochs.select(HASHU, 7);
    expect(vm.pickedEpoch()).toBe(null);
    epochs.select(HASHU, null);
  });

  it("keeps the typed display-unit amount in step with TiH", async () => {
    const s = useSettingsStore();
    s.hashuDisplayUnit = "PiH" as any;
    s.hashuAutoScaleUnit = false;
    const vm = await open([hashuMint()], { unit: "tih" });
    expect(vm.hashuDisplay.factor).toBe(1024);
    wallet.store.invoiceData.amount = 2048;
    await settle();
    expect(vm.hashuBuffer).toBe("2");
    vm.hashuBuffer = "2.0";
    vm.syncHashuBuffer(2048);
    expect(vm.hashuBuffer).toBe("2.0");
    vm.hashuBuffer = "";
    vm.syncHashuBuffer(0);
    expect(vm.hashuBuffer).toBe("");
    s.hashuDisplayUnit = "TiH" as any;
    await settle();
    expect(vm.hashuDisplay).toBe(null);
  });

  it("opens an on-chain order with the mint's minimum in sats", async () => {
    const price = usePriceStore();
    price.hashuOnchain = {
      [HASHU]: { network: "bitcoin", confirmations: 2, minSats: 10_000 },
    } as any;
    price.hashuPrices = {
      [HASHU]: { msatPerPih: 600_000, updated: Date.now() },
    } as any;
    const oc = useHashuOnchainStore();
    oc.requestQuote = vi.fn(async () => undefined) as any;
    const vm = await open([hashuMint()], {
      unit: "tih",
      type: PaymentMethod.Onchain,
    });
    expect(vm.isHashuOnchain).toBe(true);
    expect(vm.showAmountInput).toBe(true);
    expect(vm.createButtonLabel).toBe("Get address");
    expect(vm.onchainBuyNote).toContain("2 confirmations");
    expect(vm.onchainBuyNote).toContain("10,000 sats");
    expect(vm.onchainMinTih).toBeGreaterThan(1024);
    expect(vm.onchainAmountError).toBe("");
    expect(vm.reusableOnchainQuote).toBe(null);

    wallet.store.invoiceData.amount = 1024;
    await settle();
    expect(vm.buyAmountError).toContain("On-chain minimum");
    expect(vm.canCreate).toBe(false);

    wallet.store.invoiceData.amount = vm.onchainMinTih;
    await settle();
    expect(vm.canCreate).toBe(true);
    await vm.requestMintButton();
    expect(oc.requestQuote).toHaveBeenCalledWith(
      wallet.store,
      expect.anything(),
      vm.onchainMinTih
    );
    expect(useUiStore().showInvoiceDetails).toBe(true);

    (oc.requestQuote as any).mockRejectedValueOnce(new Error("no"));
    await vm.requestHashuOnchain();
    expect(vm.createInvoiceButtonBlocked).toBe(false);
  });

  it("says one confirmation and no minimum when the mint gives none", async () => {
    usePriceStore().hashuOnchain = {} as any;
    const vm = await open([hashuMint()], {
      unit: "tih",
      type: PaymentMethod.Onchain,
    });
    expect(vm.hashuOnchainInfo).toBe(null);
    expect(vm.onchainMinTih).toBe(0);
    expect(vm.onchainBuyNote).toBe(
      "Pay from any Bitcoin wallet. Your vouchers arrive after 1 confirmation."
    );
  });
});

describe("CreateInvoiceDialog npub.cash address", () => {
  beforeEach(() => {
    const npc = useNpubCashStore();
    npc.enabled = true;
    npc.address = "alice@npub.cash";
    npc.mintUrl = NPC;
    npc.showAddressOnReceive = true;
  });

  it("shows the Lightning address and copies it", async () => {
    const vm = await open([
      mintRec(NPC, "sat", [{ method: "bolt11", unit: "sat" }]),
      mintRec(MINT, "sat", [{ method: "bolt11", unit: "sat" }]),
    ]);
    expect(vm.showNpubCashPreview).toBe(true);
    expect(vm.showAmountInput).toBe(false);
    expect(vm.qrPreview.kind).toBe("npubcash");
    expect(vm.npubCashLnurl).toMatch(/^lnurl/i);

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vm.copyQrPreview();
    await Promise.resolve();
    await Promise.resolve();
    expect(clip.copy).toHaveBeenCalledWith("alice@npub.cash");
    expect(vm.npubCashAddressCopied).toBe(true);
    await vm.copyNpubCashAddress();
    vi.advanceTimersByTime(3000);
    expect(vm.npubCashAddressCopied).toBe(false);
    vi.useRealTimers();

    // Picking another mint switches to entering an amount.
    useMintsStore().activeMintUrl = MINT;
    await settle();
    expect(vm.npubCashAddAmount).toBe(true);
    expect(vm.showNpubCashPreview).toBe(false);
  });

  it("logs a failed copy", async () => {
    const vm = await open([
      mintRec(NPC, "sat", [{ method: "bolt11", unit: "sat" }]),
    ]);
    clip.copy.mockRejectedValueOnce(new Error("denied"));
    await vm.copyNpubCashAddress();
    expect(vm.npubCashAddressCopied).toBe(false);
    useNpubCashStore().address = "";
    await vm.copyNpubCashAddress();
    expect(clip.copy).toHaveBeenCalledTimes(1);
  });
});
