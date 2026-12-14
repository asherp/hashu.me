// The payment request store (NUT-18): making, storing and browsing our
// requests, decoding someone else's, and paying over Nostr or HTTP POST.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getEncodedToken,
  PaymentRequest,
  PaymentRequestTransportType,
} from "@cashu/cashu-ts";
import { usePRStore } from "src/stores/payment-request";
import { useMintsStore } from "src/stores/mints";
import { useSendTokensStore } from "src/stores/sendTokensStore";
import { useTokensStore } from "src/stores/tokens";

const nostr = vi.hoisted(() => ({
  store: {
    seedSignerNprofile: "nprofile1test",
    sendNip17DirectMessageToNprofile: vi.fn(async () => undefined),
  },
}));
vi.mock("src/stores/nostr", () => ({ useNostrStore: () => nostr.store }));
vi.mock("./nostr", () => ({ useNostrStore: () => nostr.store }));
const notes = vi.hoisted(() => ({
  notifySuccess: vi.fn(),
  notifyWarning: vi.fn(),
}));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));

const MINT = "https://mint.example";
const KS = "00ad268c4d1f5826";
const C = "02" + "11".repeat(32);
const TOKEN = getEncodedToken({
  mint: MINT,
  unit: "sat",
  proofs: [{ id: KS, amount: 8, secret: "s", C }],
} as any);

const request = (over: Partial<Record<string, any>> = {}) =>
  new PaymentRequest(
    over.transport ?? [
      {
        type: PaymentRequestTransportType.POST,
        target: "https://shop.example/pay",
      },
    ],
    over.id ?? "abc123",
    over.amount ?? 21,
    over.unit ?? "sat",
    over.mints ?? [MINT],
    over.description ?? "coffee"
  );

