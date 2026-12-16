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
import { useReceiveTokensStore } from "src/stores/receiveTokensStore";
import { useTokensStore } from "src/stores/tokens";
import { useSettingsStore } from "src/stores/settings";

const wallet = vi.hoisted(() => ({ store: null as any }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet.store }));
vi.mock("stores/wallet", () => ({ useWalletStore: () => wallet.store }));
const glossia = vi.hoisted(() => ({
  looksLikeWords: vi.fn((s: string) => /^[a-z]+( [a-z]+)+$/.test(s.trim())),
  requestFromWords: vi.fn(async () => null as any),
  tokenFromWords: vi.fn(async () => null as any),
}));
vi.mock("src/js/glossia", async (orig) => ({
  ...(await orig<any>()),
  ...glossia,
}));
const notes = vi.hoisted(() => ({ notify: vi.fn(), notifyWarning: vi.fn() }));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));
vi.mock("src/js/notify.ts", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));

const KS = "00ad268c4d1f5826";
const C = "02" + "11".repeat(32);
const MINT = "https://cashu.example";
const OTHER = "https://other.example";

function encode(mint = MINT, unit = "sat", amounts = [2, 8]) {
  return getEncodedToken({
    mint,
    unit,
    proofs: amounts.map((amount, i) => ({
      id: KS,
      amount,
      secret: `s${i}`,
      C,
    })),
  } as any);
}
const mintRec = (url: string) => ({
  url,
  keys: [],
  keysets: [{ id: KS, unit: "sat", active: true, input_fee_ppk: 0 }],
  info: { name: url.includes("other") ? "Other" : "Main", nuts: {} },
});

let Dialog: any;
let wrapper: VueWrapper<any> | null = null;

async function mountDialog(tokenStr = "") {
  const rs = useReceiveTokensStore();
  rs.showReceiveTokens = true;
  rs.receiveData.tokensBase64 = tokenStr;
  wrapper = await mountApp(Dialog, {
    global: {
      stubs: {
        TokenInformation: true,
        TokenStringRender: true,
        SwapIncomingTokenToKnownMint: true,
        ParseInputComponent: true,
      },
    },
  });
  await settle(5);
  return wrapper;
}

