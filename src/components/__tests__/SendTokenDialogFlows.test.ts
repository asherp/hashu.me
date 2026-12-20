// Mounts SendTokenDialog with the real mints, send, tokens, P2PK and UI
// stores (the wallet store's send actions are fakes) to drive sending a
// voucher, a P2PK-locked voucher and paying a NUT-18 payment request.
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
import { useProofsStore } from "src/stores/proofs";
import { useSendTokensStore } from "src/stores/sendTokensStore";
import { useSettingsStore } from "src/stores/settings";
import { useTokensStore } from "src/stores/tokens";
import { useTransactionWorkerStore } from "src/stores/transactionWorker";
import { useUiStore } from "src/stores/ui";

const wallet = vi.hoisted(() => ({ store: null as any }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet.store }));

const MINT = "https://mint.example";
const OTHER = "https://other.example";
const PUBKEY = "02" + "ab".repeat(32);
const SENT = [{ id: "ks", amount: 8, secret: "s", C: "c" }];

let Dialog: any;
let wrapper: VueWrapper<any> | null = null;

async function open(balance = 100) {
  const ms = useMintsStore();
  ms.mints = [
    { url: MINT, keys: [], keysets: [{ id: "ks", unit: "sat", active: true }] },
    {
      url: OTHER,
      keys: [],
      keysets: [{ id: "ko", unit: "sat", active: true }],
    },
  ] as any;
  ms.activeMintUrl = MINT;
  ms.activeUnit = "sat";
  wrapper = await mountApp(Dialog, {
    global: {
      stubs: {
        ChooseMint: true,
        NumericKeyboard: true,
        DisplayTokenComponent: true,
        AmountInputComponent: true,
        SendPaymentRequest: true,
        PaymentRequestInfo: true,
      },
    },
  });
  await settle();
  const proofs = [
    { id: "ks", amount: balance, secret: "b", C: "c", reserved: false },
  ] as any;
  useProofsStore().proofs = proofs;
  ms.activeProofs = proofs;
  useSendTokensStore().showSendTokens = true;
  await settle();
  return wrapper.vm as any;
}

beforeAll(async () => {
  await bootApp();
  Dialog = (await import("../SendTokenDialog.vue")).default;
});

beforeEach(() => {
  wallet.store = reactive({
    send: vi.fn(async () => ({ sendProofs: SENT })),
    sendToLock: vi.fn(async () => ({ sendProofs: SENT })),
    coinSelect: vi.fn(),
    spendableProofs: vi.fn(),
    getFeesForProofs: vi.fn(),
    onTokenPaid: vi.fn(async () => undefined),
    mintWallet: vi.fn(async () => ({ unit: "sat" })),
    checkTokenSpendable: vi.fn(),
  });
  const send = useSendTokensStore();
  send.clearSendData();
  send.sendData.p2pkPubkey = "";
  send.showSendTokens = false;
  useProofsStore().serializeProofs = vi.fn(() => "cashuBsent") as any;
  useTokensStore().addPendingToken = vi.fn(() => "hist-1") as any;
  useTransactionWorkerStore().addOutgoingTokenToChecker = vi.fn() as any;
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.unstubAllGlobals();
});

describe("SendTokenDialog sending", () => {
  it("sends a voucher and starts watching it", async () => {
    const vm = await open();
    const send = useSendTokensStore();
    expect(useUiStore().showNumericKeyboard).toBe(true);
    send.sendData.amount = 21;
    expect(vm.insufficientFunds).toBe(false);
    await vm.sendTokens();
    expect(wallet.store.send).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      21,
      true,
      expect.any(Boolean),
      "foreground",
      undefined,
      true
    );
    expect(send.sendData.tokensBase64).toBe("cashuBsent");
    expect(send.sendData.historyAmount).toBe(-21);
    expect(send.sendData.historyToken.id).toBe("hist-1");
    expect(wallet.store.onTokenPaid).toHaveBeenCalled();
    expect(vm.sendingEcash).toBe(false);
  });

  it("flags too little balance and logs a failed send", async () => {
    const vm = await open(10);
    const send = useSendTokensStore();
    send.sendData.amount = 21;
    expect(vm.insufficientFunds).toBe(true);
    wallet.store.send.mockRejectedValueOnce(new Error("no proofs"));
    await vm.sendTokens();
    expect(send.sendData.tokensBase64).toBe("");
    expect(vm.sendingEcash).toBe(false);
    vm.sendingEcash = true;
    await vm.sendTokens();
    expect(wallet.store.send).toHaveBeenCalledTimes(1);
  });

  it("locks the voucher to a pasted public key", async () => {
    const vm = await open();
    const send = useSendTokensStore();
    useUiStore().pasteFromClipboard = vi.fn(async () => ` ${PUBKEY} `) as any;
    await vm.pasteToP2PKField();
    expect(send.sendData.p2pkPubkey).toBe(PUBKEY);
    expect(vm.isLocked).toBe(true);
    send.sendData.amount = 8;
    await vm.sendTokens();
    expect(wallet.store.sendToLock).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      8,
      PUBKEY,
      "foreground"
    );
    expect(send.sendData.tokensBase64).toBe("cashuBsent");
    expect(send.sendData.historyToken.amount).toBe(-8);

    wallet.store.sendToLock.mockRejectedValueOnce(new Error("locked"));
    await vm.lockTokens();
    send.sendData.amount = null;
    await expect(vm.lockTokens()).rejects.toThrow("Amount is required");
  });

  it("checks a pending voucher opened from history", async () => {
    const vm = await open();
    const send = useSendTokensStore();
    send.showSendTokens = false;
    await settle();
    expect(send.sendData.tokensBase64).toBe("");
    send.sendData.tokensBase64 = "cashuBold";
    send.sendData.historyToken = {
      amount: -5,
      status: "pending",
      token: "cashuBold",
    } as any;
    useSettingsStore().checkSentTokens = true;
    wallet.store.onTokenPaid.mockRejectedValueOnce(new Error("offline"));
    send.showSendTokens = true;
    await settle();
    expect(
      useTransactionWorkerStore().addOutgoingTokenToChecker
    ).toHaveBeenCalledWith("cashuBold", true);
    expect(useUiStore().showNumericKeyboard).toBe(false);

    // With checking off, nothing is watched.
    send.showSendTokens = false;
    await settle();
    send.sendData.historyToken = {
      amount: -5,
      status: "pending",
      token: "cashuBold",
    } as any;
    useSettingsStore().checkSentTokens = false;
    send.showSendTokens = true;
    await settle();
    expect(
      useTransactionWorkerStore().addOutgoingTokenToChecker
    ).toHaveBeenCalledTimes(1);
    expect(vm).toBeTruthy();
  });

  it("shares the voucher where the browser can", async () => {
    const vm = await open();
    useSendTokensStore().sendData.tokensBase64 = "cashuBx";
    const share = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "share", {
      value: share,
      configurable: true,
    });
    await vm.shareToken();
    expect(share).toHaveBeenCalledWith({ text: "cashu:cashuBx" });
    share.mockRejectedValueOnce(
      Object.assign(new Error("x"), { name: "AbortError" })
    );
    await vm.shareToken();
    share.mockRejectedValueOnce(new Error("boom"));
    await vm.shareToken();
    Object.defineProperty(navigator, "share", {
      value: undefined,
      configurable: true,
    });
    await vm.shareToken();
    expect(share).toHaveBeenCalledTimes(3);
  });
});

