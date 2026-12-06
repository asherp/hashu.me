// hashu.me: add back "Received" history rows for hashes a mine sent us in
// chat that history has no row for (e.g. after the browser cleared IndexedDB
// and the vouchers came back by seed restore). A row is added only when the
// mine reports every proof of that payment spent, i.e. claimed.
import token from "src/js/token";
import {
  messageReceipts,
  missingReceipts,
  receiptRow,
} from "src/js/history-from-messages";
import { useMintMessagesStore } from "src/stores/mintMessages";
import { useTokensStore } from "src/stores/tokens";
import { useWalletStore } from "src/stores/wallet";

/** Returns how many rows were added. */
export async function rebuildHistoryFromMessages(): Promise<number> {
  const tokens = useTokensStore();
  const missing = missingReceipts(
    messageReceipts(useMintMessagesStore().conversations),
    tokens.historyTokens
  );
  let added = 0;
  for (const r of missing) {
    try {
      const decoded = await token.decodeFull(r.token);
      if (!decoded?.proofs?.length) continue;
      const wallet = await useWalletStore().mintWallet(r.mint, r.unit);
      const { spent } = await wallet.groupProofsByState(decoded.proofs);
      if (spent.length !== decoded.proofs.length) continue;
    } catch (e) {
      // Mine unknown or offline: try again next time.
      console.warn("history from messages: could not check", r.id, e);
      continue;
    }
    // A live receive may have landed while we asked the mine.
    if (tokens.historyTokens.some((h) => h.id === r.id)) continue;
    const row = receiptRow(r);
    tokens.historyTokens.push(row);
    tokens.historyTokens.sort((a, b) => a.date.localeCompare(b.date));
    tokens.persistHistoryToken(row);
    added++;
  }
  return added;
}
