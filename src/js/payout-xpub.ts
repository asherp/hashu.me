import { HDKey } from "@scure/bip32";
import { bech32 } from "bech32";
import { createBase58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha256";
import { ripemd160 } from "@noble/hashes/ripemd160";
import { concatBytes } from "@noble/hashes/utils";

/**
 * Pool payout addresses from the user's own extended public key.
 *
 * Pools that pay to a BTC address (OCEAN, public-pool, solo.ckpool,
 * Rigly Block Party) get a fresh receive address each, derived from an
 * xpub/ypub/zpub (or tpub/upub/vpub on testnet) the user pastes from
 * their own Bitcoin wallet. Watch-only: the wallet never sees a private
 * key, so it can't move those sats. Addresses come from the receive
 * chain `<key>/0/i`, the branch every wallet scans, so payouts show up in
 * the user's own wallet with no extra setup.
 */

export type AddressType = "p2wpkh" | "p2sh-p2wpkh" | "p2pkh";
export type BtcNetwork = "mainnet" | "testnet";

export const ADDRESS_TYPES: readonly AddressType[] = [
  "p2wpkh",
  "p2sh-p2wpkh",
  "p2pkh",
];

type Prefix = {
  version: number;
  network: BtcNetwork;
  /** The script type the prefix names; plain xpub/tpub name none. */
  type: AddressType | null;
};

/** SLIP-132 version bytes for single-key extended public keys. */
const PREFIXES: Record<string, Prefix> = {
  xpub: { version: 0x0488b21e, network: "mainnet", type: null },
  ypub: { version: 0x049d7cb2, network: "mainnet", type: "p2sh-p2wpkh" },
  zpub: { version: 0x04b24746, network: "mainnet", type: "p2wpkh" },
  tpub: { version: 0x043587cf, network: "testnet", type: null },
  upub: { version: 0x044a5262, network: "testnet", type: "p2sh-p2wpkh" },
  vpub: { version: 0x045f1cf6, network: "testnet", type: "p2wpkh" },
};

const PRIVATE_PREFIXES = ["xprv", "yprv", "zprv", "tprv", "uprv", "vprv"];

export type XpubError = "empty" | "private" | "multisig" | "prefix" | "invalid";

export type ParsedXpub = {
  /** The key as pasted, trimmed. */
  key: string;
  network: BtcNetwork;
  /** Script type from the prefix, else null (plain xpub/tpub). */
  impliedType: AddressType | null;
  /** First 4 bytes of hash160 of the key, hex: names the key without
   * showing it. */
  id: string;
  hd: HDKey;
};

function hash160(data: Uint8Array): Uint8Array {
  return ripemd160(sha256(data));
}

function hex(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

const b58c = createBase58check(sha256);

/** Parses a pasted extended public key, or returns why it won't do. */
export function parseXpub(input: string): ParsedXpub | XpubError {
  const key = (input ?? "").trim();
  if (!key) return "empty";
  const prefix = key.slice(0, 4);
  if (PRIVATE_PREFIXES.includes(prefix)) return "private";
  if (
    prefix === "Ypub" ||
    prefix === "Zpub" ||
    prefix === "Upub" ||
    prefix === "Vpub"
  ) {
    return "multisig";
  }
  const p = PREFIXES[prefix];
  if (!p) return "prefix";
  let hd: HDKey;
  try {
    hd = HDKey.fromExtendedKey(key, { private: 0, public: p.version });
  } catch {
    return "invalid";
  }
  if (!hd.publicKey || hd.privateKey) return "invalid";
  return {
    key,
    network: p.network,
    impliedType: p.type,
    id: hex(hash160(hd.publicKey).slice(0, 4)),
    hd,
  };
}

/** The address type to use: the prefix's own, else the chosen one. */
export function addressTypeFor(
  parsed: ParsedXpub,
  chosen: AddressType = "p2wpkh"
): AddressType {
  return parsed.impliedType ?? chosen;
}

/** Encodes a compressed public key as an address of the given type. */
export function pubkeyToAddress(
  pubkey: Uint8Array,
  type: AddressType,
  network: BtcNetwork
): string {
  const h = hash160(pubkey);
  const main = network === "mainnet";
  if (type === "p2wpkh") {
    return bech32.encode(main ? "bc" : "tb", [0, ...bech32.toWords(h)]);
  }
  if (type === "p2sh-p2wpkh") {
    const redeem = concatBytes(new Uint8Array([0x00, 0x14]), h);
    return b58c.encode(
      concatBytes(new Uint8Array([main ? 0x05 : 0xc4]), hash160(redeem))
    );
  }
  return b58c.encode(concatBytes(new Uint8Array([main ? 0x00 : 0x6f]), h));
}

/** The receive address at `<key>/0/index`. */
export function deriveAddress(
  parsed: ParsedXpub,
  index: number,
  type: AddressType = "p2wpkh"
): string {
  if (!Number.isSafeInteger(index) || index < 0 || index >= 2 ** 31) {
    throw new Error(`bad address index ${index}`);
  }
  const child = parsed.hd.deriveChild(0).deriveChild(index);
  return pubkeyToAddress(
    child.publicKey as Uint8Array,
    addressTypeFor(parsed, type),
    parsed.network
  );
}

/**
 * Wallets stop looking after this many unused addresses in a row (the
 * BIP-44 gap limit). Payouts to addresses past it don't show up in the
 * user's wallet until they raise its gap limit.
 */
export const GAP_LIMIT = 20;

/**
 * The pool a payout address is for. Pool setup (preset ids) and pool
 * cards (providers) name the same pools differently; both map here, so
 * a pool gets one address wherever it is set up.
 */
export function payoutPoolKey(poolIdOrProvider: string): string | null {
  switch (poolIdOrProvider) {
    case "ocean":
      return "ocean";
    case "public-pool":
      return "public-pool";
    case "ckpool-solo":
      return "ckpool-solo";
    case "rigly":
    case "rigly-block-party":
      return "rigly-block-party";
    default:
      return null;
  }
}
