// hashu.me: rebuild "Received" history rows from hashes a mine sent over
// chat. History lives only in this device's IndexedDB; if the browser clears
// it, a seed restore brings the vouchers back but not the rows. The chat with
// a mine (kept in localStorage and on Nostr relays) still holds every NUT-18
// payment the mine sent, with its date, amount and memo. Each one the wallet
// actually claimed (the mine reports all its proofs spent) becomes a row
// again. Nothing is invented: amount, unit, mint and date come from the
// message, and a row is only added once its proofs are confirmed spent.
import { getEncodedToken } from "@cashu/cashu-ts";
import { date } from "quasar";
import { nut18Payload } from "src/js/message-tokens";
import token from "src/js/token";
import type { MintConversation } from "src/stores/mintMessages";
import type { HistoryToken } from "src/stores/tokens";

export type MessageReceipt = {
  /** Deterministic, so a rebuilt row is never added twice. */
  id: string;
  date: string;
  amount: number;
  unit: string;
  mint: string;
  token: string;
  secrets: string[];
};

export const messageRowId = (messageId: string) => `msg-${messageId}`;

/** Every hash payment a mine sent us in chat, oldest first. */
export function messageReceipts(
  conversations: Record<string, MintConversation>
): MessageReceipt[] {
  const out: MessageReceipt[] = [];
  for (const c of Object.values(conversations ?? {})) {
    for (const m of c?.messages ?? []) {
      if (m.outgoing) continue;
      const payload = nut18Payload(m.text);
      if (!payload) continue;
      const unit = payload.unit || "sat";
      let encoded: string;
      try {
        encoded = getEncodedToken({
          mint: payload.mint,
          unit,
          memo: payload.memo,
          proofs: payload.proofs,
        } as any);
      } catch {
        continue;
      }
      out.push({
        id: messageRowId(m.id),
        date: date.formatDate(
          new Date(m.created_at * 1000),
          "YYYY-MM-DD HH:mm:ss"
        ),
        amount: payload.proofs.reduce((a, p) => a + Number(p.amount || 0), 0),
        unit,
        mint: payload.mint,
        token: encoded,
        secrets: payload.proofs
          .map((p: any) => p.secret)
          .filter((s: unknown): s is string => typeof s === "string"),
      });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Proof secrets of every incoming token already in history. With
 * `paidOnly`, only rows the wallet actually received: a payment that came
 * in over chat gets a pending row before it is received, and stays pending
 * if receiving fails, so a pending row doesn't mean it was claimed.
 */
export function secretsInHistory(
  history: HistoryToken[],
  paidOnly = false
): Set<string> {
  const seen = new Set<string>();
  for (const h of history) {
    if (!h.token || !(h.amount > 0)) continue;
    if (paidOnly && h.status !== "paid") continue;
    try {
      for (const p of token.decodeMeta(h.token)?.proofs ?? [])
        if (p.secret) seen.add(p.secret);
    } catch {
      // not a token (e.g. a payment request row): nothing to match
    }
  }
  return seen;
}

/** Receipts with no history row yet: neither rebuilt nor received live. */
export function missingReceipts(
  receipts: MessageReceipt[],
  history: HistoryToken[]
): MessageReceipt[] {
  const ids = new Set(history.map((h) => h.id));
  const secrets = secretsInHistory(history);
  return receipts.filter(
    (r) =>
      r.secrets.length > 0 &&
      !ids.has(r.id) &&
      !r.secrets.some((s) => secrets.has(s))
  );
}

/** The history row for a receipt the wallet claimed. */
export function receiptRow(r: MessageReceipt): HistoryToken {
  return {
    id: r.id,
    status: "paid",
    amount: r.amount,
    date: r.date,
    paidDate: r.date,
    token: r.token,
    mint: r.mint,
    unit: r.unit,
  };
}
