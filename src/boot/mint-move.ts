import { boot } from "quasar/wrappers";
import { cashuDb } from "src/stores/dexie";
import { useMintsStore } from "src/stores/mints";
import { useUiStore } from "src/stores/ui";
import { useReceiveTokensStore } from "src/stores/receiveTokensStore";
import { notifySuccess } from "src/js/notify";
import { i18n } from "src/boot/i18n";
import {
  applyPendingMintMoves,
  normalizeMintUrl,
  nostrKey,
  pendingMintMoves,
  RECEIVE_AFTER_MOVE_KEY,
  type MintMove,
} from "src/js/mint-move";
import { isOnionUrl } from "src/js/mine-routes";

/** Set once this tab reloaded for a move, so it never reloads in a loop. */
export const MOVE_RELOADED_KEY = "hashu.mintMoves.reloaded";

const host = (url: string) => url.replace(/^https?:\/\//, "");

/** Tell the person which saved mines just moved. */
export function noticeApplied(applied: MintMove[]) {
  // Saved by its onion: same mine, now under the name its tokens use.
  for (const m of applied.filter((x) => !isOnionUrl(x.from))) {
    void notifySuccess(
      i18n.global.t("wallet.mint.notifications.moved_done", {
        from: host(m.from),
        to: host(m.to),
      }) as string
    );
  }
}

/** Whether the wallet's lock is free now or within `ms`. */
export function lockReleased(
  ui: { globalMutexLock: boolean },
  ms: number,
  stepMs = 250
): Promise<boolean> {
  return new Promise((resolve) => {
    const started = Date.now();
    const tick = () => {
      if (!ui.globalMutexLock) return resolve(true);
      if (Date.now() - started >= ms) return resolve(false);
      setTimeout(tick, stepMs);
    };
    tick();
  });
}

/**
 * At start: ask every saved mine that names a Nostr key (the anchor a move
 * is checked against) for its info, and check any that lists another
 * address first (src/js/mint-move.ts). A checked move is applied by
 * reloading, once per tab, as soon as no wallet operation holds the lock;
 * if one holds it past `waitMs`, it waits for the next start, with a
 * notice. Returns the moves found.
 */
export async function checkSavedMines(
  store?: any,
  fetcher: typeof fetch = fetch,
  reload: () => void = () => location.reload(),
  waitMs = 120_000
): Promise<MintMove[]> {
  const mints = useMintsStore(store);
  for (const m of [...mints.mints]) {
    const onion = isOnionUrl(m.url);
    if (!onion && (!m.info?.pubkey || !nostrKey(m.info as any))) continue;
    let now: any;
    try {
      const res = await fetcher(`${normalizeMintUrl(m.url)}/v1/info`);
      if (!res.ok) continue;
      now = await res.json();
    } catch {
      continue;
    }
    await mints.checkMintMove(m.url, m.info, now, fetcher, false);
  }
  // Also a move the wallet's own info refresh checked meanwhile.
  const moved = pendingMintMoves();
  if (!moved.length) return moved;
  const ui = useUiStore(store);
  if (sessionStorage.getItem(MOVE_RELOADED_KEY)) return moved;
  // A wallet operation holds the lock: reload once it lets go.
  if (await lockReleased(ui, waitMs)) {
    sessionStorage.setItem(MOVE_RELOADED_KEY, "1");
    reload();
  } else {
    for (const m of moved.filter((x) => !isOnionUrl(x.from))) {
      void notifySuccess(
        i18n.global.t("wallet.mint.notifications.moved", {
          from: host(m.from),
          to: host(m.to),
        }) as string
      );
    }
  }
  return moved;
}

/** Reopen a token whose receive was interrupted by a move. */
export function reopenReceive(store?: any) {
  const t = sessionStorage.getItem(RECEIVE_AFTER_MOVE_KEY);
  if (!t) return false;
  sessionStorage.removeItem(RECEIVE_AFTER_MOVE_KEY);
  const r = useReceiveTokensStore(store);
  r.receiveData.tokensBase64 = t;
  r.showReceiveTokens = true;
  return true;
}

/**
 * hashu.me: a saved mine that moved to a new address is moved here, first
 * thing at start, before any store reads the URLs it rewrites; then every
 * saved mine is checked for a move (applied by a reload).
 */
export default boot(async ({ store }) => {
  try {
    const applied = await applyPendingMintMoves(localStorage, cashuDb);
    for (const m of applied) console.log(`[mint-move] ${m.from} -> ${m.to}`);
    if (applied.length) setTimeout(() => noticeApplied(applied), 1500);
    if (applied.length) setTimeout(() => reopenReceive(store), 1500);
  } catch (e) {
    console.warn("[mint-move] not applied", e);
  }
  void checkSavedMines(store).catch((e) =>
    console.warn("[mint-move] startup check failed", e)
  );
});
