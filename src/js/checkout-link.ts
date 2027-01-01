/**
 * hashu.me: a mine's website sends buyers here to check out in the
 * wallet: /checkout?mint=<mine url>&amount=<TiH>. The wallet buys the
 * hashes itself, so they never live on the website.
 */
export type CheckoutLink = { mintUrl: string; amount: number | null };

/** The mine and amount of a checkout link, or null if it names no mine. */
export function parseCheckoutLink(
  query: Record<string, unknown>
): CheckoutLink | null {
  const raw = first(query.mint);
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  const mintUrl = url.href.replace(/\/+$/, "");
  const n = Number(first(query.amount));
  const amount = Number.isSafeInteger(n) && n > 0 ? n : null;
  return { mintUrl, amount };
}

/** The mine's host, which names it on the checkout page. */
export function checkoutHost(mintUrl: string): string {
  try {
    return new URL(mintUrl).host;
  } catch {
    return mintUrl;
  }
}

/** The amount to open the buy screen with: ?buy=<TiH> on the wallet page. */
export function buyAmountFromQuery(
  query: Record<string, unknown>
): number | null {
  const n = Number(first(query.buy));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function first(v: unknown): string {
  if (Array.isArray(v)) v = v[0];
  return typeof v === "string" ? v.trim() : "";
}
