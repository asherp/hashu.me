/**
 * Ehash sweeps: a redemption to Hashpool mined to the Hashu mine's own key
 * there, the ehash passed on to this wallet.
 *
 * Hashpool pays nothing for a new key's first minutes. Mined to the mine's
 * one key, that is paid once for everyone. The wallet puts a per-redemption
 * secret in the melt request (`ehash_sweep`); the mine swaps this wallet's
 * part of its ehash into outputs that secret rebuilds, locked (NUT-11) to
 * this wallet's key. The wallet rebuilds them here, fetches their
 * signatures from Hashpool (NUT-09 restore) and swaps them into its own
 * ehash. The mine never holds them.
 *
 * Output `n` (must match the mine's hashu-mint/src/hashpool.rs byte for
 * byte; both check the same vector):
 * - nonce = hex SHA-256(TAG "nonce" seed be32(n))
 * - secret = `["P2PK",{"nonce":"<nonce>","data":"<holder pubkey>"}]`
 * - r = SHA-256(TAG "r" seed be32(n)) as a scalar
 */
import { blindMessage, OutputData } from "@cashu/cashu-ts";
import { hmac } from "@noble/hashes/hmac";
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";

export const SWEEP_TAG = "hashu/ehash-sweep/v1/";

/** Outputs one restore request asks about. */
export const RESTORE_BATCH = 100;

/** `ehash_sweep` in a melt request. */
export type SweepRequest = { mint: string; secret: string };

/** What the mine reports of a redemption's sweep. */
export type SweepProgress = {
  mint: string;
  holder: string;
  outputs: number;
  owed_tih: number | null;
  paid_tih: number;
  short_tih: number | null;
  state: "open" | "done" | "short";
};

/** The redemption's sweep secret: HMAC-SHA256 of its nonce under the seed. */
export function sweepSecretFor(seed: Uint8Array, nonce: string): string {
  return bytesToHex(
    hmac(sha256, seed, new TextEncoder().encode(`hashu-sweep:${nonce}`))
  );
}

function digest(seed: Uint8Array, what: string, counter: number): Uint8Array {
  const tag = new TextEncoder().encode(SWEEP_TAG + what);
  const c = new Uint8Array(4);
  new DataView(c.buffer).setUint32(0, counter >>> 0, false);
  const all = new Uint8Array(tag.length + seed.length + 4);
  all.set(tag, 0);
  all.set(seed, tag.length);
  all.set(c, tag.length + seed.length);
  return sha256(all);
}

/** Sweep output `counter`'s secret, blinding factor and blinded point. */
export function sweepOutput(
  secretHex: string,
  holder: string,
  counter: number
): { secret: string; r: bigint; B_: string } {
  const seed = hexToBytes(secretHex);
  const nonce = bytesToHex(digest(seed, "nonce", counter));
  const secret = `["P2PK",{"nonce":"${nonce}","data":"${holder}"}]`;
  const r = BigInt("0x" + bytesToHex(digest(seed, "r", counter)));
  const b = blindMessage(new TextEncoder().encode(secret), r);
  return { secret, r, B_: b.B_.toHex(true) };
}

const join = (base: string, path: string) => base.replace(/\/+$/, "") + path;

/**
 * Fetch sweep outputs `from..to` from the pool and unblind them: proofs
 * locked to `holder`, each with its unit. An output the pool hasn't signed
 * is left out.
 */
export async function restoreSwept(
  mintUrl: string,
  secretHex: string,
  holder: string,
  from: number,
  to: number,
  f: typeof fetch = fetch
): Promise<{ unit: string; proof: any }[]> {
  if (to <= from) return [];
  const ks = await (await f(join(mintUrl, "/v1/keysets"))).json();
  const anyId = ks?.keysets?.[0]?.id;
  if (typeof anyId !== "string") throw new Error("pool lists no keysets");
  const units: Record<string, string> = {};
  for (const k of ks?.keysets ?? []) if (k?.id) units[k.id] = k.unit;
  const keys: Record<string, any> = {};
  const keysOf = async (id: string) => {
    if (!keys[id]) {
      const v = await (await f(join(mintUrl, `/v1/keys/${id}`))).json();
      const k = (v?.keysets ?? []).find((x: any) => x?.id === id);
      if (!k) throw new Error(`pool sent no keys for ${id}`);
      keys[id] = k;
    }
    return keys[id];
  };
  const proofs: { unit: string; proof: any }[] = [];
  for (let start = from; start < to; start += RESTORE_BATCH) {
    const end = Math.min(to, start + RESTORE_BATCH);
    const outs = [];
    for (let n = start; n < end; n++)
      outs.push(sweepOutput(secretHex, holder, n));
    const res = await f(join(mintUrl, "/v1/restore"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        // The pool finds signatures by B_ alone.
        outputs: outs.map((o) => ({ amount: 1, id: anyId, B_: o.B_ })),
      }),
    });
    if (!res.ok) throw new Error(`restore: HTTP ${res.status}`);
    const body = await res.json();
    const got: any[] = body?.outputs ?? [];
    const sigs: any[] = body?.signatures ?? [];
    for (let i = 0; i < got.length && i < sigs.length; i++) {
      const o = outs.find((x) => x.B_ === got[i]?.B_);
      const s = sigs[i];
      if (!o || !s) continue;
      const k = await keysOf(s.id);
      const data = new OutputData(
        { amount: s.amount, id: s.id, B_: o.B_ } as any,
        o.r,
        new TextEncoder().encode(o.secret)
      );
      proofs.push({
        unit: units[s.id] ?? k.unit ?? "",
        proof: data.toProof(s, k),
      });
    }
  }
  return proofs;
}

/** The redemption progress's `ehash_sweep`, if it has a usable one. */
export function sweepOf(progress: any): SweepProgress | null {
  const s = progress?.ehash_sweep;
  if (!s || typeof s !== "object") return null;
  const outputs = Number(s.outputs);
  if (!Number.isSafeInteger(outputs) || outputs < 0) return null;
  return { ...s, outputs } as SweepProgress;
}

/** Whether `pool` (an ehash pool's mint) is among a mine's `listed` sweeps. */
export function sweptAt(listed: string[] | undefined, pool: string): boolean {
  const norm = (u: string) => u.trim().replace(/\/+$/, "").toLowerCase();
  return (listed ?? []).some((m) => norm(m) === norm(pool));
}
