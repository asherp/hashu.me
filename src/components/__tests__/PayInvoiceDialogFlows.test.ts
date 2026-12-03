// Mounts PayInvoiceDialog with the real mints, proofs and UI stores to
// drive its states: quoting, paying, paid, errors, amountless (bolt12 and
// on-chain) amounts, LNURL pay and the multinut hand-off.
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { defineComponent, reactive } from "vue";
import type { VueWrapper } from "@vue/test-utils";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { useMintsStore } from "src/stores/mints";
import { useProofsStore } from "src/stores/proofs";
import { useSettingsStore } from "src/stores/settings";
import { useUiStore } from "src/stores/ui";
import { PaymentMethod } from "src/stores/walletTypes";

const wallet = vi.hoisted(() => ({ store: null as any }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet.store }));

const multinut = vi.hoisted(() => ({ open: vi.fn() }));
const MultinutStub = defineComponent({
  name: "MultinutPaymentDialog",
  methods: { openMultinutDialog: () => multinut.open() },
  template: "<div />",
});

const mintRec = (n: string, methods: any[]) => ({
  url: `https://${n}.example`,
  keys: [],
  keysets: [{ id: `ks-${n}`, unit: "sat", active: true }],
  info: {
    name: n,
    version: "Nutshell/0.17.0",
    nuts: {
      5: { methods },
      15: { methods: [{ method: "bolt11", unit: "sat" }] },
    },
  },
});
const bolt11 = [{ method: "bolt11", unit: "sat" }];

function payData(over: Record<string, any> = {}) {
  return {
    show: true,
    blocking: false,
    paying: false,
    invoice: { bolt11: "lnbc1", description: "coffee", sat: 100 },
    lnurlpay: null,
    paymentMethod: PaymentMethod.Bolt11,
    input: { request: "", amount: null, comment: "" },
    meltQuote: {
      error: "",
      response: { quote: "", amount: 0, fee_reserve: 0 },
    },
    fee_paid: 0,
    ...over,
  };
}

let Dialog: any;
let wrapper: VueWrapper<any> | null = null;

/** Gives each mint its balance (proofs and the active mint's proofs). */
function fund(balances: Record<string, number>) {
  const proofs = Object.entries(balances).map(([n, amount]) => ({
    id: `ks-${n}`,
    amount,
    secret: n,
    C: "c",
    reserved: false,
  })) as any;
  useProofsStore().proofs = proofs;
  const ms = useMintsStore();
  ms.activeProofs = proofs.filter(
    (p: any) => `https://${p.id.slice(3)}.example` === ms.activeMintUrl
  );
}

async function open(
  data: Record<string, any>,
  balances: Record<string, number> = { a: 1000 },
  methods: any[] = bolt11
) {
  const mints = Object.keys(balances).map((n) => mintRec(n, methods));
  const ms = useMintsStore();
  ms.mints = mints as any;
  ms.activeMintUrl = mints[0].url;
  ms.activeUnit = "sat";
  wallet.store.payInvoiceData = reactive(data);
  wrapper = await mountApp(Dialog, {
    global: {
      stubs: {
        ChooseMint: true,
        MultinutPaymentDialog: MultinutStub,
        MeltQuoteInformation: true,
        NumericKeyboard: true,
        AmountInputComponent: true,
        ParseInputComponent: true,
      },
    },
  });
  await settle(3);
  fund(balances);
  await settle();
  return wrapper.vm as any;
}

beforeAll(async () => {
  await bootApp();
  Dialog = (await import("../PayInvoiceDialog.vue")).default;
});

beforeEach(() => {
  wallet.store = reactive({
    payInvoiceData: payData(),
    meltInvoiceData: vi.fn(async () => ({ change: [] })),
    meltQuoteInvoiceData: vi.fn(async () => undefined),
    decodeRequest: vi.fn(async () => undefined),
    lnurlPaySecond: vi.fn(async () => undefined),
  });
  multinut.open.mockClear();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.useRealTimers();
});

