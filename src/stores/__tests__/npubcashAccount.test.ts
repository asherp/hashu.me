// npub.cash account calls: claiming a username (paid with a Cashu payment
// request), reading the account, following its mine, and the realtime
// socket's messages, resume handling and failures.
import { beforeEach, describe, expect, it, vi } from "vitest";

const notes = vi.hoisted(() => ({
  notifyApiError: vi.fn(),
  notifyError: vi.fn(),
}));
vi.mock("src/js/notify", () => notes);
vi.mock("vue-i18n", async (orig) => ({
  ...(await orig<any>()),
  useI18n: () => ({ t: (k: string) => k }),
}));

const { useNpubCashStore } = await import("src/stores/npubcash");
const { useNostrStore } = await import("src/stores/nostr");
const { useMintsStore } = await import("src/stores/mints");

const json = (
  body: unknown,
  status = 200,
  headers: Record<string, string> = {}
) => new Response(JSON.stringify(body), { status, headers });
const PUBKEY = "11".repeat(32);

class Sock {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 3;
  static made: Sock[] = [];
  readyState = Sock.OPEN;
  sent: string[] = [];
  onmessage: any = null;
  onerror: any = null;
  onclose: any = null;
  constructor(public url: string) {
    Sock.made.push(this);
  }
  send(m: string) {
    this.sent.push(m);
  }
  close() {
    if (this.readyState === Sock.CLOSED) return;
    this.readyState = Sock.CLOSED;
    this.onclose?.();
  }
}

function store() {
  const s = useNpubCashStore();
  s.enabled = true;
  return s;
}

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
  Object.values(notes).forEach((n) => n.mockClear());
  Sock.made = [];
  vi.stubGlobal("WebSocket", Sock);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("claiming a username", () => {
  it("returns the payment request the server asks for", async () => {
    const s = store();
    const send = vi.spyOn(s, "sendAuthedRequest");
    send.mockResolvedValueOnce(
      json({ error: true, message: "pay" }, 402, { "X-Cashu": "creqA1" })
    );
    expect(await s.getUsernameQuote("asher")).toEqual({
      username: "asher",
      creq: "creqA1",
    });
    send.mockResolvedValueOnce(json({ error: true, message: "pay" }, 402));
    await expect(s.getUsernameQuote("asher")).rejects.toThrow(
      "without payment request"
    );
    send.mockResolvedValueOnce(json({ error: true, message: "taken" }, 400));
    await expect(s.getUsernameQuote("asher")).rejects.toThrow("taken");
    send.mockResolvedValueOnce(json({ error: false, data: {} }));
    await expect(s.getUsernameQuote("asher")).rejects.toThrow(
      "without payment request"
    );
  });

  it("pays for it and shows the new address, or says why not", async () => {
    const s = store();
    const send = vi.spyOn(s, "sendAuthedRequest");
    send.mockResolvedValueOnce(
      json({ error: false, data: { user: { name: "asher" } } })
    );
    await s.setUsername("asher", "cashuB...");
    expect(send.mock.calls[0][1]!.headers).toMatchObject({
      "X-Cashu": "cashuB...",
    });
    expect(s.address).toBe("asher@npub.cash");
    send.mockResolvedValueOnce(json({ error: true, message: "underpaid" }));
    await s.setUsername("bob", "cashuB...");
    expect(notes.notifyError).toHaveBeenCalledWith("underpaid");
    expect(s.address).toBe("asher@npub.cash");
  });
});

describe("the account and its mine", () => {
  it("reads the account, or an empty one when the server refuses", async () => {
    const s = store();
    const send = vi.spyOn(s, "sendAuthedRequest");
    send.mockResolvedValueOnce(json({ error: true, message: "no account" }));
    expect((await s.getInfo()).mintUrl).toBe("");
    expect(notes.notifyError).toHaveBeenCalledWith("no account");
  });

  it("uses the account's mine, the active one, or adds it", async () => {
    const s = store();
    const nostr = useNostrStore();
    const mints = useMintsStore();
    // Off, or no key yet: nothing to do.
    s.enabled = false;
    await s.refreshNpubCashConnection();
    s.enabled = true;
    nostr.pubkey = "";
    await s.refreshNpubCashConnection();
    expect(s.address).toBe("");

    nostr.pubkey = PUBKEY;
    const info = vi.spyOn(s, "getInfo");
    mints.mints = [{ url: "https://a.example", keys: [], keysets: [] }] as any;
    info.mockResolvedValueOnce({
      name: "asher",
      mintUrl: "https://a.example",
      pubkey: PUBKEY,
      lockQuote: false,
    });
    await s.refreshNpubCashConnection();
    expect(s.address).toBe("asher@npub.cash");
    expect(s.mintUrl).toBe("https://a.example");
    expect(s.loading).toBe(false);

    // Its mine isn't in the wallet: switch it to the active one.
    mints.activeMintUrl = "https://a.example";
    const change = vi.spyOn(s, "changeMintUrl").mockResolvedValue(undefined);
    info.mockResolvedValueOnce({
      mintUrl: "https://other.example",
      pubkey: PUBKEY,
      lockQuote: false,
    });
    await s.refreshNpubCashConnection();
    expect(change).toHaveBeenCalledWith("https://a.example");
    expect(s.address).toMatch(/^npub1.+@npub\.cash$/);

    // No active mine: add the account's.
    mints.activeMintUrl = "";
    const add = vi.spyOn(mints, "addMint").mockResolvedValue(undefined as any);
    info.mockResolvedValueOnce({
      mintUrl: "https://other.example",
      pubkey: PUBKEY,
      lockQuote: false,
    });
    await s.refreshNpubCashConnection();
    expect(add).toHaveBeenCalledWith({ url: "https://other.example" });
    expect(s.mintUrl).toBe("https://other.example");

    info.mockRejectedValueOnce(new Error("down"));
    await s.refreshNpubCashConnection();
    expect(notes.notifyApiError).toHaveBeenCalled();
    expect(s.loading).toBe(false);
  });

  it("won't point the account at a mine the wallet doesn't have", async () => {
    const s = store();
    useMintsStore().mints = [] as any;
    const send = vi.spyOn(s, "sendAuthedRequest");
    await s.changeMintUrl("https://nope.example");
    expect(send).not.toHaveBeenCalled();
    expect(notes.notifyError).toHaveBeenCalled();
  });
});