describe("SendTokenDialog payment requests", () => {
  const request = (mints?: string[]) =>
    ({ id: "r1", unit: "sat", mints, transport: [] } as any);

  it("only allows the mints the request names", async () => {
    const vm = await open();
    const send = useSendTokensStore();
    expect(vm.paymentRequestButtonDisabled).toBe(true);
    send.sendData.paymentRequest = request([OTHER]);
    send.sendData.amount = 5;
    expect(vm.paymentRequestMintConstraint).toEqual({
      kind: "mandatory",
      allowed: [OTHER],
    });
    expect(vm.selectedMintViolatesRequest).toBe(true);
    expect(vm.paymentRequestMintWarning).toBeTruthy();
    expect(vm.paymentRequestButtonDisabled).toBe(true);

    // Switching mint (or unit) drops tokens prepared at the old one.
    send.sendData.tokensBase64 = "cashuBprepared";
    const invalidate = vi.spyOn(send, "invalidatePreparedPaymentRequestToken");
    useMintsStore().activeMintUrl = OTHER;
    await settle();
    expect(invalidate).toHaveBeenCalledTimes(1);
    useMintsStore().activeUnit = "usd";
    await settle();
    expect(invalidate).toHaveBeenCalledTimes(2);
    useMintsStore().activeUnit = "sat";
    await settle();

    const proofs = [
      { id: "ko", amount: 100, secret: "o", C: "c", reserved: false },
    ] as any;
    useMintsStore().activeProofs = proofs;
    expect(vm.selectedMintViolatesRequest).toBe(false);
    expect(vm.paymentRequestMintWarning).toBe("");
    expect(vm.paymentRequestButtonDisabled).toBe(false);
    useUiStore().globalMutexLock = true;
    expect(vm.paymentRequestButtonDisabled).toBe(true);
    useUiStore().globalMutexLock = false;
    send.sendData.amount = 0;
    expect(vm.paymentRequestButtonDisabled).toBe(true);

    send.sendData.paymentRequest = request([]);
    expect(vm.paymentRequestMintConstraint).toBe(null);
    expect(vm.selectedMintViolatesRequest).toBe(false);
    expect(vm.paymentRequestMintWarning).toBe("");
  });

  it("prepares the payment's vouchers once and closes when paid", async () => {
    const vm = await open();
    const send = useSendTokensStore();
    expect(await vm.preparePaymentRequestTokens()).toBeUndefined();
    send.sendData.paymentRequest = request();
    await expect(vm.preparePaymentRequestTokens()).rejects.toThrow();
    send.sendData.amount = 500;
    await expect(vm.preparePaymentRequestTokens()).rejects.toThrow();
    send.sendData.amount = 8;
    useProofsStore().serializeProofs = vi.fn(() => "") as any;
    await expect(vm.preparePaymentRequestTokens()).rejects.toThrow();
    useProofsStore().serializeProofs = vi.fn(() => "cashuBpay") as any;
    expect(await vm.preparePaymentRequestTokens()).toBe("cashuBpay");
    expect(send.sendData.historyToken.id).toBe("hist-1");
    expect(await vm.preparePaymentRequestTokens()).toBe("cashuBpay");
    expect(wallet.store.send).toHaveBeenCalledTimes(2);

    vm.handlePaymentRequestSuccess();
    expect(send.showSendTokens).toBe(false);
    await settle();
    expect(send.sendData.paymentRequest).toBeUndefined();
  });
});
