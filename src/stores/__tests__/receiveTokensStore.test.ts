// The receive store: redeeming a pasted voucher (adding its mint first),
// paste routing (vouchers, Glossia words, payment requests) and NFC scans.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getEncodedToken, getEncodedTokenBinary } from "@cashu/cashu-ts";
import { useReceiveTokensStore } from "src/stores/receiveTokensStore";
import { useMintsStore } from "src/stores/mints";
import { useP2PKStore } from "src/stores/p2pk";
import { useSwapStore } from "src/stores/swap";
import { useTokensStore } from "src/stores/tokens";
import { useUiStore } from "src/stores/ui";

const wallet = vi.hoisted(() => ({
  store: { redeem: vi.fn(async () => undefined), decodeRequest: vi.fn() },
}));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet.store }));
vi.mock("./wallet", () => ({ useWalletStore: () => wallet.store }));
const glossia = vi.hoisted(() => ({
  looksLikeWords: vi.fn(() => false),
  tokenFromWords: vi.fn(async () => null as any),
  requestFromWords: vi.fn(async () => null as any),
}));
vi.mock("src/js/glossia", async (orig) => ({
  ...(await orig<any>()),
  ...glossia,
}));
const notes = vi.hoisted(() => ({ notify: vi.fn(), notifyError: vi.fn() }));
vi.mock("../js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));

const MINT = "https://mint.example";
const KS = "00ad268c4d1f5826";
const C = "02" + "11".repeat(32);
const tokenObj = (mint = MINT) =>
  ({
    mint,
    unit: "sat",
    proofs: [{ id: KS, amount: 8, secret: "s", C }],
  } as any);
const TOKEN = getEncodedToken(tokenObj());

beforeEach(() => {
  const ms = useMintsStore();
  ms.mints = [
    { url: MINT, keys: [], keysets: [{ id: KS, unit: "sat", active: true }] },
  ] as any;
  ms.addMint = vi.fn(async () => undefined) as any;
  useP2PKStore().getPrivateKeyForP2PKEncodedToken = vi.fn(
    async () => ""
  ) as any;
  useUiStore().closeDialogs = vi.fn() as any;
  useTokensStore().historyTokens = [] as any;
  const rs = useReceiveTokensStore();
  rs.receiveData.tokensBase64 = "";
  rs.showReceiveTokens = true;
  rs.scanningCard = false;
  wallet.store.redeem.mockClear();
  wallet.store.decodeRequest.mockClear();
  Object.values(notes).forEach((n) => n.mockClear());
  glossia.looksLikeWords.mockReturnValue(false);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("receiving a voucher", () => {
  it("redeems a voucher from a known mint", async () => {
    const rs = useReceiveTokensStore();
    rs.receiveData.tokensBase64 = TOKEN;
    await rs.receiveToken(TOKEN);
    expect(useMintsStore().addMint).not.toHaveBeenCalled();
    expect(wallet.store.redeem).toHaveBeenCalled();
    expect(rs.showReceiveTokens).toBe(false);
    expect(useUiStore().closeDialogs).toHaveBeenCalled();
  });

  it("adds an unknown mint first", async () => {
    const rs = useReceiveTokensStore();
    const other = getEncodedToken(tokenObj("https://other.example"));
    rs.receiveData.tokensBase64 = other;
    await rs.receiveToken(other);
    expect(useMintsStore().addMint).toHaveBeenCalledWith({
      url: "https://other.example",
    });
  });

  it("refuses nothing to receive", async () => {
    const rs = useReceiveTokensStore();
    await expect(rs.receiveToken("")).rejects.toThrow("no tokens");
    expect(await rs.receiveIfDecodes()).toBeUndefined();
    rs.receiveData.tokensBase64 = TOKEN;
    expect(await rs.receiveIfDecodes()).toBe(true);
    wallet.store.redeem.mockRejectedValueOnce(new Error("spent"));
    expect(await rs.receiveIfDecodes()).toBe(false);
  });

  it("melts a voucher into another mint", async () => {
    const rs = useReceiveTokensStore();
    const swap = useSwapStore();
    swap.meltProofsToMint = vi.fn(async () => undefined) as any;
    const target = { url: "https://target.example" } as any;
    const other = getEncodedToken(tokenObj("https://other.example"));
    await rs.meltTokenToMint(other, target);
    expect(useMintsStore().addMint).toHaveBeenCalled();
    expect(swap.meltProofsToMint).toHaveBeenCalledWith(
      expect.objectContaining({ mint: "https://other.example" }),
      target
    );
    expect(rs.showReceiveTokens).toBe(false);
    await expect(rs.meltTokenToMint("", target)).rejects.toThrow("no tokens");
  });
});

describe("pasting", () => {
  const paste = (text: string) => {
    useUiStore().pasteFromClipboard = vi.fn(async () => text) as any;
  };

  it("takes a new voucher and skips one already received", async () => {
    const rs = useReceiveTokensStore();
    paste(TOKEN);
    expect(await rs.pasteToParseDialog()).toBe(true);
    expect(rs.receiveData.tokensBase64).toBe(TOKEN);
    useTokensStore().tokenAlreadyInHistory = vi.fn(() => ({
      amount: 8,
      status: "paid",
    })) as any;
    expect(await rs.pasteToParseDialog(true)).toBe(false);
    expect(notes.notify).toHaveBeenCalledWith("Voucher already in history.");
  });

  it("reads a voucher written as Glossia words", async () => {
    const rs = useReceiveTokensStore();
    paste(" alpha beta gamma ");
    glossia.looksLikeWords.mockReturnValue(true);
    glossia.tokenFromWords.mockResolvedValueOnce({ token: TOKEN });
    expect(await rs.pasteToParseDialog()).toBe(true);
    expect(rs.receiveWords).toEqual({
      token: TOKEN,
      words: "alpha beta gamma",
    });
  });

  it("pays a pasted payment request instead", async () => {
    const rs = useReceiveTokensStore();
    paste("creqAexample");
    expect(await rs.pasteToParseDialog()).toBe(false);
    expect(wallet.store.decodeRequest).toHaveBeenCalledWith("creqAexample");
    expect(rs.showReceiveTokens).toBe(false);

    paste("some words for a request");
    glossia.requestFromWords.mockResolvedValueOnce({ request: "creqBw" });
    expect(await rs.pasteToParseDialog()).toBe(false);
    expect(wallet.store.decodeRequest).toHaveBeenCalledWith("creqBw");
  });

  it("ignores anything else", async () => {
    const rs = useReceiveTokensStore();
    paste("hello");
    expect(await rs.pasteToParseDialog()).toBe(false);
    paste("");
    expect(await rs.pasteToParseDialog()).toBe(false);
  });
});

describe("NFC scanning", () => {
  /** A Web NFC reader whose tag reading the test fires. */
  function installReader(scan: () => Promise<void> = async () => undefined) {
    const listeners: Record<string, (e: any) => void> = {};
    class Reader {
      scan = vi.fn(scan);
      addEventListener(type: string, fn: (e: any) => void) {
        listeners[type] = fn;
      }
    }
    vi.stubGlobal("NDEFReader", Reader);
    (window as any).NDEFReader = Reader;
    return listeners;
  }
  const enc = (s: string) => new TextEncoder().encode(s);
  async function startScan() {
    const rs = useReceiveTokensStore();
    rs.toggleScanner();
    await Promise.resolve();
    await Promise.resolve();
    return rs;
  }

  it("receives a voucher from a text record", async () => {
    const l = installReader();
    const rs = await startScan();
    expect(rs.scanningCard).toBe(true);
    rs.showReceiveTokens = false;
    l.reading({
      message: { records: [{ recordType: "text", data: enc(TOKEN) }] },
    });
    expect(rs.receiveData.tokensBase64).toBe(TOKEN);
    expect(rs.showReceiveTokens).toBe(true);
    expect(rs.scanningCard).toBe(false);
  });

  it("reads a URL record and a binary record", async () => {
    let l = installReader();
    let rs = await startScan();
    l.reading({
      message: {
        records: [
          { recordType: "url", data: enc(`https://w.example/#token=${TOKEN}`) },
        ],
      },
    });
    expect(rs.receiveData.tokensBase64).toBe(TOKEN);

    l = installReader();
    rs = await startScan();
    const bin = getEncodedTokenBinary(tokenObj());
    l.reading({
      message: {
        records: [
          {
            recordType: "mime",
            mediaType: "application/octet-stream",
            data: { buffer: bin.buffer },
          },
        ],
      },
    });
    expect(rs.receiveData.tokensBase64.startsWith("cashuB")).toBe(true);
  });

  it("rejects tags without a voucher", async () => {
    const bad = [
      { recordType: "text", data: enc("hello") },
      { recordType: "url", data: enc("https://w.example/") },
      { recordType: "mime", mediaType: "text/plain", data: enc("x") },
      {
        recordType: "mime",
        mediaType: "application/octet-stream",
        data: { buffer: enc("nope").buffer },
      },
      { recordType: "smart-poster", data: enc("x") },
    ];
    for (const record of bad) {
      const l = installReader();
      await startScan();
      l.reading({ message: { records: [record] } });
    }
    expect(notes.notifyError).toHaveBeenCalledTimes(bad.length);
  });

  it("skips a voucher already received", async () => {
    useTokensStore().tokenAlreadyInHistory = vi.fn(() => ({
      status: "paid",
    })) as any;
    const l = installReader();
    await startScan();
    l.reading({
      message: { records: [{ recordType: "text", data: enc(TOKEN) }] },
    });
    expect(notes.notify).toHaveBeenCalledWith("Voucher already in history.");
  });

  it("reports read errors, scan failures, missing NFC, and stops", async () => {
    const l = installReader();
    const rs = await startScan();
    l.readingerror({});
    expect(rs.scanningCard).toBe(false);
    expect(notes.notifyError).toHaveBeenCalledWith(
      "Cannot read data from the NFC tag."
    );

    installReader(async () => {
      throw new Error("denied");
    });
    await startScan();
    await Promise.resolve();
    expect(notes.notifyError).toHaveBeenCalledWith("Scan error: denied");

    (window as any).NDEFReader = undefined;
    await startScan();
    expect(notes.notifyError).toHaveBeenCalledWith(
      expect.stringContaining("NFC error")
    );

    installReader();
    const running = await startScan();
    const abort = vi.spyOn(running.controller, "abort");
    running.toggleScanner();
    expect(abort).toHaveBeenCalled();
    expect(running.scanningCard).toBe(false);
  });
});
