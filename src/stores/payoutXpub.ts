import { defineStore } from "pinia";
import { useLocalStorage } from "@vueuse/core";
import {
  type AddressType,
  type ParsedXpub,
  type XpubError,
  ADDRESS_TYPES,
  addressTypeFor,
  deriveAddress,
  parseXpub,
  payoutPoolKey,
} from "src/js/payout-xpub";

export type PayoutAddress = {
  /** Pool key (see payoutPoolKey). */
  pool: string;
  index: number;
  address: string;
};

/**
 * hashu.me: the user's watch-only payout key and which receive index
 * each address-paid pool got (see src/js/payout-xpub.ts). Indexes are
 * kept per key, so pasting a different key starts fresh and pasting the
 * old one back gives the same addresses again.
 */
export const usePayoutXpubStore = defineStore("payoutXpub", {
  state: () => ({
    xpub: useLocalStorage<string>("hashu.payoutXpub", ""),
    addressType: useLocalStorage<AddressType>("hashu.payoutXpubType", "p2wpkh"),
    /** key id -> pool key -> receive index. */
    indexes: useLocalStorage<Record<string, Record<string, number>>>(
      "hashu.payoutXpubIndexes",
      {}
    ),
    /** key id -> more receive indexes handed out for new payout
     * addresses (pool card > Add worker), beyond each pool's own. */
    extra: useLocalStorage<Record<string, { pool: string; index: number }[]>>(
      "hashu.payoutXpubExtra",
      {}
    ),
  }),
  getters: {
    parsed(): ParsedXpub | null {
      const p = parseXpub(this.xpub);
      return typeof p === "string" ? null : p;
    },
    /** Why the saved key won't do, or "" (also "" when none is set). */
    error(): XpubError | "" {
      const p = parseXpub(this.xpub);
      return typeof p === "string" && p !== "empty" ? p : "";
    },
    /** The address type in use: the prefix's own, else the chosen one. */
    effectiveType(): AddressType {
      const t = ADDRESS_TYPES.includes(this.addressType)
        ? this.addressType
        : "p2wpkh";
      return this.parsed ? addressTypeFor(this.parsed, t) : t;
    },
    /** Addresses handed out so far for the current key, by index. */
    addresses(): PayoutAddress[] {
      const p = this.parsed;
      if (!p) return [];
      const map = this.indexes[p.id] ?? {};
      return [
        ...Object.entries(map),
        ...(this.extra[p.id] ?? []).map((e) => [e.pool, e.index] as const),
      ]
        .map(([pool, index]) => ({
          pool,
          index,
          address: deriveAddress(p, index, this.effectiveType),
        }))
        .sort((a, b) => a.index - b.index);
    },
  },
  actions: {
    /** The next receive index no pool or card has had, for the current
     * key (-1 without one). */
    nextIndex(): number {
      const p = this.parsed;
      if (!p) return -1;
      const used = [
        ...Object.values(this.indexes[p.id] ?? {}),
        ...(this.extra[p.id] ?? []).map((e) => e.index),
      ];
      return used.length ? Math.max(...used) + 1 : 0;
    },
    /** A payout address no pool or card has had yet, for a new worker
     * at an address-paid pool. Nothing is handed out until it is claimed
     * (claimNewAddress). Null without a key, or for other pools. */
    peekNewAddress(poolIdOrProvider: string): string | null {
      const p = this.parsed;
      if (!p || !payoutPoolKey(poolIdOrProvider)) return null;
      return deriveAddress(p, this.nextIndex(), this.effectiveType);
    },
    /** Hands out the address peekNewAddress gave, once the worker using
     * it is saved: it becomes the pool's own when the pool has none yet.
     * False when the address isn't that next one (typed by hand). */
    claimNewAddress(poolIdOrProvider: string, address: string): boolean {
      const p = this.parsed;
      const pool = payoutPoolKey(poolIdOrProvider);
      if (!p || !pool) return false;
      const next = this.nextIndex();
      if (deriveAddress(p, next, this.effectiveType) !== (address ?? "").trim())
        return false;
      const map = this.indexes[p.id] ?? {};
      if (map[pool] == null) {
        this.indexes = { ...this.indexes, [p.id]: { ...map, [pool]: next } };
      } else {
        this.extra = {
          ...this.extra,
          [p.id]: [...(this.extra[p.id] ?? []), { pool, index: next }],
        };
      }
      return true;
    },
    /** Saves a key; returns an error and saves nothing if it won't do.
     * An empty string clears it. */
    setXpub(input: string): XpubError | null {
      const v = (input ?? "").trim();
      if (!v) {
        this.xpub = "";
        return null;
      }
      const p = parseXpub(v);
      if (typeof p === "string") return p;
      this.xpub = p.key;
      return null;
    },
    /** The index a pool already has, without handing one out. */
    indexFor(poolIdOrProvider: string): number | null {
      const p = this.parsed;
      const pool = payoutPoolKey(poolIdOrProvider);
      if (!p || !pool) return null;
      return this.indexes[p.id]?.[pool] ?? null;
    },
    /**
     * The payout address for a pool, handing out the next unused index
     * the first time. Null without a key, or for a pool that isn't paid
     * to an address.
     */
    addressFor(poolIdOrProvider: string): string | null {
      const p = this.parsed;
      const pool = payoutPoolKey(poolIdOrProvider);
      if (!p || !pool) return null;
      const map = { ...(this.indexes[p.id] ?? {}) };
      if (map[pool] == null) {
        map[pool] = this.nextIndex();
        this.indexes = { ...this.indexes, [p.id]: map };
      }
      return deriveAddress(p, map[pool], this.effectiveType);
    },
    /** Whether an address is one this key handed out to any pool, in any
     * address type (so switching type can replace the old one). */
    ownsAddress(address: string): boolean {
      const p = this.parsed;
      const a = (address ?? "").trim();
      if (!p || !a) return false;
      return [
        ...Object.values(this.indexes[p.id] ?? {}),
        ...(this.extra[p.id] ?? []).map((e) => e.index),
      ].some((i) => ADDRESS_TYPES.some((t) => deriveAddress(p, i, t) === a));
    },
    /** Whether an address is one this key handed out to that pool. */
    isDerived(poolIdOrProvider: string, address: string): boolean {
      const i = this.indexFor(poolIdOrProvider);
      if (i == null || !this.parsed) return false;
      return (
        deriveAddress(this.parsed, i, this.effectiveType) === address.trim()
      );
    },
  },
});
