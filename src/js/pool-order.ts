/**
 * hashu.me: the order of the pool cards under Accounts > Pools is where
 * redemptions go, and only a card's up arrow changes it (a tap just selects a
 * card). The top card is the pool Redeem to pool sends to
 * ("Primary"); the next MAX_FALLBACK_POOLS cards are its backups,
 * in order. The settings (hashuPool* + hashuFallbackPools) stay the one
 * record: the cards are shown in the order the settings give, and moving
 * a card writes the settings.
 */
import {
  MAX_FALLBACK_POOLS,
  type SavedPool,
  resolvePoolUrl,
} from "src/js/hashu-redeem";
import {
  type HashpoolStratum,
  type PoolChoice,
  type PoolSetting,
  type WorkerUse,
  addedPassword,
  poolChoiceFor,
  poolHost,
  sameWorker,
} from "src/js/pool-accounts";

/** A pool and worker a card covers (what its redemptions sent to). */
export type CardWorker = { poolUrl: string; workerName: string };

/** What the order needs to know about one card. */
export type OrderCard = {
  key: string;
  workers: CardWorker[];
  /** The pool and worker the card stands for when it moves up; null
   * when the card doesn't know a worker name yet (e.g. Braiins). */
  choice: PoolChoice | null;
};

const savedUrl = (p: { poolId: string; poolUrl?: string }) =>
  resolvePoolUrl(p.poolId, p.poolUrl ?? "");

function covers(card: OrderCard, url: string, worker: string): boolean {
  const host = poolHost(url);
  if (!host || !(worker ?? "").trim()) return false;
  const same = (w: CardWorker) =>
    poolHost(w.poolUrl) === host && sameWorker(w.workerName, worker);
  if (card.workers.some(same)) return true;
  const c = card.choice;
  return (
    !!c &&
    poolHost(resolvePoolUrl(c.poolId, c.poolUrl)) === host &&
    sameWorker(c.workerName, worker)
  );
}

/** The settings' main pool as a saved entry. */
function mainEntry(s: PoolSetting): SavedPool {
  return {
    poolId: s.hashuPoolId,
    poolUrl: s.hashuPoolUrl ?? "",
    workerName: s.hashuWorkerName ?? "",
    workerPassword: s.hashuWorkerPassword ?? "",
  };
}

/**
 * Where a card stands: 0 when redemptions go to it, n (1..) when it is
 * backup n, -1 when it is neither.
 */
export function cardRank(card: OrderCard, s: PoolSetting): number {
  if (covers(card, savedUrl(mainEntry(s)), s.hashuWorkerName)) return 0;
  const i = (s.hashuFallbackPools ?? []).findIndex((b) =>
    covers(card, savedUrl(b), b.workerName),
  );
  return i < 0 ? -1 : i + 1;
}

/**
 * The cards in order: the main pool's, then the backups' in order, then
 * the rest in the order the user last left them (`saved`, card keys),
 * new cards last.
 */
export function sortCards<T extends OrderCard>(
  cards: T[],
  s: PoolSetting,
  saved: string[] = [],
): T[] {
  const pos = (c: T, i: number) => {
    const r = cardRank(c, s);
    if (r >= 0) return [0, r, 0];
    const k = saved.indexOf(c.key);
    return k >= 0 ? [1, k, i] : [2, i, 0];
  };
  return cards
    .map((c, i) => ({ c, p: pos(c, i) }))
    .sort((a, b) => a.p[0] - b.p[0] || a.p[1] - b.p[1] || a.p[2] - b.p[2])
    .map((x) => x.c);
}

/**
 * The saved entry a card stands for: the settings' own entry when the
 * card is already the main pool or a backup (keeps its worker and
 * password), else its choice with the password the user gave that
 * worker when adding it, if any.
 */
