import { isHashpoolMintInfo } from "src/js/hashpool";
import { UNIT_TIH } from "src/js/hashu";

/**
 * hashu.me: the Accounts tab sorts every Cashu mint the wallet knows into
 * one of three kinds. Mines are Hashu mines (they sell hash vouchers in
 * TiH), pools are Hashpool mints (they pay ehash for shares), and mints are
 * plain Cashu mints (sats or other units).
 */
export type AccountKind = "mines" | "pools" | "mints";

export const ACCOUNT_KINDS: readonly AccountKind[] = [
  "mines",
  "pools",
  "mints",
];

export function isAccountKind(kind: unknown): kind is AccountKind {
  return ACCOUNT_KINDS.includes(kind as AccountKind);
}

/** The kind of a mint from its NUT-06 info and, when known, its keysets. */
export function accountKind(
  info: any,
  keysets: { unit?: string }[] = []
): AccountKind {
  if (isHashpoolMintInfo(info)) return "pools";
  if (keysets.some((k) => k?.unit === UNIT_TIH)) return "mines";
  const methods = info?.nuts?.[4]?.methods;
  if (
    Array.isArray(methods) &&
    methods.some((m: any) => m?.unit === UNIT_TIH)
  ) {
    return "mines";
  }
  return "mints";
}

/** The kind of a wallet mint (info plus keysets). */
export function mintAccountKind(mint: {
  info?: any;
  keysets?: { unit?: string }[];
}): AccountKind {
  return accountKind(mint?.info, mint?.keysets ?? []);
}
