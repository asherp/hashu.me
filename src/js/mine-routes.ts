import { reactive } from "vue";

/**
 * hashu.me: a mine's .onion address as a second route to the same mine.
 *
 * The mine lists `http://<key>.onion` in its NUT-06 info `urls`. The wallet
 * keeps the clearnet URL as the mine's identity (cards, balances, proofs and
 * tokens all use it) and only swaps the host on the wire: every request to
 * the clearnet URL (fetch, XHR, WebSocket) goes to the onion instead while
 * the route is up.
 *
 * A route is only used once it is verified:
 * - the onion is listed in info fetched from the clearnet URL itself (TLS
 *   vouches for it, so a mine can't claim another mine's onion and a
 *   stale onion drops out), and
 * - the onion answers /v1/info with the same mine pubkey.
 *
 * Browsers that can't open .onion addresses (anything not running Tor, and
 * https pages that block plain-http requests) fail the check locally, so they
 * keep using clearnet. Tor Browser passes it and uses the onion.
 */

/** A v3 onion URL: 56 base32 characters, optional port and path. */
const ONION_RE = /^(https?):\/\/[a-z2-7]{56}\.onion(:\d+)?(\/[^?#]*)?$/i;

/** How long the onion's /v1/info may take before we give up on it. */
export const PROBE_TIMEOUT_MS = 15_000;
/** After a failed check or a dropped route, wait this long to try again. */
export const RETRY_AFTER_MS = 10 * 60_000;

const trimSlash = (u: string) => u.replace(/\/+$/, "");

/** The onion URLs a mine lists in its info, normalised, without repeats. */
export function onionUrls(info: { urls?: unknown } | undefined | null) {
  const urls: unknown[] = Array.isArray(info?.urls) ? info!.urls : [];
  const out: string[] = [];
  for (const u of urls) {
    if (typeof u !== "string") continue;
    const t = trimSlash(u.trim());
    if (ONION_RE.test(t) && !out.includes(t.toLowerCase())) {
      out.push(t.toLowerCase());
    }
  }
  return out;
}

export function isOnionUrl(url: string) {
  return ONION_RE.test(trimSlash(url));
}

type RouteState = {
  /** Feature switch (Settings > Privacy). Off: everything goes clearnet. */
  enabled: boolean;
  /** Verified routes in use: clearnet mine URL -> onion URL. */
  routes: Record<string, string>;
  /** When each mine was last checked and failed (ms), for the retry wait. */
  failedAt: Record<string, number>;
};

export const mineRoutes = reactive<RouteState>({
  enabled: true,
  routes: {},
  failedAt: {},
});

/** The onion route in use for a mine, or undefined. */
export function activeOnion(mintUrl: string): string | undefined {
  return mineRoutes.enabled ? mineRoutes.routes[trimSlash(mintUrl)] : undefined;
}

export function setRoutesEnabled(on: boolean) {
  mineRoutes.enabled = on;
}

export function dropRoute(mintUrl: string, now = Date.now()) {
  const key = trimSlash(mintUrl);
  if (key in mineRoutes.routes) {
    delete mineRoutes.routes[key];
    mineRoutes.failedAt[key] = now;
  }
}

export function resetRoutes() {
  mineRoutes.enabled = true;
  mineRoutes.routes = {};
  mineRoutes.failedAt = {};
}

/**
 * The URL a request should really go to, and the mine it was rerouted for.
 * ws:// and wss:// follow the onion's scheme (http -> ws).
 */
export function routeUrl(url: string): { url: string; mint?: string } {
  if (!mineRoutes.enabled) return { url };
  const ws = /^wss?:\/\//i.test(url);
  const http = ws ? url.replace(/^ws/i, "http") : url;
  for (const [mint, onion] of Object.entries(mineRoutes.routes)) {
    const base = mint.replace(/^https?:/i, (s) =>
      ws ? "http" + s.slice(4) : s
    );
    if (!sameOrUnder(http, base)) continue;
    let out = onion + http.slice(base.length);
    if (ws) out = out.replace(/^http/i, "ws");
    return { url: out, mint };
  }
  return { url };
}

/** `url` is `base` itself or a path, query or fragment below it. */
function sameOrUnder(url: string, base: string) {
  if (!url.toLowerCase().startsWith(base.toLowerCase())) return false;
  const next = url.charAt(base.length);
  return next === "" || next === "/" || next === "?" || next === "#";
}

type FetchLike = typeof fetch;

/** fetch with a time limit, for the checks below. */
async function fetchJson(
  fetchImpl: FetchLike,
  url: string,
  timeoutMs: number
): Promise<any> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Checks a mine's onion route and turns it on or off. Returns the onion in
 * use, or null. `fetchImpl` must be the browser's own fetch (not the routed
 * one), so the clearnet info really comes from the clearnet URL.
 */
export async function verifyRoute(
  mintUrl: string,
  fetchImpl: FetchLike,
  {
    now = Date.now(),
    timeoutMs = PROBE_TIMEOUT_MS,
  }: { now?: number; timeoutMs?: number } = {}
): Promise<string | null> {
  const mint = trimSlash(mintUrl);
  if (isOnionUrl(mint)) return null; // added by its onion: nothing to swap
  const fail = () => {
    delete mineRoutes.routes[mint];
    mineRoutes.failedAt[mint] = now;
    return null;
  };
  let clearInfo: any;
  try {
    clearInfo = await fetchJson(fetchImpl, `${mint}/v1/info`, timeoutMs);
  } catch {
    // Clearnet down: leave things as they are, nothing learned.
    return mineRoutes.routes[mint] ?? null;
  }
  const candidates = onionUrls(clearInfo);
  if (!candidates.length || !clearInfo?.pubkey) {
    delete mineRoutes.routes[mint];
    delete mineRoutes.failedAt[mint];
    return null;
  }
  for (const onion of candidates) {
    try {
      const info = await fetchJson(fetchImpl, `${onion}/v1/info`, timeoutMs);
      if (info?.pubkey && info.pubkey === clearInfo.pubkey) {
        mineRoutes.routes[mint] = onion;
        delete mineRoutes.failedAt[mint];
        return onion;
      }
    } catch {
      // Not reachable from this browser (no Tor), or down: try the next.
    }
  }
  return fail();
}

/** Whether a mine that lists an onion is due for a (re)check. */
export function dueForCheck(mintUrl: string, now = Date.now()) {
  const mint = trimSlash(mintUrl);
  if (!mineRoutes.enabled || mineRoutes.routes[mint]) return false;
  const failed = mineRoutes.failedAt[mint];
  return failed === undefined || now - failed >= RETRY_AFTER_MS;
}

const SAFE_TO_RETRY = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Sends requests for routed mines to their onion. When the onion can't be
 * reached the route is dropped; reads are retried over clearnet, other
 * requests fail as they would have (the caller's own retry then goes
 * clearnet), so nothing is ever sent twice behind its back.
 */
export function routedFetch(native: FetchLike): FetchLike {
  return async function (input: any, init?: any) {
    const isReq = typeof Request !== "undefined" && input instanceof Request;
    const original = isReq ? input.url : String(input);
    const { url, mint } = routeUrl(original);
    if (!mint) return native(input, init);
    const method = String(
      init?.method ?? (isReq ? input.method : "GET")
    ).toUpperCase();
    // A Request's body can only be read once: keep a copy for the retry.
    const retryInput =
      isReq && SAFE_TO_RETRY.has(method) ? input.clone() : input;
    const routed = isReq ? new Request(url, input) : url;
    try {
      return await native(routed, init);
    } catch (e: any) {
      if (e?.name === "AbortError") throw e;
      dropRoute(mint);
      if (!SAFE_TO_RETRY.has(method)) throw e;
      return native(retryInput, init);
    }
  } as FetchLike;
}

/** WebSocket that connects routed mines over their onion. */
export function routedWebSocket(Native: typeof WebSocket): typeof WebSocket {
  class RoutedWebSocket extends Native {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(routeUrl(String(url)).url, protocols);
    }
  }
  return RoutedWebSocket;
}

/**
 * The browser's own fetch (not the routed one) once routing is installed,
 * so a clearnet check really goes to the clearnet host.
 */
export function nativeFetch(win: any = globalThis): FetchLike {
  return (win.__hashuNativeFetch ?? win.fetch) as FetchLike;
}

/**
 * Patches fetch, XMLHttpRequest (axios) and WebSocket once, app-wide, and
 * returns the browser's own fetch for verifyRoute.
 */
export function installRouting(win: any = globalThis): FetchLike {
  const native: FetchLike = (win.__hashuNativeFetch ??=
    win.fetch.bind(win)) as FetchLike;
  if (win.__hashuRoutesInstalled) return native;
  win.__hashuRoutesInstalled = true;
  win.fetch = routedFetch(native);
  const XHR = win.XMLHttpRequest;
  if (XHR?.prototype?.open) {
    const open = XHR.prototype.open;
    XHR.prototype.open = function (method: string, url: any, ...rest: any[]) {
      return open.call(this, method, routeUrl(String(url)).url, ...rest);
    };
  }
  if (win.WebSocket) win.WebSocket = routedWebSocket(win.WebSocket);
  return native;
}
