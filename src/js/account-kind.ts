import { isHashpoolMintInfo } from "src/js/hashpool";
import { UNIT_TIH } from "src/js/hashu";

/**
 * hashu.me: the Accounts tab sorts every Cashu mint the wallet knows into
 * one of three kinds. Mines are Hashu mines (they sell hash vouchers in
 * TiH) and mints are every other Cashu mint (sats, other units, and
 * Hashpool's ehash mint). Pools holds no mints: it shows pool cards, one
 * per pool the wallet redeems to (Hashpool's is its stratum).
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
  if (isHashpoolMintInfo(info)) return "mints";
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

/**
 * The account a tab shows (and Send and Receive act on): on Mines or
 * Mints, the active account when it is of that kind, else the one last
 * selected there, else the first. "" when the active one already fits,
 * on Pools (no Cashu mint), or when the tab has no account.
 */
export function mintForTab(
  mints: { url: string; info?: any; keysets?: { unit?: string }[] }[],
  tab: string,
  activeUrl: string,
  remembered: Partial<Record<AccountKind, string>> = {}
): string {
  if (tab !== "mines" && tab !== "mints") return "";
  const ofKind = (mints ?? []).filter((m) => mintAccountKind(m) === tab);
  if (ofKind.some((m) => m.url === activeUrl)) return "";
  const last = ofKind.find((m) => m.url === remembered[tab]);
  return (last ?? ofKind[0])?.url ?? "";
}
