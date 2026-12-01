import { expect, type APIRequestContext, type Page } from "@playwright/test";

/** A Hashu mine (the `hashu` image from asherp/hashu) with fake Lightning,
 * a fixed price of 600 msat/PiH and rented capacity to sell. */
export const HASHU_URL = process.env.E2E_HASHU_URL ?? "http://127.0.0.1:8088";
/** Its operator API (control port, loopback, no login). */
export const HASHU_CONTROL_URL =
  process.env.E2E_HASHU_CONTROL_URL ?? "http://127.0.0.1:3334";

export const MSAT_PER_PIH = 600;

type Info = { msat_per_pih: number; delivery: { rigs: number } };

/** Wait for the mine to serve and its rig to come online (the stack's
 * containers start in seconds; the rig's first shares take a few more). */
export async function mineReady(request: APIRequestContext) {
  await expect
    .poll(
      async () => {
        const r = await request
          .get(`${HASHU_URL}/checkout/api/info`)
          .catch(() => null);
        if (!r?.ok()) return 0;
        return ((await r.json()) as Info).delivery.rigs;
      },
      { timeout: 60_000 }
    )
    .toBeGreaterThan(0);
}

/** Give the mine hashrate to sell: a rental, as the operator adds one. */
export async function rentCapacity(request: APIRequestContext, ths = 100) {
  const r = await request.post(`${HASHU_CONTROL_URL}/api/capacity`, {
    data: { rentals: [{ ths, hours: 24 }] },
  });
  expect(r.ok(), await r.text()).toBeTruthy();
}

type Redemption = { id: string; worker_name: string; state?: string };

/** Open redemptions, as the operator's control API lists them. */
export async function redemptions(request: APIRequestContext) {
  const r = await request.get(`${HASHU_CONTROL_URL}/status`);
  expect(r.ok()).toBeTruthy();
  return ((await r.json()).redemptions ?? []) as Redemption[];
}

/** End a redemption as delivered so far (nothing, in a test): the mine
 * charges only what was delivered, so the wallet's change is the rest. */
export async function settle(request: APIRequestContext, id: string) {
  const r = await request.post(`${HASHU_CONTROL_URL}/redemptions/${id}/settle`);
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as { spent_tih: number; change_tih: number };
}

/** The mine tests the redeemer's pool by dialing it. Tests have no public
 * pool to dial, so the answer is the mine's for an encrypted pool that
 * took the worker. Everything else about the redemption is real. */
export async function passPoolCheck(page: Page) {
  await page.route(`${HASHU_URL}/checkout/api/pool-check`, (route) =>
    route.fulfill({
      json: { ok: true, transport: "tls", encrypted: true, refused: false },
    })
  );
}
