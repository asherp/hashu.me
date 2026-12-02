import { beforeEach, describe, expect, it, vi } from "vitest";
import { useNWCStore } from "src/stores/nwc";

describe("NWC payment concurrency", () => {
  it("rejects a concurrent payment without executing it", async () => {
    const store = useNWCStore();
    let resolveFirstPayment!: (result: any) => void;
    const firstPaymentPending = new Promise((resolve) => {
      resolveFirstPayment = resolve;
    });
    const handlePayInvoice = vi
      .spyOn(store, "handlePayInvoice")
      .mockReturnValue(firstPaymentPending);
    const replyNWC = vi.spyOn(store, "replyNWC").mockResolvedValue(undefined);
    const event = {} as any;
    const connection = {} as any;
    const command = JSON.stringify({
      method: "pay_invoice",
      params: { invoice: "lnbc1" },
    });

    const firstPayment = store.parseNWCCommand(command, event, connection);
    await store.parseNWCCommand(command, event, connection);

    expect(handlePayInvoice).toHaveBeenCalledOnce();
    expect(replyNWC).toHaveBeenCalledWith(
      expect.objectContaining({
        result_type: "pay_invoice",
        error: expect.objectContaining({
          message: "Already processing a payment.",
        }),
      }),
      event,
      connection
    );

    resolveFirstPayment({ result_type: "pay_invoice", result: {} });
    await firstPayment;

    expect(store.blocking).toBe(false);
    expect(replyNWC).toHaveBeenCalledTimes(2);
  });
});

// --- NWC commands, connection and subscription -------------------------

import { nip04, generateSecretKey, getPublicKey } from "nostr-tools";
import { bytesToHex } from "@noble/hashes/utils";
import { reactive } from "vue";
import { useMintsStore } from "src/stores/mints";
import { useNostrStore } from "src/stores/nostr";

const nwcRelay = vi.hoisted(() => ({
  published: [] as any[],
  subs: [] as any[],
  infoEvents: 0,
  fetchFails: false,
}));
vi.mock("@nostr-dev-kit/ndk", async (orig) => {
  const real = await orig<any>();
  class FakeNDK {
    signer: any;
    constructor(opts: any = {}) {
      this.signer = opts.signer;
    }
    connect() {}
    assertSigner() {}
    async fetchEvents() {
      if (nwcRelay.fetchFails) throw new Error("relay down");
      return { size: nwcRelay.infoEvents };
    }
    subscribe(filter: any) {
      const handlers: any = {};
      const sub = {
        filter,
        handlers,
        stop: vi.fn(),
        on: (n: string, h: any) => (handlers[n] = h),
      };
      nwcRelay.subs.push(sub);
      return sub;
    }
  }
  real.NDKEvent.prototype.publish = async function () {
    nwcRelay.published.push(this);
    return new Set();
  };
  return { ...real, default: FakeNDK };
});
const nwcWallet = vi.hoisted(() => ({ store: null as any }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => nwcWallet.store }));
vi.mock("./wallet", () => ({ useWalletStore: () => nwcWallet.store }));
const warn = vi.hoisted(() => vi.fn());
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  notifyWarning: warn,
}));

const INVOICE =
  "lnbc20u1p3y0x3hpp5743k2g0fsqqxj7n8qzuhns5gmkk4djeejk3wkp64ppevgekvc0jsdqcve5kzar2v9nr5gpqd4hkuetesp5ez2g297jduwc20t6lmqlsg3man0vf2jfd8ar9fh8fhn2g8yttfkqxqy9gcqcqzys9qrsgqrzjqtx3k77yrrav9hye7zar2rtqlfkytl094dsp0ms5majzth6gt7ca6uhdkxl983uywgqqqqlgqqqvx5qqjqrzjqd98kxkpyw0l9tyy8r8q57k7zpy9zjmh6sez752wj6gcumqnj3yxzhdsmg6qq56utgqqqqqqqqqqqeqqjq7jd56882gtxhrjm03c93aacyfy306m4fq0tskf83c0nmet8zc2lxyyg3saz8x6vwcp26xnrlagf9semau3qm2glysp7sv95693fphvsp54l567";
const HASH = "f5636521e98000697a6700b979c288ddad56cb3995a2eb07550872c466ccc3e5";

