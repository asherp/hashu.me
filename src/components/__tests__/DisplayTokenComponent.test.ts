import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { VueWrapper } from "@vue/test-utils";
import { getEncodedToken } from "@cashu/cashu-ts";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { useSendTokensStore } from "src/stores/sendTokensStore";
import { useTransactionWorkerStore } from "src/stores/transactionWorker";
import { useTokensStore } from "src/stores/tokens";
import { useCameraStore } from "src/stores/camera";
import { useSettingsStore } from "src/stores/settings";
import { useMintsStore } from "src/stores/mints";

const glossia = vi.hoisted(() => ({ tokenToWords: vi.fn() }));
vi.mock("src/js/glossia", async (orig) => ({
  ...(await orig<any>()),
  ...glossia,
}));
const notes = vi.hoisted(() => ({
  notifyError: vi.fn(),
  notifySuccess: vi.fn(),
}));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));
const clip = vi.hoisted(() => ({
  copy: vi.fn(async (_t: string) => undefined),
}));

const KS = "00ad268c4d1f5826";
const C = "02" + "11".repeat(32);
const MINT = "https://cashu.example";

function encode(amounts = [2, 8], unit = "sat") {
  return getEncodedToken({
    mint: MINT,
    unit,
    proofs: amounts.map((amount, i) => ({
      id: KS,
      amount,
      secret: `s${i}`,
      C,
    })),
  } as any);
}

let Display: any;
let wrapper: VueWrapper<any> | null = null;

async function mountDisplay(tokenStr: string, history: any = {}) {
  const s = useSendTokensStore();
  s.showSendTokens = true;
  s.sendData.tokensBase64 = tokenStr;
  s.sendData.historyToken = { amount: -10, status: "pending", ...history };
  s.sendData.historyAmount = -9;
  wrapper = await mountApp(Display, {
    global: {
      stubs: {
        VueQrcode: true,
        TokenInformation: true,
        MeltQuoteInformation: true,
        SendPaymentRequest: true,
        PaymentRequestInfo: true,
      },
    },
  });
  await settle();
  return wrapper;
}

