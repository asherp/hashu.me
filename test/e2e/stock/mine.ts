import { expect, type APIRequestContext } from "@playwright/test";
import { OutputData, getEncodedToken, type Proof } from "@cashu/cashu-ts";
import { HASHU_CONTROL_URL, HASHU_URL } from "../fixtures/hashu";

/** The mine's chain tip (test/e2e/hashu/chain-tip.mjs). */
export const CHAIN_TIP_URL =
  process.env.E2E_CHAIN_TIP_URL ?? "http://127.0.0.1:3350";

const UNIT = "tih";

/** JSON with cashu-ts Amount objects as plain integers (Amount.toJSON
 * writes strings, which the mine refuses). */
function wire(value: unknown) {
  return JSON.stringify(value, function (this: Record<string, unknown>, k, v) {
    const raw = this[k] as { toNumber?: () => number } | undefined;
    return raw && typeof raw === "object" && typeof raw.toNumber === "function"
      ? raw.toNumber()
      : v;
  });
}

async function call(request: APIRequestContext, path: string, body?: unknown) {
  const r = body
    ? await request.post(`${HASHU_URL}${path}`, {
        data: wire(body),
        headers: { "content-type": "application/json" },
      })
    : await request.get(`${HASHU_URL}${path}`);
  expect(r.ok(), `${path}: ${await r.text()}`).toBeTruthy();
  return r.json();
}

type Keyset = { id: string; unit: string; keys: Record<string, string> };

async function paid(request: APIRequestContext, quote: string) {
  await expect
    .poll(
      async () => (await call(request, `/v1/mint/quote/bolt11/${quote}`)).state,
      {
        timeout: 20_000,
      }
    )
    .toBe("PAID");
}

function token(keyset: Keyset, outputs: OutputData[], signatures: unknown[]) {
  const proofs = signatures.map((s, i) =>
    outputs[i].toProof(s as never, keyset)
  ) as Proof[];
  return getEncodedToken({ mint: HASHU_URL, unit: UNIT, proofs });
}

/** A token of `amount` TiH dated to the current epoch, as another wallet
 * (ours, say) would send one. */
export async function currentToken(request: APIRequestContext, amount: number) {
  const { keysets } = await call(request, "/v1/keys");
  const keyset = (keysets as Keyset[]).find((k) => k.unit === UNIT)!;
  const q = await call(request, "/v1/mint/quote/bolt11", {
    amount,
    unit: UNIT,
  });
  await paid(request, q.quote);
  const outputs = OutputData.createRandomData(amount, keyset);
  const res = await call(request, "/v1/mint/bolt11", {
    quote: q.quote,
    outputs: outputs.map((o) => o.blindedMessage),
  });
  return token(keyset, outputs, res.signatures);
}

/** A token of `amount` TiH dated to a future `epoch`, bought over the
 * mine's future-epoch rail (GET /v1/hashu/epochs lists what's for sale). */
export async function futureToken(
  request: APIRequestContext,
  epoch: number,
  amount: number
) {
  const q = await call(request, `/v1/hashu/epochs/${epoch}/mint/quote/bolt11`, {
    amount,
    unit: UNIT,
  });
  await paid(request, q.quote);
  const { keysets } = await call(request, `/v1/hashu/epochs/${epoch}/keys`);
  const keyset = (keysets?.[0] ?? keysets) as Keyset;
  const outputs = OutputData.createRandomData(amount, keyset);
  const res = await call(request, `/v1/hashu/epochs/mint/${q.quote}`, {
    outputs: outputs.map((o) => o.blindedMessage),
  });
  return token(keyset, outputs, res.signatures);
}

type Epochs = {
  epoch: number;
  epochs: {
    epoch: number;
    start_height: number;
    end_height: number;
    free_tih: number;
  }[];
};

export const epochs = (request: APIRequestContext) =>
  call(request, "/v1/hashu/epochs") as Promise<Epochs>;

/** Move the chain to the start of `epoch` and wait for the mine to rotate
 * its keyset (it reads the tip once a minute). */
export async function rotateTo(request: APIRequestContext, epoch: number) {
  const r = await request.post(`${CHAIN_TIP_URL}/height`, {
    data: { height: epoch * 2016 },
  });
  expect(r.ok()).toBeTruthy();
  await expect
    .poll(async () => (await epochs(request)).epoch, {
      timeout: 4 * 60_000,
      intervals: [5_000],
    })
    .toBe(epoch);
}

/** Stock for the current epoch and the next ones: a long rental. */
export async function rentLong(request: APIRequestContext) {
  const r = await request.post(`${HASHU_CONTROL_URL}/api/capacity`, {
    data: { rentals: [{ ths: 100, hours: 24 * 30 }] },
  });
  expect(r.ok(), await r.text()).toBeTruthy();
}