beforeEach(() => {
  const ms = useMintsStore();
  ms.mints = [
    {
      url: MINT,
      keys: [],
      keysets: [
        { id: KS, unit: "sat", active: true },
        { id: "00usd", unit: "usd", active: true },
      ],
    },
  ] as any;
  ms.activeMintUrl = MINT;
  ms.activeUnit = "sat";
  const pr = usePRStore();
  pr.ourPaymentRequests = [];
  pr.selectedPRIndex = 0;
  notes.notifySuccess.mockClear();
  notes.notifyWarning.mockClear();
  nostr.store.sendNip17DirectMessageToNprofile.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("our payment requests", () => {
  it("creates a Nostr request, stores it and reuses it", () => {
    const pr = usePRStore();
    expect(pr.currentPaymentRequest).toBeUndefined();
    pr.newPaymentRequest(10, "tip", MINT);
    expect(pr.ourPaymentRequests).toHaveLength(1);
    const stored = pr.ourPaymentRequests[0];
    expect(stored.memo).toBe("tip");
    expect(stored.mints).toEqual([MINT]);
    expect(pr.showPRKData).toBe(stored.encoded);
    expect(stored.encoded.startsWith("creq")).toBe(true);

    // Without forceNew the current one is shown again.
    pr.showPRKData = "";
    pr.newPaymentRequest(99);
    expect(pr.ourPaymentRequests).toHaveLength(1);
    expect(pr.showPRKData).toBe(stored.encoded);

    pr.newPaymentRequest(undefined, undefined, undefined, true);
    expect(pr.ourPaymentRequests).toHaveLength(2);
    expect(pr.ourPaymentRequests[1].mints).toBeUndefined();
    expect(pr.selectedPRIndex).toBe(1);
  });

  it("browses requests and clamps the selection", () => {
    const pr = usePRStore();
    pr.selectPrevRequest();
    pr.selectNextRequest();
    pr.selectRequestByIndex(3);
    expect(pr.ourPaymentRequests).toHaveLength(0);

    pr.createPaymentRequest(1);
    pr.createPaymentRequest(2);
    pr.createPaymentRequest(3);
    const [a, b, c] = pr.ourPaymentRequests;
    pr.selectNextRequest();
    expect(pr.showPRKData).toBe(a.encoded);
    pr.selectPrevRequest();
    expect(pr.showPRKData).toBe(c.encoded);
    pr.selectRequestByIndex(-4);
    expect(pr.showPRKData).toBe(a.encoded);
    pr.selectRequestByIndex(40);
    expect(pr.showPRKData).toBe(c.encoded);
    pr.selectedPRIndex = 99;
    expect(pr.currentPaymentRequest?.id).toBe(c.id);
    expect(b).toBeTruthy();
  });

  it("updates a stored request with the same id and skips ones without", () => {
    const pr = usePRStore();
    const req = request();
    pr.ensureStoredRequest(req, "creqA", "first");
    pr.ensureStoredRequest(request({ id: "other" }), "creqB");
    pr.ensureStoredRequest(req, "creqA2", "second");
    expect(pr.ourPaymentRequests).toHaveLength(2);
    expect(pr.ourPaymentRequests[0].encoded).toBe("creqA2");
    expect(pr.ourPaymentRequests[0].memo).toBe("second");
    expect(pr.selectedPRIndex).toBe(0);
    pr.ensureStoredRequest({ ...req, id: undefined } as any, "creqX");
    expect(pr.ourPaymentRequests).toHaveLength(2);
  });

  it("links incoming payments to their request", () => {
    const pr = usePRStore();
    pr.ensureStoredRequest(request(), "creqA");
    useTokensStore().historyTokens = [
      { id: "h1", amount: 21 },
      { id: "h2", amount: 5 },
    ] as any;
    pr.registerIncomingPaymentForRequest("abc123", "h1");
    pr.registerIncomingPaymentForRequest("abc123", "h1");
    pr.registerIncomingPaymentForRequest("abc123", "gone");
    pr.registerIncomingPaymentForRequest("nope", "h2");
    expect(pr.ourPaymentRequests[0].receivedPaymentIds).toEqual(["h1", "gone"]);
    expect(pr.getPaymentsForRequest("abc123").map((t) => t.id)).toEqual(["h1"]);
    expect(pr.getPaymentsForRequest("nope")).toEqual([]);
  });
});

describe("paying someone's request", () => {
  it("decodes a request into the send dialog", async () => {
    const pr = usePRStore();
    const send = useSendTokensStore();
    send.sendData.memo = "old";
    await pr.decodePaymentRequest(request().toEncodedRequest());
    expect(send.sendData.amount).toBe(21);
    expect(send.sendData.memo).toBe("");
    expect(send.sendData.paymentRequest?.id).toBe("abc123");
    expect(send.showSendTokens).toBe(true);
    expect(pr.ourPaymentRequests[0].id).toBe("abc123");
  });

  it("switches unit when the mint has it and warns when not", async () => {
    const pr = usePRStore();
    await pr.decodePaymentRequest(
      request({ unit: "usd", amount: 0 }).toEncodedRequest()
    );
    expect(useMintsStore().activeUnit).toBe("usd");
    await pr.decodePaymentRequest(request({ unit: "eur" }).toEncodedRequest());
    expect(notes.notifyWarning).toHaveBeenCalledWith(
      expect.stringContaining("eur")
    );
  });

  it("pays a request naming a mine's old address from the mine", async () => {
    localStorage.setItem(
      "hashu.mintMoves",
      JSON.stringify({ "https://old.example": MINT })
    );
    const pr = usePRStore();
    useMintsStore().activeMintUrl = "";
    await pr.decodePaymentRequest(
      request({ mints: ["https://old.example"] }).toEncodedRequest()
    );
    expect(useMintsStore().activeMintUrl).toBe(MINT);
  });

  it("refuses a request for a mint we don't have or an unknown transport", async () => {
    const pr = usePRStore();
    await expect(
      pr.decodePaymentRequest(
        request({ mints: ["https://else.example"] }).toEncodedRequest()
      )
    ).rejects.toThrow("requires using the mint");
    expect(() =>
      pr.getPaymentRequestTransport({ transport: [] } as any)
    ).toThrow("Unsupported");
  });

  it("pays over Nostr with a DM to the request's nprofile", async () => {
    const pr = usePRStore();
    const req = request({
      transport: [
        { type: PaymentRequestTransportType.NOSTR, target: "nprofile1shop" },
      ],
    });
    expect(await pr.parseAndPayPaymentRequest(req, TOKEN)).toBe(true);
    const [target, body] = nostr.store.sendNip17DirectMessageToNprofile.mock
      .calls[0] as any;
    expect(target).toBe("nprofile1shop");
    expect(JSON.parse(body)).toMatchObject({
      id: "abc123",
      mint: MINT,
      unit: "sat",
    });
    expect(notes.notifySuccess).toHaveBeenCalledWith("Payment sent");

    nostr.store.sendNip17DirectMessageToNprofile.mockRejectedValueOnce(
      new Error("relay down")
    );
    await expect(pr.parseAndPayPaymentRequest(req, TOKEN)).rejects.toThrow(
      "relay down"
    );
    await expect(pr.payNostrPaymentRequest(req, {} as any, "")).rejects.toThrow(
      "Could not read the voucher."
    );
  });

  it("pays over HTTP POST and surfaces a refusal", async () => {
    const pr = usePRStore();
    const fetchMock = vi.fn(async () => ({ ok: true, statusText: "OK" }));
    vi.stubGlobal("fetch", fetchMock);
    const req = request();
    expect(await pr.parseAndPayPaymentRequest(req, TOKEN)).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as any;
    expect(url).toBe("https://shop.example/pay");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toMatchObject({ id: "abc123", unit: "sat" });

    fetchMock.mockResolvedValueOnce({ ok: false, statusText: "Bad Request" });
    await expect(pr.parseAndPayPaymentRequest(req, TOKEN)).rejects.toThrow(
      "Bad Request"
    );
    await expect(pr.payPostPaymentRequest(req, {} as any, "")).rejects.toThrow(
      "Could not read the voucher."
    );
  });

  it("refuses a transport that matched but is neither Nostr nor POST", async () => {
    const pr = usePRStore();
    pr.getPaymentRequestTransport = vi.fn(() => ({
      type: "carrier-pigeon",
    })) as any;
    await expect(
      pr.parseAndPayPaymentRequest(request(), TOKEN)
    ).rejects.toThrow("Unsupported");
  });
});