beforeAll(async () => {
  await bootApp();
  Display = (await import("../DisplayTokenComponent.vue")).default;
});
beforeEach(() => {
  localStorage.clear();
  Object.values(notes).forEach((f) => f.mockReset());
  glossia.tokenToWords.mockReset();
  clip.copy.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: clip.copy },
    configurable: true,
  });
  Object.defineProperty(window, "isSecureContext", {
    value: true,
    configurable: true,
  });
  useMintsStore().mints = [
    { url: MINT, keys: [], keysets: [{ id: KS, unit: "sat", active: true }] },
  ] as any;
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("DisplayTokenComponent", () => {
  it("shows a pending sent token with a static QR, amount and fee", async () => {
    const t = encode();
    const w = await mountDisplay(t);
    expect(w.vm.sumProofs).toBe(10);
    expect(w.vm.tokenUnit).toBe("sat");
    expect(w.vm.paidFees).toBe(1);
    expect(w.vm.showAnimatedQR).toBe(false);
    expect(w.vm.qrCodeFragment).toBe(t);
    expect(w.vm.canShowWords).toBe(true);
    expect(w.vm.displayUnit).toContain("10");
    expect(document.body.textContent).toContain("Pending");
    expect(w.vm.runnerActive).toBe(false);
    useTransactionWorkerStore().outgoingPayments = [
      { type: "token", id: t },
    ] as any;
    expect(w.vm.runnerActive).toBe(true);
  });

  it("labels sent and received tokens", async () => {
    await mountDisplay(encode(), { status: "paid" });
    expect(document.body.textContent).toContain("Sent");
    wrapper!.unmount();
    await mountDisplay(encode(), { amount: 10 });
    expect(document.body.textContent).toContain("Received");
  });

  it("animates the QR for tokens with many proofs and changes speed and size", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const w = await mountDisplay(encode([1, 2, 4, 8]));
    expect(w.vm.showAnimatedQR).toBe(true);
    vi.advanceTimersByTime(200);
    expect(w.vm.qrCodeFragment).toMatch(/^ur:bytes/);
    w.vm.updateQrCode();
    expect(w.vm.qrCodeFragment).toMatch(/^ur:bytes/);
    const speeds = [1, 2, 3].map(() => {
      w.vm.changeSpeed();
      return w.vm.fragmentSpeedLabel;
    });
    expect(speeds).toEqual(["M", "S", "F"]);
    const sizes = [1, 2, 3].map(() => {
      w.vm.changeSize();
      return w.vm.fragmentLengthLabel;
    });
    expect(sizes).toEqual(["M", "S", "L"]);
    // A new token restarts the QR; a 2-proof one shows statically.
    useSendTokensStore().sendData.tokensBase64 = encode([1, 2, 4]);
    await settle();
    expect(w.vm.showAnimatedQR).toBe(true);
    const small = encode([1]);
    useSendTokensStore().sendData.tokensBase64 = small;
    await settle();
    expect(w.vm.qrCodeFragment).toBe(small);
    useSendTokensStore().sendData.tokensBase64 = "";
    await settle();
    w.vm.initQr();
    expect(w.vm.qrCodeFragment).toBe("");
    await w.vm.startQrCodeLoop(); // nothing to encode
  });

  it("encodes a token as a peanut emoji", async () => {
    const w = await mountDisplay(encode());
    const peanut = w.vm.encodeToPeanut("\u0001À");
    expect(Array.from(peanut)).toEqual([
      "🥜",
      String.fromCodePoint(0xfe01),
      String.fromCodePoint(0xe0100 + 65 - 16),
    ]);
  });

  it("copies the token and flips the button label for a while", async () => {
    const w = await mountDisplay(encode());
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    (
      document.querySelector('[data-testid="copy-ecash-token"]') as HTMLElement
    ).click();
    await vi.advanceTimersByTimeAsync(0);
    expect(clip.copy).toHaveBeenCalledWith(
      useSendTokensStore().sendData.tokensBase64
    );
    expect(w.vm.copyButtonLabel).toBe("Copied");
    await w.vm.copyTokens();
    await vi.advanceTimersByTimeAsync(3000);
    expect(w.vm.copyButtonCopied).toBe(false);
    clip.copy.mockRejectedValue(new Error("denied"));
    await w.vm.copyTokens();
    expect(w.vm.copyButtonCopied).toBe(false);
  });

  it("swipes or taps a dot between the QR code and the words", async () => {
    glossia.tokenToWords.mockResolvedValue("alpha beta");
    const w = await mountDisplay(encode());
    expect(w.vm.view).toBe("qr");
    expect(
      document.querySelector('[data-testid="show-token-words"]')
    ).toBeNull();
    (
      document.querySelector('[data-testid="token-view-words"]') as HTMLElement
    ).click();
    await settle();
    expect(w.vm.view).toBe("words");
    expect(glossia.tokenToWords).toHaveBeenCalledWith(
      useSendTokensStore().sendData.tokensBase64,
      "english/bip39"
    );
    expect(
      document.querySelector('[data-testid="token-words"]')!.textContent
    ).toContain("alpha beta");
    // Copy copies what is showing.
    expect(w.vm.copyButtonLabel).toBe(
      w.vm.$t("SendTokenDialog.actions.copy_tokens.label")
    );
    clip.copy.mockResolvedValue(undefined);
    await w.vm.copyTokens();
    expect(clip.copy).toHaveBeenLastCalledWith("alpha beta");
    // Back again: the words are kept, not made twice.
    w.vm.onSwipe({ direction: "right" });
    expect(w.vm.view).toBe("qr");
    w.vm.onSwipe({ direction: "left" });
    await settle();
    expect(w.vm.view).toBe("words");
    expect(glossia.tokenToWords).toHaveBeenCalledTimes(1);
    w.vm.onSwipe({ direction: "up" });
    expect(w.vm.view).toBe("words");
  });

  it("shrinks the words to fit the QR code's square", async () => {
    glossia.tokenToWords.mockResolvedValue("alpha beta");
    const w = await mountDisplay(encode());
    w.vm.setView("words");
    await settle();
    const box = w.vm.$refs.wordsBox as HTMLElement;
    // A 300 px square; the words' height grows with the font size.
    Object.defineProperty(box, "clientHeight", {
      value: 300,
      configurable: true,
    });
    Object.defineProperty(box, "scrollHeight", {
      get: () => parseFloat(box.style.fontSize) * 25,
      configurable: true,
    });
    await w.vm.fitWords();
    expect(box.style.fontSize).toBe("11.75px");
    // Short enough at full size.
    Object.defineProperty(box, "scrollHeight", {
      value: 100,
      configurable: true,
    });
    await w.vm.fitWords();
    expect(box.style.fontSize).toBe("17px");
    // Opening the words again refits without making them again.
    w.vm.setView("qr");
    w.vm.setView("words");
    await settle();
    expect(glossia.tokenToWords).toHaveBeenCalledTimes(1);
  });

  it("writes the words in the language from Settings", async () => {
    glossia.tokenToWords.mockResolvedValue("alpha beta");
    const w = await mountDisplay(encode());
    w.vm.setView("words");
    await settle();
    glossia.tokenToWords.mockResolvedValue("gamma delta");
    useSettingsStore().wordsLanguage = "german/default";
    await settle();
    expect(glossia.tokenToWords).toHaveBeenLastCalledWith(
      useSendTokensStore().sendData.tokensBase64,
      "german/default"
    );
    expect(w.vm.tokenWords).toBe("gamma delta");
    useSettingsStore().wordsLanguage = "english/bip39";
  });

  it("goes back to the QR code when a token can't be words", async () => {
    glossia.tokenToWords.mockResolvedValue(null);
    const w = await mountDisplay(encode());
    w.vm.setView("words");
    await settle();
    expect(notes.notifyError).toHaveBeenCalledWith(
      "this token can't be written as words"
    );
    expect(w.vm.view).toBe("qr");
    expect(w.vm.wordsLoading).toBe(false);
  });

  it("has no words view for a token that can't be words", async () => {
    const w = await mountDisplay(encode());
    w.vm.view = "words";
    // A V3 (JSON) token, which has no words form.
    const v3 =
      "cashuA" +
      btoa(
        JSON.stringify({
          token: [
            { mint: MINT, proofs: [{ id: KS, amount: 2, secret: "s0", C }] },
          ],
          unit: "sat",
        })
      );
    useSendTokensStore().sendData.tokensBase64 = v3;
    await settle();
    expect(w.vm.view).toBe("qr");
    expect(w.vm.canShowWords).toBe(false);
    expect(
      document.querySelector('[data-testid="token-view-words"]')
    ).toBeNull();
    w.vm.setView("words");
    w.vm.onSwipe({ direction: "left" });
    expect(w.vm.view).toBe("qr");
  });

  it("deletes the token from history after confirming", async () => {
    const t = encode();
    const w = await mountDisplay(t);
    const worker = useTransactionWorkerStore();
    worker.removeOutgoingTokenFromChecker = vi.fn() as any;
    const tokens = useTokensStore();
    tokens.deleteToken = vi.fn() as any;
    w.vm.toggleExpandButtons();
    await settle();
    (
      document.querySelector('[data-testid="delete-token"]') as HTMLElement
    ).click();
    await settle();
    expect(w.vm.showDeleteDialog).toBe(true);
    expect(document.body.textContent).toContain("Delete voucher");
    w.vm.deleteThisToken();
    expect(worker.removeOutgoingTokenFromChecker).toHaveBeenCalledWith(t);
    expect(tokens.deleteToken).toHaveBeenCalledWith(t);
    expect(useSendTokensStore().showSendTokens).toBe(false);
  });

  it("expands the extra buttons: share, scan, copy link", async () => {
    useCameraStore().hasCamera = true;
    const share = vi.fn(async (_d: any) => undefined);
    Object.defineProperty(navigator, "share", {
      value: share,
      configurable: true,
    });
    const w = await mountDisplay(encode());
    (
      document.querySelector('[data-testid="token-more"]') as HTMLElement
    ).click();
    await settle();
    expect(w.vm.showExpandedButtons).toBe(true);
    await w.vm.shareToken();
    expect(share).toHaveBeenCalledWith({
      text: `cashu:${useSendTokensStore().sendData.tokensBase64}`,
    });
    share.mockRejectedValueOnce(
      Object.assign(new Error("x"), { name: "AbortError" })
    );
    await w.vm.shareToken();
    share.mockRejectedValueOnce(new Error("boom"));
    await w.vm.shareToken();
    expect(share).toHaveBeenCalledTimes(3);
    delete (navigator as any).share;
    await w.vm.shareToken(); // no Web Share: nothing happens
    w.vm.copyUsingMixin("hello");
    expect(clip.copy).toHaveBeenCalledWith("hello");
    w.vm.toggleExpandButtons();
    expect(w.vm.showExpandedButtons).toBe(false);
  });

  describe("NFC", () => {
    let reader: any;
    beforeEach(() => {
      reader = {
        scan: vi.fn(async () => undefined),
        write: vi.fn(async () => undefined),
      };
      vi.stubGlobal(
        "NDEFReader",
        vi.fn(() => reader)
      );
    });

    for (const enc of ["text", "weburl", "binary"]) {
      it(`writes the token as ${enc}`, async () => {
        useSettingsStore().nfcEncoding = enc as any;
        const w = await mountDisplay(encode());
        w.vm.writeTokensToCard();
        await settle();
        expect(w.vm.scanningCard).toBe(true);
        reader.onreading({ message: {}, serialNumber: "1" });
        await settle();
        expect(w.vm.scanningCard).toBe(false);
        const rec = reader.write.mock.calls[0][0].records[0];
        expect(rec.recordType).toBe(
          { text: "text", weburl: "url", binary: "mime" }[enc]
        );
        expect(notes.notifySuccess).toHaveBeenCalledWith(
          "Voucher written to card."
        );
      });
    }

    it("reports a card that is too small, an unknown encoding and read errors", async () => {
      useSettingsStore().nfcEncoding = "text" as any;
      reader.write.mockRejectedValue(new Error("full"));
      const w = await mountDisplay(encode());
      w.vm.writeTokensToCard();
      await settle();
      reader.onreading({});
      await settle();
      expect(notes.notifyError).toHaveBeenCalledWith(
        expect.stringContaining("capacity"),
        "NFC write failed"
      );
      useSettingsStore().nfcEncoding = "morse" as any;
      w.vm.writeTokensToCard();
      await settle();
      reader.onreading({});
      expect(notes.notifyError).toHaveBeenCalledWith(
        "Unknown NFC encoding: morse",
        "NFC error"
      );
      w.vm.writeTokensToCard();
      await settle();
      reader.onreadingerror(new Error("bad tag"));
      expect(notes.notifyError).toHaveBeenCalledWith(
        "bad tag",
        "NFC read failed"
      );
      expect(w.vm.scanningCard).toBe(false);
    });

    it("reports a scan that fails or a missing reader, and closes the scanner", async () => {
      reader.scan.mockRejectedValue(new Error("denied"));
      const w = await mountDisplay(encode());
      w.vm.writeTokensToCard();
      await settle();
      expect(notes.notifyError).toHaveBeenCalledWith("denied", "NFC error");
      vi.stubGlobal("NDEFReader", undefined);
      w.vm.writeTokensToCard();
      expect(w.vm.scanningCard).toBe(false);
      w.vm.scanningCard = true;
      w.vm.writeTokensToCard(); // already scanning: nothing
      w.vm.closeCardScanner();
      expect(w.vm.scanningCard).toBe(false);
    });
  });
});
