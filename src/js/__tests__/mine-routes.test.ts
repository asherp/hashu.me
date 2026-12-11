import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PROBE_TIMEOUT_MS,
  RETRY_AFTER_MS,
  activeOnion,
  dropRoute,
  dueForCheck,
  installRouting,
  isOnionUrl,
  mineRoutes,
  onionUrls,
  resetRoutes,
  routeUrl,
  routedFetch,
  routedWebSocket,
  setRoutesEnabled,
  verifyRoute,
} from "src/js/mine-routes";

const KEY = "a".repeat(52) + "2345";
const ONION = `http://${KEY}.onion`;
const OTHER = `http://${"b".repeat(56)}.onion`;
const MINE = "https://mint.hashu.example";
const PUB = "02" + "cd".repeat(32);

const json = (body: any, ok = true, status = 200) =>
  ({ ok, status, json: async () => body } as any);

/** fetch that answers per URL prefix; anything else is a network error. */
function fakeFetch(answers: Record<string, any>) {
  return vi.fn(async (url: any) => {
    const u = String(url);
    for (const [prefix, a] of Object.entries(answers)) {
      if (u.startsWith(prefix)) {
        if (a instanceof Error) throw a;
        return typeof a === "function" ? a(u) : a;
      }
    }
    throw new TypeError("Failed to fetch");
  });
}

beforeEach(() => resetRoutes());

describe("onionUrls", () => {
  it("keeps v3 onions from info.urls, lowercased, trimmed, once each", () => {
    expect(
      onionUrls({
        urls: [
          MINE,
          ` ${ONION.toUpperCase().replace("HTTP", "http")}/ `,
          ONION,
          `${OTHER}:8080/mint`,
          "http://short.onion",
          `http://${KEY}.onion.evil.com`,
          42,
        ],
      })
    ).toEqual([ONION, `${OTHER}:8080/mint`]);
  });
  it("is empty without info or urls", () => {
    expect(onionUrls(undefined)).toEqual([]);
    expect(onionUrls(null)).toEqual([]);
    expect(onionUrls({ urls: "nope" })).toEqual([]);
  });
  it("tells onion URLs apart", () => {
    expect(isOnionUrl(`${ONION}/`)).toBe(true);
    expect(isOnionUrl(MINE)).toBe(false);
  });
});

describe("routeUrl", () => {
  it("leaves URLs alone without a route", () => {
    expect(routeUrl(`${MINE}/v1/info`)).toEqual({ url: `${MINE}/v1/info` });
  });
  it("swaps the mine's base for its onion, paths and queries kept", () => {
    mineRoutes.routes[MINE] = ONION;
    expect(routeUrl(`${MINE}/v1/info`)).toEqual({
      url: `${ONION}/v1/info`,
      mint: MINE,
    });
    expect(routeUrl(MINE).url).toBe(ONION);
    expect(routeUrl(`${MINE}?a=1`).url).toBe(`${ONION}?a=1`);
    expect(routeUrl(`${MINE}#x`).url).toBe(`${ONION}#x`);
    expect(routeUrl("HTTPS://MINT.hashu.example/v1/keys").url).toBe(
      `${ONION}/v1/keys`
    );
  });
  it("never matches a longer host or another mine", () => {
    mineRoutes.routes[MINE] = ONION;
    expect(routeUrl(`${MINE}.evil.com/v1/info`).mint).toBeUndefined();
    expect(routeUrl("https://other.example/v1/info").mint).toBeUndefined();
  });
  it("maps wss to ws on the onion", () => {
    mineRoutes.routes[MINE] = ONION;
    expect(routeUrl("wss://mint.hashu.example/v1/ws").url).toBe(
      `ws://${KEY}.onion/v1/ws`
    );
    mineRoutes.routes["http://plain.example"] = OTHER;
    expect(routeUrl("ws://plain.example/v1/ws").url).toBe(
      `ws://${"b".repeat(56)}.onion/v1/ws`
    );
  });
  it("does nothing while turned off", () => {
    mineRoutes.routes[MINE] = ONION;
    setRoutesEnabled(false);
    expect(routeUrl(`${MINE}/v1/info`).mint).toBeUndefined();
    expect(activeOnion(MINE)).toBeUndefined();
    setRoutesEnabled(true);
    expect(activeOnion(`${MINE}/`)).toBe(ONION);
  });
});