describe("PayInvoiceDialog with a bolt11 quote", () => {
  const quoted = () =>
    payData({
      meltQuote: {
        error: "",
        response: { quote: "mq", amount: 100, fee_reserve: 4 },
      },
    });

  it("pays, records the fee and shows the paid state", async () => {
    const vm = await open(quoted());
    expect(vm.payPaymentMethod).toBe(PaymentMethod.Bolt11);
    expect(vm.hasMeltQuote).toBe(true);
    expect(vm.showMeltQuoteInformation).toBe(true);
    expect(vm.showBottomMeltQuoteInformation).toBe(true);
    expect(vm.enoughtotalUnitBalance).toBe(true);
    expect(vm.canPay()).toBe(true);
    expect(vm.invoiceStateKey).toBe("success");
    expect(vm.dialogTitle).toBeTruthy();
    expect(vm.parseInputPlaceholder).toBeTruthy();
    expect(vm.paymentButtonLabel).toBeTruthy();

    wallet.store.meltInvoiceData.mockImplementationOnce(async () => {
      wallet.store.payInvoiceData.paying = true;
      return { change: [{ amount: 3 }] };
    });
    await vm.handleMeltButton();
    expect(wallet.store.payInvoiceData.fee_paid).toBe(1);
    expect(vm.isPaying).toBe(true);
    expect(vm.invoiceStateKey).toBe("paying");

    // The store closes the dialog on success: it stays open as "paid".
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    wallet.store.payInvoiceData.show = false;
    await settle(0);
    await Promise.resolve();
    await vm.$nextTick();
    expect(vm.isPaid).toBe(true);
    expect(wallet.store.payInvoiceData.show).toBe(true);
    expect(vm.invoiceStateKey).toBe("paid");
    vi.advanceTimersByTime(10000);
    await vm.$nextTick();
    expect(wallet.store.payInvoiceData.show).toBe(false);
    expect(vm.isPaid).toBe(false);
  });

  it("closes by hand and clears a pending auto close", async () => {
    const vm = await open(quoted());
    vm.isPaid = true;
    vm.autoCloseTimeout = setTimeout(() => undefined, 10000);
    vm.closeDialog();
    expect(vm.autoCloseTimeout).toBe(null);
    expect(wallet.store.payInvoiceData.show).toBe(false);
    await vm.$nextTick();
    vm.autoCloseTimeout = setTimeout(() => undefined, 10000);
    wallet.store.payInvoiceData.show = true;
    await vm.$nextTick();
    wallet.store.payInvoiceData.show = false;
    await vm.$nextTick();
    expect(vm.autoCloseTimeout).toBe(null);
  });

  it("refuses a second payment while one runs", async () => {
    const vm = await open(quoted());
    wallet.store.payInvoiceData.blocking = true;
    await expect(vm.handleMeltButton()).rejects.toThrow("already processing");
  });

  it("logs a failed melt and resets", async () => {
    const vm = await open(quoted());
    wallet.store.meltInvoiceData.mockRejectedValueOnce(new Error("route"));
    await vm.handleMeltButton();
    expect(vm.isPaying).toBe(false);
    expect(vm.waitingForWallet).toBe(false);
  });

  it("hands a payment too big for one mint to multinut", async () => {
    useSettingsStore().multinutEnabled = true;
    const vm = await open(
      payData({
        meltQuote: {
          error: "",
          response: { quote: "mq", amount: 100, fee_reserve: 4 },
        },
      }),
      { a: 60, b: 60 }
    );
    expect(vm.enoughtotalUnitBalance).toBe(false);
    expect(vm.hasMultinutSupport).toBe(true);
    await vm.handleMeltButton();
    expect(multinut.open).toHaveBeenCalled();
    expect(wallet.store.payInvoiceData.show).toBe(false);
    vm.handleReturnToPayDialog();
    expect(wallet.store.payInvoiceData.show).toBe(true);
  });

  it("requotes when the mint or unit changes", async () => {
    const vm = await open(quoted(), { a: 500, b: 500 });
    useMintsStore().activeMintUrl = "https://b.example";
    await settle();
    expect(wallet.store.meltQuoteInvoiceData).toHaveBeenCalledTimes(1);
    useMintsStore().activeUnit = "usd";
    await settle();
    expect(wallet.store.meltQuoteInvoiceData).toHaveBeenCalledTimes(2);
    expect(vm).toBeTruthy();
  });

  it("shows paid-quote details from a fee or paid time alone", async () => {
    const vm = await open(quoted());
    const r = wallet.store.payInvoiceData.meltQuote.response;
    r.amount = 0;
    r.fee_reserve = 0;
    r.fee_paid = "2";
    expect(vm.showMeltQuoteInformation).toBe(true);
    delete r.fee_paid;
    r.paid_at = 1700000000;
    expect(vm.showMeltQuoteInformation).toBe(true);
    r.paid_at = undefined;
    expect(vm.showMeltQuoteInformation).toBe(false);
    r.quote = "";
    expect(vm.showMeltQuoteInformation).toBe(false);
  });
});

describe("PayInvoiceDialog errors and input", () => {
  it("shows the quote error and pastes a new request", async () => {
    const vm = await open(
      payData({ meltQuote: { error: "expired", response: { amount: 0 } } })
    );
    expect(vm.showInvoiceErrorState).toBe(true);
    expect(vm.invoiceStateKey).toBe("error");

    useUiStore().pasteFromClipboard = vi.fn(async () => " lnbc2 ") as any;
    await vm.pasteToParseDialog();
    expect(wallet.store.payInvoiceData.input.request).toBe("lnbc2");
    expect(wallet.store.decodeRequest).toHaveBeenCalledWith("lnbc2");
    useUiStore().pasteFromClipboard = vi.fn(async () => "") as any;
    await vm.pasteToParseDialog();
    expect(wallet.store.decodeRequest).toHaveBeenCalledTimes(1);
  });

  it("says when no mine can pay this kind of request", async () => {
    const vm = await open(
      payData({ invoice: { bolt12: "lno1", description: "" } })
    );
    useMintsStore().mints = [mintRec("a", [])] as any;
    await settle();
    expect(vm.hasMintForPayMethod).toBe(false);
    expect(vm.showNoMintForMethodError).toBe(true);
    expect(vm.invoiceStateKey).toBe("processing");
  });

  it("starts empty without an invoice", async () => {
    const vm = await open(payData({ invoice: null }));
    expect(vm.payPaymentMethod).toBe(null);
    expect(vm.hasMintForPayMethod).toBe(true);
    expect(vm.canPay()).toBe(false);
    expect(vm.showInvoiceErrorState).toBe(false);
    vm.closeParseDialog();
  });
});

