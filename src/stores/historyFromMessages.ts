// hashu.me: add back "Received" history rows for hashes a mine sent us in
// chat that history has no row for (e.g. after the browser cleared IndexedDB
// and the vouchers came back by seed restore). A row is added only when the
// mine reports every proof of that payment spent, i.e. claimed.
import { checkPayments } from "src/js/message-claims";
import {
  messageReceipts,
  missingReceipts,
  receiptRow,
} from "src/js/history-from-messages";
import { useMintMessagesStore } from "src/stores/mintMessages";
import { useTokensStore } from "src/stores/tokens";

/** Returns how many rows were added. */
export async function rebuildHistoryFromMessages(): Promise<number> {
  const tokens = useTokensStore();
  const missing = missingReceipts(
    messageReceipts(useMintMessagesStore().conversations),
    tokens.historyTokens
  );
  let added = 0;
  // One NUT-07 request per mine; spent payments are also remembered so the
  // chat shows them claimed.
  const payments = missing.map((r) => ({ mint: r.mint, secrets: r.secrets }));
  const states = await checkPayments(payments);
  for (const [i, r] of missing.entries()) {
    // Unclaimed, or mine unknown or offline: try again next time.
    if (states.get(payments[i]) !== "spent") continue;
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