describe("verifyRoute", () => {
  it("turns the route on when the onion is listed and has the same pubkey", async () => {
    const f = fakeFetch({
      [MINE]: json({ pubkey: PUB, urls: [MINE, ONION] }),
      [ONION]: json({ pubkey: PUB }),
    });
    expect(await verifyRoute(`${MINE}/`, f as any)).toBe(ONION);
    expect(activeOnion(MINE)).toBe(ONION);
    expect(f).toHaveBeenCalledWith(`${MINE}/v1/info`, expect.anything());
  });
  it("refuses an onion that answers with another mine's pubkey", async () => {
    const f = fakeFetch({
      [MINE]: json({ pubkey: PUB, urls: [ONION] }),
      [ONION]: json({ pubkey: "03" + "ee".repeat(32) }),
    });
    expect(await verifyRoute(MINE, f as any, { now: 5 })).toBeNull();
    expect(activeOnion(MINE)).toBeUndefined();
    expect(mineRoutes.failedAt[MINE]).toBe(5);
  });
  it("tries the next listed onion when one can't be reached", async () => {
    const f = fakeFetch({
      [MINE]: json({ pubkey: PUB, urls: [OTHER, ONION] }),
      [OTHER]: json({}, false, 502),
      [ONION]: json({ pubkey: PUB }),
    });
    expect(await verifyRoute(MINE, f as any)).toBe(ONION);
  });
  it("fails when the browser can't open onions", async () => {
    mineRoutes.routes[MINE] = ONION;
    const f = fakeFetch({ [MINE]: json({ pubkey: PUB, urls: [ONION] }) });
    expect(await verifyRoute(MINE, f as any, { now: 9 })).toBeNull();
    expect(activeOnion(MINE)).toBeUndefined();
  });
  it("drops a route the mine no longer lists", async () => {
    mineRoutes.routes[MINE] = ONION;
    mineRoutes.failedAt[MINE] = 1;
    const f = fakeFetch({ [MINE]: json({ pubkey: PUB, urls: [MINE] }) });
    expect(await verifyRoute(MINE, f as any)).toBeNull();
    expect(mineRoutes.routes[MINE]).toBeUndefined();
    expect(mineRoutes.failedAt[MINE]).toBeUndefined();
    // No pubkey in info: nothing to compare with, so no route either.
    const g = fakeFetch({ [MINE]: json({ urls: [ONION] }) });
    expect(await verifyRoute(MINE, g as any)).toBeNull();
  });
  it("keeps the current state when clearnet is down", async () => {
    const f = fakeFetch({});
    expect(await verifyRoute(MINE, f as any)).toBeNull();
    mineRoutes.routes[MINE] = ONION;
    expect(await verifyRoute(MINE, f as any)).toBe(ONION);
  });
  it("skips mines added by their onion", async () => {
    const f = vi.fn();
    expect(await verifyRoute(ONION, f as any)).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });
  it("gives up on a slow onion after the time limit", async () => {
    vi.useFakeTimers();
    try {
      const f = vi.fn(async (url: string, init: any) => {
        if (url.startsWith(MINE)) return json({ pubkey: PUB, urls: [ONION] });
        return new Promise((_, reject) =>
          init.signal.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError"))
          )
        );
      });
      const p = verifyRoute(MINE, f as any);
      await vi.advanceTimersByTimeAsync(PROBE_TIMEOUT_MS);
      expect(await p).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("dueForCheck / dropRoute", () => {
  it("waits RETRY_AFTER_MS after a failure, not while a route is up", () => {
    expect(dueForCheck(MINE, 0)).toBe(true);
    mineRoutes.routes[MINE] = ONION;
    expect(dueForCheck(MINE, 0)).toBe(false);
    dropRoute(MINE, 100);
    expect(mineRoutes.routes[MINE]).toBeUndefined();
    expect(dueForCheck(MINE, 100 + RETRY_AFTER_MS - 1)).toBe(false);
    expect(dueForCheck(MINE, 100 + RETRY_AFTER_MS)).toBe(true);
    dropRoute(MINE, 999); // no route: nothing changes
    expect(mineRoutes.failedAt[MINE]).toBe(100);
    setRoutesEnabled(false);
    expect(dueForCheck(MINE, 1e12)).toBe(false);
  });
});

describe("routedFetch", () => {
  afterEach(() => vi.restoreAllMocks());

  it("passes other URLs straight through", async () => {
    const native = vi.fn(async () => json({}));
    await routedFetch(native as any)("https://other.example/x", {
      a: 1,
    } as any);
    expect(native).toHaveBeenCalledWith("https://other.example/x", { a: 1 });
  });
  it("sends a routed mine's requests to its onion", async () => {
    mineRoutes.routes[MINE] = ONION;
    const native = vi.fn(async () => json({}));
    await routedFetch(native as any)(new URL(`${MINE}/v1/keys`));
    expect(native).toHaveBeenCalledWith(`${ONION}/v1/keys`, undefined);
  });
  it("rewrites Request objects, method and body kept", async () => {
    mineRoutes.routes[MINE] = ONION;
    const native = vi.fn(async (_r: any) => json({}));
    const req = new Request(`${MINE}/v1/swap`, {
      method: "POST",
      body: "{}",
      headers: { "content-type": "application/json" },
    });
    await routedFetch(native as any)(req);
    const sent = native.mock.calls[0][0] as Request;
    expect(sent.url).toBe(`${ONION}/v1/swap`);
    expect(sent.method).toBe("POST");
    expect(await sent.text()).toBe("{}");
  });
  it("retries reads over clearnet and drops the route when the onion fails", async () => {
    mineRoutes.routes[MINE] = ONION;
    const native = vi.fn(async (u: any) => {
      if (String(u instanceof Request ? u.url : u).includes(".onion"))
        throw new TypeError("Failed to fetch");
      return json({ ok: 1 });
    });
    const res = await routedFetch(native as any)(`${MINE}/v1/info`);
    expect(await res.json()).toEqual({ ok: 1 });
    expect(activeOnion(MINE)).toBeUndefined();
    // A GET Request object is retried too, from its own copy.
    mineRoutes.routes[MINE] = ONION;
    const res2 = await routedFetch(native as any)(
      new Request(`${MINE}/v1/keys`)
    );
    expect(await res2.json()).toEqual({ ok: 1 });
  });
  it("never resends a write: drops the route and throws", async () => {
    mineRoutes.routes[MINE] = ONION;
    const native = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(
      routedFetch(native as any)(`${MINE}/v1/swap`, { method: "post" })
    ).rejects.toThrow("Failed to fetch");
    expect(native).toHaveBeenCalledTimes(1);
    expect(activeOnion(MINE)).toBeUndefined();
  });
  it("keeps the route when the caller aborts", async () => {
    mineRoutes.routes[MINE] = ONION;
    const native = vi.fn(async () => {
      throw new DOMException("aborted", "AbortError");
    });
    await expect(routedFetch(native as any)(`${MINE}/v1/info`)).rejects.toThrow(
      "aborted"
    );
    expect(activeOnion(MINE)).toBe(ONION);
  });
});

describe("routedWebSocket / installRouting", () => {
  it("opens routed mines' sockets on the onion", () => {
    mineRoutes.routes[MINE] = ONION;
    const seen: any[] = [];
    class FakeWS {
      constructor(url: string, protocols?: any) {
        seen.push([url, protocols]);
      }
    }
    const WS = routedWebSocket(FakeWS as any);
    new WS("wss://mint.hashu.example/v1/ws", "p");
    new WS(new URL("wss://other.example/ws"));
    expect(seen).toEqual([
      [`ws://${KEY}.onion/v1/ws`, "p"],
      ["wss://other.example/ws", undefined],
    ]);
  });
  it("patches fetch, XHR and WebSocket once and returns the native fetch", async () => {
    mineRoutes.routes[MINE] = ONION;
    const fetchFn = vi.fn(async () => json({}));
    const opened: any[] = [];
    class XHR {
      open(...args: any[]) {
        opened.push(args);
      }
    }
    class WS {
      url: string;
      constructor(url: string) {
        this.url = url;
      }
    }
    const win: any = { fetch: fetchFn, XMLHttpRequest: XHR, WebSocket: WS };
    const native = installRouting(win);
    expect(installRouting(win)).toBe(native);
    await win.fetch(`${MINE}/v1/info`);
    expect(fetchFn).toHaveBeenCalledWith(`${ONION}/v1/info`, undefined);
    new win.XMLHttpRequest().open("GET", `${MINE}/v1/keys`, true);
    expect(opened[0]).toEqual(["GET", `${ONION}/v1/keys`, true]);
    expect(new win.WebSocket(`${MINE.replace("https", "wss")}/v1/ws`).url).toBe(
      `ws://${KEY}.onion/v1/ws`
    );
    // A window without XHR or WebSocket still gets fetch.
    const bare: any = { fetch: fetchFn };
    installRouting(bare);
    expect(bare.__hashuRoutesInstalled).toBe(true);
  });
});