describe("PayInvoiceDialog amountless requests", () => {
  it("quotes a bolt12 offer for a typed amount", async () => {
    const vm = await open(
      payData({
        invoice: { bolt12: "lno1", description: "" },
        input: { request: "", amount: null, comment: "" },
      }),
      { a: 1000 },
      [{ method: "bolt12", unit: "sat" }]
    );
    expect(vm.isBolt12Pay).toBe(true);
    expect(vm.showAmountlessPaymentAmountEntry).toBe(true);
    expect(vm.showAmountlessPaymentAmountKeyboard).toBe(true);
    expect(vm.invoiceStateKey).toBe("amount");
    expect(vm.amountlessPaymentMaxAmountFromBalance).toBe(1000);

    // No amount yet, or more than the balance: no quote.
    await vm.handleAmountlessQuote();
    wallet.store.payInvoiceData.input.amount = 5000;
    expect(vm.insufficientFundsForAmountlessPayment).toBe(true);
    await vm.handleAmountlessQuote();
    expect(wallet.store.meltQuoteInvoiceData).not.toHaveBeenCalled();

    wallet.store.payInvoiceData.input.amount = 50;
    wallet.store.meltQuoteInvoiceData.mockImplementationOnce(async () => {
      wallet.store.payInvoiceData.meltQuote.response = {
        quote: "mq",
        amount: 50,
        fee_reserve: 1,
      };
    });
    useUiStore().showNumericKeyboard = true;
    await vm.handleAmountlessQuote();
    expect(useUiStore().showNumericKeyboard).toBe(false);
  });

  it("picks the first on-chain fee option and lets the user change it", async () => {
    const vm = await open(
      payData({
        invoice: { onchain: "bc1q", description: "" },
        paymentMethod: PaymentMethod.Onchain,
      }),
      { a: 1000 },
      [{ method: "onchain", unit: "sat" }]
    );
    expect(vm.isOnchainPay).toBe(true);
    expect(vm.dialogTitle).toBe("Pay On-chain");
    expect(vm.parseInputPlaceholder).toBe("Bitcoin address");
    expect(vm.showOnchainFeeOptions).toBe(false);
    expect(vm.selectedOnchainFeeIndex).toBe(null);

    const options = [
      { fee_index: 0, fee_reserve: 300 },
      { fee_index: 1, fee_reserve: 100 },
    ];
    wallet.store.payInvoiceData.input.amount = 200;
    wallet.store.meltQuoteInvoiceData.mockImplementationOnce(async () => {
      wallet.store.payInvoiceData.meltQuote.response = {
        quote: "oq",
        amount: 200,
        fee_reserve: 0,
        fee_options: options,
      };
    });
    await vm.handleAmountlessQuote();
    const r = wallet.store.payInvoiceData.meltQuote.response;
    expect(r.fee_reserve).toBe(300);
    expect(vm.showOnchainFeeOptions).toBe(true);
    vm.selectOnchainFeeOption(options[1]);
    expect(vm.selectedOnchainFeeIndex).toBe(1);
    expect(r.fee_reserve).toBe(100);
    vm.selectOnchainFeeOption(null);
    expect(r.fee_reserve).toBe(100);
  });
});

describe("PayInvoiceDialog LNURL pay", () => {
  const lnurl = (min: number, max: number) => ({
    domain: "pay.example",
    description: "Tip jar",
    minSendable: min,
    maxSendable: max,
    commentAllowed: 20,
    lightningAddress: "tips@pay.example",
  });

  it("fills a fixed amount and pays the second step", async () => {
    const vm = await open(
      payData({ invoice: null, lnurlpay: lnurl(21000, 21000) })
    );
    expect(wallet.store.payInvoiceData.input.amount).toBe(21);
    expect(vm.insufficientFunds).toBe(false);
    expect(vm.maxAmountFromBalance).toBe(1000);
    useUiStore().showNumericKeyboard = true;
    await vm.handleLnurlPaySecond();
    expect(useUiStore().showNumericKeyboard).toBe(false);
    expect(wallet.store.lnurlPaySecond).toHaveBeenCalled();
  });

  it("asks for an amount within a range and flags too much", async () => {
    const vm = await open(
      payData({ invoice: null, lnurlpay: lnurl(1000, 5_000_000) }),
      { a: 100 }
    );
    expect(useUiStore().showNumericKeyboard).toBe(true);
    wallet.store.payInvoiceData.input.amount = 500;
    expect(vm.insufficientFunds).toBe(true);
    wallet.store.payInvoiceData.lnurlpay = null;
    expect(vm.insufficientFunds).toBe(false);
    expect(vm.maxAmountFromBalance).toBe(Infinity);
  });
});