function freshWallet() {
  nwcWallet.store = reactive({
    invoiceHistory: [
      {
        amount: 2000,
        date: "2024-01-02T00:00:00Z",
        status: "paid",
        request: INVOICE,
        memo: "in",
      },
      {
        amount: -50,
        date: "2024-01-03T00:00:00Z",
        status: "pending",
        request: "lnbcbad",
        memo: "out",
      },
      {
        amount: 10,
        date: "2024-01-01T00:00:00Z",
        status: "pending",
        request: "x",
        memo: null,
      },
    ],
    payInvoiceData: {
      meltQuote: { response: { amount: 100, fee_reserve: 2 }, error: "" },
    },
    decodeRequest: vi.fn(async () => undefined),
    meltInvoiceData: vi.fn(async () => ({ change: [{ amount: 1 }] })),
    activeWallet: vi.fn(async () => ({})),
    requestMintBolt11: vi.fn(async () => ({ quote: "q1", request: "lnbcnew" })),
    mintOnPaidBolt11: vi.fn(),
  });
}

describe("NWC commands", () => {
  beforeEach(() => {
    localStorage.clear();
    nwcRelay.published = [];
    nwcRelay.subs = [];
    nwcRelay.infoEvents = 0;
    nwcRelay.fetchFails = false;
    warn.mockReset();
    freshWallet();
    useMintsStore().activeUnit = "sat";
  });

  async function connected() {
    const s = useNWCStore();
    await s.generateNWCConnection();
    return s;
  }

  it("creates one connection, publishes its info event once, and builds the URI", async () => {
    const s = await connected();
    expect(s.connections).toHaveLength(1);
    const conn = s.connections[0];
    expect(conn.allowanceLeft).toBe(1000);
    expect(nwcRelay.published[0].kind).toBe(13194);
    expect(nwcRelay.published[0].content).toContain("pay_invoice");
    nwcRelay.infoEvents = 1;
    await s.generateNWCConnection();
    expect(s.connections).toHaveLength(1);
    expect(nwcRelay.published).toHaveLength(1);
    nwcRelay.fetchFails = true;
    await s.generateNWCConnection(); // relay failure is logged, not thrown
    useNostrStore().relays = ["wss://a", "wss://b"];
    expect(s.getConnectionString(conn)).toBe(
      `nostr+walletconnect://${conn.walletPublicKey}?relay=wss://a&relay=wss://b&secret=${conn.connectionSecret}`
    );
  });

  it("answers info, balance and unknown methods", async () => {
    const s = await connected();
    const info: any = await s.handleGetInfo({ method: "get_info", params: {} });
    expect(info.result.pubkey).toBe(s.connections[0].walletPublicKey);
    expect(info.result.methods).toContain("lookup_invoice");
    const bal: any = await s.handleGetBalance({
      method: "get_balance",
      params: {},
    });
    expect(bal.result_type).toBe("get_balance");
    const reply = vi.spyOn(s, "replyNWC").mockResolvedValue(undefined);
    await s.parseNWCCommand(
      '{"method":"teleport","params":{}}',
      {} as any,
      {} as any
    );
    expect(reply.mock.calls[0][0]).toMatchObject({
      error: { code: "NOT_IMPLEMENTED" },
    });
    for (const m of [
      "get_info",
      "get_balance",
      "list_transactions",
      "make_invoice",
    ]) {
      await s.parseNWCCommand(
        JSON.stringify({ method: m, params: {} }),
        {} as any,
        {} as any
      );
    }
    expect(reply.mock.calls.map((c: any) => c[0].result_type)).toEqual([
      "teleport",
      "get_info",
      "get_balance",
      "list_transactions",
      "make_invoice",
    ]);
  });

  it("pays an invoice within the allowance and spends it", async () => {
    const s = await connected();
    const r: any = await s.handlePayInvoice({
      method: "pay_invoice",
      params: { invoice: INVOICE },
    });
    expect(r.result).toEqual({});
    expect(s.connections[0].allowanceLeft).toBe(1000 - (102 - 1));
  });

  it("refuses payments it cannot or should not make", async () => {
    const s = await connected();
    const pay = () =>
      s.handlePayInvoice({
        method: "pay_invoice",
        params: { invoice: INVOICE },
      }) as any;
    nwcWallet.store.decodeRequest.mockRejectedValueOnce(new Error("bad"));
    expect((await pay()).error.message).toBe("Invalid invoice");
    nwcWallet.store.payInvoiceData.meltQuote.error = "no route";
    expect((await pay()).error.message).toBe("Error requesting melt quote");
    nwcWallet.store.payInvoiceData.meltQuote.error = "";
    useMintsStore().activeUnit = "tih";
    expect((await pay()).error.message).toBe("Your active must be sats");
    useMintsStore().activeUnit = "sat";
    s.connections[0].allowanceLeft = 50;
    expect((await pay()).error.code).toBe("QUOTA_EXCEEDED");
    s.connections[0].allowanceLeft = 1000;
    nwcWallet.store.meltInvoiceData.mockRejectedValueOnce(new Error("melt"));
    expect((await pay()).error.message).toBe("Could not pay invoice");
    expect(warn).toHaveBeenCalledTimes(3);
  });

  it("makes an invoice and waits for it to be paid", async () => {
    const s = await connected();
    const r: any = await s.handleMakeInvoice({
      method: "make_invoice",
      params: { amount: 21000, description: "tip" },
    });
    expect(nwcWallet.store.requestMintBolt11).toHaveBeenCalledWith(21, {});
    expect(nwcWallet.store.mintOnPaidBolt11).toHaveBeenCalledWith(
      "q1",
      false,
      true
    );
    expect(r.result).toEqual({
      type: "incoming",
      invoice: "lnbcnew",
      description: "tip",
      amount: 21000,
    });
    nwcWallet.store.requestMintBolt11.mockResolvedValueOnce(null);
    const err: any = await s.handleMakeInvoice({
      method: "make_invoice",
      params: { amount: 1000 },
    });
    expect(err.error.message).toBe("failed to request mint invoice");
  });

  it("lists transactions newest first with filters and paging", async () => {
    const s = await connected();
    const list = async (params: any) =>
      (
        (await s.handleListTransactions({
          method: "list_transactions",
          params,
        })) as any
      ).result.transactions;
    const all = await list({});
    expect(all.map((t: any) => t.description)).toEqual(["out", "in", null]);
    expect(all[1]).toMatchObject({
      type: "incoming",
      amount: 2_000_000,
      settled_at: all[1].created_at,
    });
    expect(all[0]).toMatchObject({
      type: "outgoing",
      amount: 50_000,
      settled_at: null,
    });
    expect((await list({ type: "incoming" })).length).toBe(2);
    expect((await list({ type: "outgoing" })).length).toBe(1);
    expect((await list({ unpaid: true })).length).toBe(2);
    expect(
      (await list({ from: Date.parse("2024-01-02T00:00:00Z") / 1000 })).length
    ).toBe(2);
    expect(
      (await list({ until: Date.parse("2024-01-01T12:00:00Z") / 1000 })).length
    ).toBe(1);
    expect((await list({ limit: 1, offset: 1 })).length).toBe(1);
  });

  it("looks up an invoice by invoice or by payment hash", async () => {
    const s = await connected();
    const look = (params: any) =>
      s.handleLookupInvoice({ method: "lookup_invoice", params }) as any;
    expect((await look({ invoice: INVOICE })).result.description).toBe("in");
    expect((await look({ payment_hash: HASH })).result.amount).toBe(2_000_000);
    expect((await look({ payment_hash: "00" })).error.code).toBe("NOT_FOUND");
    expect((await look({})).error.code).toBe("OTHER");
  });

  it("listens for requests, answers each once, and ignores the rest", async () => {
    const s = useNWCStore();
    s.nwcEnabled = true;
    await s.listenToNWCCommands();
    const conn = s.connections[0];
    const sub = nwcRelay.subs.at(-1);
    expect(sub.filter["#p"]).toEqual([conn.walletPublicKey]);
    const parse = vi.spyOn(s, "parseNWCCommand").mockResolvedValue(undefined);
    const now = Math.floor(Date.now() / 1000);
    const content = await nip04.encrypt(
      conn.connectionSecret,
      conn.walletPublicKey,
      '{"method":"get_info"}'
    );
    const request = { kind: 23194, id: "r1", created_at: now, content };
    await sub.handlers.event(request);
    await sub.handlers.event(request); // already processed
    await sub.handlers.event({ ...request, id: "r2", kind: 1 });
    await sub.handlers.event({
      ...request,
      id: "r3",
      created_at: now - 2 * 86400,
    });
    s.nwcEnabled = false;
    await sub.handlers.event({ ...request, id: "r4" });
    expect(parse).toHaveBeenCalledTimes(1);
    expect(parse.mock.calls[0][0]).toBe('{"method":"get_info"}');
    expect(s.connections[0].processedRequestIds).toEqual(["r1"]);
    sub.handlers.eose();
    sub.handlers.close();
    s.unsubscribeNWC();
    expect(sub.stop).toHaveBeenCalled();
    expect(s.subscriptions).toEqual([]);
  });

  it("replies encrypted to the requester", async () => {
    const s = await connected();
    const conn = s.connections[0];
    const client = generateSecretKey();
    await s.replyNWC(
      { result_type: "get_info", result: { ok: 1 } },
      {
        id: "e1",
        ndk: undefined,
        author: { pubkey: getPublicKey(client) },
      } as any,
      conn
    );
    const reply = nwcRelay.published.at(-1);
    expect(reply.kind).toBe(23195);
    expect(reply.tags).toEqual([
      ["p", getPublicKey(client)],
      ["e", "e1"],
    ]);
    const plain = await nip04.decrypt(
      bytesToHex(client),
      conn.walletPublicKey,
      reply.content
    );
    expect(JSON.parse(plain)).toEqual({
      result_type: "get_info",
      result: { ok: 1 },
    });
  });
});