beforeAll(async () => {
  await bootApp();
  Dialog = (await import("../ReceiveTokenDialog.vue")).default;
});
beforeEach(() => {
  localStorage.clear();
  Object.values(notes).forEach((f) => f.mockReset());
  glossia.requestFromWords.mockReset().mockResolvedValue(null);
  glossia.tokenFromWords.mockReset().mockResolvedValue(null);
  wallet.store = reactive({
    getFeesForProofs: vi.fn(() => 1),
    decodeRequest: vi.fn(),
    redeem: vi.fn(),
  });
  const mints = useMintsStore();
  mints.mints = [mintRec(MINT), mintRec(OTHER)] as any;
  mints.activeMintUrl = OTHER;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({
        name: "Stranger",
        icon_url: "https://i/x.png",
        nuts: {},
      }),
      text: async () => JSON.stringify({ name: "Stranger", nuts: {} }),
    }))
  );
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("ReceiveTokenDialog", () => {
  it("shows the token input when nothing is pasted yet", async () => {
    const w = await mountDialog();
    expect(w.vm.tokenDecodesCorrectly).toBe(false);
    expect(w.vm.tokenAmount).toBe(0);
    expect(w.vm.tokenUnit).toBe("");
    expect(w.vm.tokenMint).toBe("");
    expect(w.vm.sourceMintInfo).toBeNull();
    expect(document.querySelector('[data-testid="receive-ecash"]')).toBeNull();
    await w.vm.handleReceive();
    expect(w.vm.receiveError).toBe("Invalid voucher");
  });

  it("decodes a known mine's token and receives it", async () => {
    const t = encode();
    const w = await mountDialog();
    useReceiveTokensStore().receiveData.tokensBase64 = t;
    await settle(5);
    expect(w.vm.tokenDecodesCorrectly).toBe(true);
    expect(w.vm.knowThisMint).toBe(true);
    expect(w.vm.tokenAmount).toBe(10);
    expect(w.vm.tokenUnit).toBe("sat");
    expect(w.vm.tokenMint).toBe(MINT);
    expect(w.vm.receiveFee).toBe(1);
    expect(w.vm.sourceMintInfo).toEqual({
      nickname: "Main",
      shorturl: "cashu.example",
      iconUrl: null,
    });
    // The active mine is the default swap target.
    expect(w.vm.selectedSwapMintUrl).toBe(OTHER);
    const rs = useReceiveTokensStore();
    rs.receiveToken = vi.fn(async () => undefined) as any;
    (
      document.querySelector('[data-testid="receive-ecash"]') as HTMLElement
    ).click();
    await settle();
    expect(rs.receiveToken).toHaveBeenCalledWith(t);
    expect(w.vm.isReceiving).toBe(false);
  });

  it("explains a failed receive", async () => {
    const w = await mountDialog(encode());
    await settle(5);
    const rs = useReceiveTokensStore();
    rs.receiveToken = vi.fn(async () => {
      throw new Error("Token already spent");
    }) as any;
    await w.vm.handleReceive();
    expect(w.vm.receiveError).toBe("Token already spent");
    rs.receiveToken = vi.fn(async () => {
      throw new Error("no tokens provided.");
    }) as any;
    await w.vm.handleReceive();
    expect(w.vm.receiveError).toBe("Invalid voucher");
    rs.receiveToken = vi.fn(async () => {
      throw "";
    }) as any;
    await w.vm.handleReceive();
    expect(w.vm.receiveError).toBe("Invalid voucher");
    await settle();
    expect(document.body.textContent).toContain("Invalid voucher");
    // Closing the dialog clears the error.
    rs.showReceiveTokens = false;
    await settle();
    expect(w.vm.receiveError).toBe("");
  });

  it("shows the wallet version under a failed receive", async () => {
    vi.stubGlobal("APP_VERSION", "2026.12.16.5");
    const w = await mountDialog(encode());
    await settle(5);
    const rs = useReceiveTokensStore();
    rs.receiveToken = vi.fn(async () => {
      throw new Error("Mine validation error");
    }) as any;
    await w.vm.handleReceive();
    await settle();
    expect(
      document.querySelector('[data-testid="receive-error-version"]')
        ?.textContent
    ).toContain("v2026.12.16.5");
  });

  it("asks an unknown mine for its name and icon", async () => {
    const w = await mountDialog(encode("https://stranger.example"));
    await settle(10);
    expect(w.vm.knowThisMint).toBe(false);
    expect(w.vm.untrustedMintInfo?.name).toBe("Stranger");
    expect(w.vm.sourceMintInfo.nickname).toBe("Stranger");
    expect(w.vm.sourceMintInfo.shorturl).toBe("stranger.example");
    expect(document.body.textContent).toContain("Receive");
  });

  it("falls back when an unknown mine cannot be reached", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      })
    );
    const w = await mountDialog(encode("https://stranger.example"));
    await settle(10);
    expect(w.vm.untrustedMintInfo).toBeNull();
    expect(w.vm.sourceMintInfo.nickname).toBeNull();
    expect(w.vm.getShortUrl("not a url")).toBe("not a url");
  });

  it("keeps a token for later in history, once", async () => {
    const t = encode();
    const w = await mountDialog(t);
    await settle(5);
    const tokens = useTokensStore();
    w.vm.addPendingTokenToHistory(t);
    expect(tokens.historyTokens.some((x: any) => x.token === t)).toBe(true);
    expect(useReceiveTokensStore().showReceiveTokens).toBe(false);
    const n = tokens.historyTokens.length;
    w.vm.addPendingTokenToHistory(t);
    expect(tokens.historyTokens.length).toBe(n);
    w.vm.addPendingTokenToHistory("garbage");
    expect(tokens.historyTokens.length).toBe(n);
  });

  it("swaps a token to another known mine", async () => {
    const w = await mountDialog(encode());
    await settle(5);
    expect(w.vm.getAvailableSwapMints().map((m: any) => m.url)).toEqual([
      OTHER,
    ]);
    w.vm.openSwap();
    await settle();
    expect(w.vm.swapSelected).toBe(true);
    expect(w.vm.swapTargetMint.url).toBe(OTHER);
    expect(w.vm.canConfirmSwap).toBe(true);
    const rs = useReceiveTokensStore();
    rs.meltTokenToMint = vi.fn(async () => undefined) as any;
    await w.vm.handleSwapToTrustedMint();
    expect(rs.meltTokenToMint).toHaveBeenCalled();
    expect(w.vm.swapSelected).toBe(false);
    // A failed swap shows an error.
    w.vm.openSwap();
    rs.meltTokenToMint = vi.fn(async () => {
      throw new Error("no route");
    }) as any;
    await w.vm.handleSwapToTrustedMint();
    expect(w.vm.swapError).toBe(true);
    w.vm.handleSwapClose();
    expect(w.vm.swapSelected).toBe(false);
    // Nothing to confirm without a target.
    w.vm.selectedSwapMintUrl = "";
    await w.vm.handleSwapToTrustedMint();
    expect(rs.meltTokenToMint).toHaveBeenCalledTimes(1);
  });

  it("has no swap target when the token's mine is the only one", async () => {
    useMintsStore().mints = [mintRec(MINT)] as any;
    useMintsStore().activeMintUrl = MINT;
    const w = await mountDialog(encode());
    await settle(5);
    w.vm.selectedSwapMintUrl = "https://gone.example";
    w.vm.syncSwapTargetWithDefaults();
    expect(w.vm.selectedSwapMintUrl).toBe("");
    w.vm.openSwap();
    expect(w.vm.swapSelected).toBe(false);
  });

  it("picks the first other mine when the active one is the token's", async () => {
    const third = "https://third.example";
    useMintsStore().mints = [
      mintRec(MINT),
      mintRec(OTHER),
      mintRec(third),
    ] as any;
    useMintsStore().activeMintUrl = MINT;
    const w = await mountDialog(encode());
    await settle(5);
    expect(w.vm.selectedSwapMintUrl).toBe(OTHER);
    w.vm.selectedSwapMintUrl = third;
    w.vm.syncSwapTargetWithDefaults();
    expect(w.vm.selectedSwapMintUrl).toBe(third);
  });

  it("pays a pasted payment request instead of receiving it", async () => {
    const w = await mountDialog();
    useReceiveTokensStore().receiveData.tokensBase64 = "creqAabc";
    await settle(5);
    expect(wallet.store.decodeRequest).toHaveBeenCalledWith("creqAabc");
    expect(useReceiveTokensStore().showReceiveTokens).toBe(false);
    expect(w.vm.fullToken).toBeNull();
  });

  it("pays a payment request written as words", async () => {
    glossia.requestFromWords.mockResolvedValue({ request: "creqAwords" });
    await mountDialog();
    useReceiveTokensStore().receiveData.tokensBase64 = "alpha beta gamma";
    await settle(5);
    expect(wallet.store.decodeRequest).toHaveBeenCalledWith("creqAwords");
  });

  it("turns a voucher written as words into its token", async () => {
    const t = encode();
    glossia.tokenFromWords.mockResolvedValue({ token: t, repaired: 2 });
    await mountDialog();
    const rs = useReceiveTokensStore();
    rs.receiveData.tokensBase64 = "alpha beta gamma";
    await settle(8);
    expect(rs.receiveData.tokensBase64).toBe(t);
    expect(rs.receiveWords).toEqual({ token: t, words: "alpha beta gamma" });
    expect(notes.notify).toHaveBeenCalled();
  });

  it("warns about words that are no voucher", async () => {
    await mountDialog();
    useReceiveTokensStore().receiveData.tokensBase64 = "alpha beta gamma";
    await settle(8);
    expect(notes.notifyWarning).toHaveBeenCalled();
  });

  it("reads a token hidden in an emoji (peanut)", async () => {
    const t = "cashuA" + "x".repeat(4);
    const w = await mountDialog();
    const hidden =
      "🥜" +
      Array.from(t)
        .map((ch) => {
          const b = ch.charCodeAt(0);
          return String.fromCodePoint(b < 16 ? 0xfe00 + b : 0xe0100 + b - 16);
        })
        .join("") +
      " tail";
    expect(w.vm.decodePeanut(hidden)).toBeUndefined();
    expect(useReceiveTokensStore().receiveData.tokensBase64).toBe(t);
    expect(w.vm.decodePeanut("")).toBeUndefined();
  });

  it("pastes from the clipboard when asked", async () => {
    const w = await mountDialog();
    const rs = useReceiveTokensStore();
    rs.pasteToParseDialog = vi.fn(async () => true) as any;
    rs.watchClipboardPaste = true;
    await settle(5);
    expect(rs.pasteToParseDialog).toHaveBeenCalled();
    expect(rs.watchClipboardPaste).toBe(false);
    w.vm.handleNotLockedToUs(true);
    expect(w.vm.isNotLockedToUs).toBe(true);
  });

  it("shows a swap button only when swaps are on", async () => {
    useSettingsStore().enableReceiveSwaps = true;
    const w = await mountDialog(encode());
    await settle(5);
    w.vm.multiMintSwaps = true;
    await settle();
    expect(document.body.textContent).toContain("Receive to trusted mine");
  });
});