function entryFor(
  card: OrderCard,
  s: PoolSetting,
  added: WorkerUse[] = [],
): SavedPool | null {
  const main = mainEntry(s);
  if (covers(card, savedUrl(main), main.workerName)) return main;
  const b = (s.hashuFallbackPools ?? []).find((f) =>
    covers(card, savedUrl(f), f.workerName),
  );
  if (b) return b;
  const c = card.choice;
  return c
    ? {
        ...c,
        workerPassword: addedPassword(added, savedUrl(c), c.workerName),
      }
    : null;
}

/**
 * Writes a new card order to the settings: the first card that knows its
 * worker becomes the main pool, the next ones the backups, in order.
 * Cards without a worker name are skipped. Nothing changes when no card
 * knows its worker.
 */
export function applyCardOrder(
  cards: OrderCard[],
  s: PoolSetting,
  added: WorkerUse[] = [],
): void {
  const entries = cards
    .map((c) => entryFor(c, s, added))
    .filter((e): e is SavedPool => !!e);
  if (!entries.length) return;
  // The main pool and backups no card shows (typed in Settings > Pool)
  // stay on as backups after the cards' while there is room.
  const cardless = [mainEntry(s), ...(s.hashuFallbackPools ?? [])].filter(
    (b) =>
      poolHost(savedUrl(b)) &&
      (b.workerName ?? "").trim() &&
      !cards.some((c) => covers(c, savedUrl(b), b.workerName)),
  );
  const [main, ...rest] = entries;
  s.hashuPoolId = main.poolId;
  s.hashuPoolUrl = main.poolUrl;
  s.hashuWorkerName = main.workerName;
  s.hashuWorkerPassword = main.workerPassword;
  s.hashuFallbackPools = [...rest, ...cardless].slice(0, MAX_FALLBACK_POOLS);
}

/** The order after moving the card at `from` to `to`. */
export function moveCard<T>(cards: T[], from: number, to: number): T[] {
  const next = [...cards];
  const [c] = next.splice(from, 1);
  next.splice(to, 0, c);
  return next;
}

/**
 * A worker row tapped on a card that is the primary pool or a backup:
 * that slot uses this worker now. The slot keeps its place (nothing moves
 * up or down) and its password while the pool stays the same, unless
 * the user gave this worker a password when adding it. Returns false,
 * changing nothing, for a card that is neither.
 */
export function setCardWorker(
  card: OrderCard,
  w: CardWorker,
  s: PoolSetting,
  hashpools: HashpoolStratum[] = [],
  added: WorkerUse[] = [],
): boolean {
  const rank = cardRank(card, s);
  if (rank < 0) return false;
  const c = poolChoiceFor(w.poolUrl, w.workerName, hashpools);
  const host = poolHost(resolvePoolUrl(c.poolId, c.poolUrl));
  const own = addedPassword(added, w.poolUrl, w.workerName);
  if (rank === 0) {
    const same = poolHost(savedUrl(mainEntry(s))) === host;
    s.hashuPoolId = c.poolId;
    s.hashuPoolUrl = c.poolUrl;
    s.hashuWorkerName = c.workerName;
    if (own) s.hashuWorkerPassword = own;
    else if (!same) s.hashuWorkerPassword = "";
    return true;
  }
  const next = [...(s.hashuFallbackPools ?? [])];
  const old = next[rank - 1];
  next[rank - 1] = {
    ...c,
    workerPassword:
      own || (poolHost(savedUrl(old)) === host ? old.workerPassword : ""),
  };
  s.hashuFallbackPools = next;
  return true;
}

/** Whether a worker is the one a primary or backup slot uses. */
export function isSlotWorker(w: CardWorker, s: PoolSetting): boolean {
  const used = [mainEntry(s), ...(s.hashuFallbackPools ?? [])];
  return used.some(
    (u) =>
      poolHost(savedUrl(u)) === poolHost(w.poolUrl) &&
      !!poolHost(w.poolUrl) &&
      sameWorker(u.workerName, w.workerName),
  );
}
