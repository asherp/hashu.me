// hashu.me: the Restore action of the Nostr history backup, shared by
// Settings > Backup & Restore and the lost-data banner.
import { useHistoryBackupStore } from "src/stores/historyBackup";
import { notify, notifyError, notifySuccess } from "src/js/notify";

type T = (key: string, values?: Record<string, unknown>) => string;

/**
 * Restore History and settings from the relays and say how it went.
 * Reloads when settings changed. Returns rows added, null if nothing was
 * restored.
 */
export async function restoreHistoryFromNostr(
  t: T,
  reload: () => void = () => window.location.reload()
): Promise<number | null> {
  try {
    const done = await useHistoryBackupStore().restore();
    if (!done) {
      notify(t("none"));
      return null;
    }
    notifySuccess(t("restored", { n: done.history }));
    if (done.settings > 0) reload();
    return done.history;
  } catch (err: any) {
    notifyError(String(err?.message ?? err));
    return null;
  }
}