describe("realtime quote updates", () => {
  it("ignores, refuses and reacts to socket messages", async () => {
    const s = store();
    s.connectQuoteUpdates();
    const sock = Sock.made[0] as any;
    expect(s.quoteSocket).toBe(sock);
    // Connecting again while open does nothing.
    s.connectQuoteUpdates();
    expect(Sock.made).toHaveLength(1);

    const sync = vi.spyOn(s, "scheduleQuoteSync").mockImplementation(() => {});
    await s.handleQuoteSocketMessage(sock, 42 as any);
    await s.handleQuoteSocketMessage(
      sock,
      JSON.stringify({ type: "update", payload: { quoteId: "q" } })
    );
    await s.handleQuoteSocketMessage(sock, JSON.stringify({ type: "update" }));
    expect(sync).toHaveBeenCalledTimes(1);
    await s.handleQuoteSocketMessage(
      sock,
      JSON.stringify({ type: "challenge-success" })
    );
    expect(sync).toHaveBeenLastCalledWith(0);

    // An auth challenge for another host is refused and the socket closed.
    const reconnect = vi
      .spyOn(s, "scheduleQuoteReconnect")
      .mockImplementation(() => {});
    await s.handleQuoteSocketMessage(
      sock,
      JSON.stringify({
        type: "challenge",
        payload: {
          url: "https://evil.example/api/v2/wallet/ws",
          method: "GET",
        },
      })
    );
    expect(sock.readyState).toBe(Sock.CLOSED);
    expect(sock.sent).toEqual([]);
    expect(reconnect).toHaveBeenCalled();

    s.connectQuoteUpdates();
    const second = Sock.made[1] as any;
    await s.handleQuoteSocketMessage(second, JSON.stringify({ type: "error" }));
    expect(second.readyState).toBe(Sock.CLOSED);
    await s.handleQuoteSocketMessage(second, "{not json");
  });

  it("reconnects when the device comes back, and stops cleanly", () => {
    const s = store();
    const sync = vi.spyOn(s, "scheduleQuoteSync").mockImplementation(() => {});
    s.startQuoteUpdates();
    const first = Sock.made[0];
    window.dispatchEvent(new Event("online"));
    expect(first.readyState).toBe(Sock.CLOSED);
    expect(Sock.made).toHaveLength(2);
    expect(sync).toHaveBeenCalledWith(0);
    // A socket error closes it; its close schedules a reconnect.
    const reconnect = vi
      .spyOn(s, "scheduleQuoteReconnect")
      .mockImplementation(() => {});
    (Sock.made[1] as any).onerror();
    expect(reconnect).toHaveBeenCalled();

    s.startQuoteUpdates();
    s.stopQuoteUpdates();
    expect(s.quoteSocket).toBe(null);
    window.dispatchEvent(new Event("online"));
    const made = Sock.made.length;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(Sock.made).toHaveLength(made);
  });

  it("retries later when the socket can't be made", () => {
    const s = store();
    vi.stubGlobal(
      "WebSocket",
      Object.assign(
        function () {
          throw new Error("blocked");
        },
        { CONNECTING: 0, OPEN: 1 }
      )
    );
    vi.useFakeTimers();
    s.connectQuoteUpdates();
    expect(s.quoteSocket).toBe(null);
    expect(s.quoteReconnectTimer).not.toBe(null);
    s.stopQuoteUpdates();
    expect(s.quoteReconnectTimer).toBe(null);
    vi.useRealTimers();
  });
});
