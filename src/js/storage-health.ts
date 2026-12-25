// hashu.me: notice when the browser has cleared the wallet's database.
//
// Vouchers, history and quotes live in IndexedDB; the seed and settings
// live in localStorage. Browsers can clear IndexedDB on their own (low
// disk, site data eviction) while localStorage stays. A marker kept in
// localStorage says the database once held data; finding the marker with
// an empty database means it was cleared. A wallet that is new, or was
// deleted from Settings (which clears localStorage too), has no marker.

/** Set once the database held anything. */
export const HAD_DATA_KEY = "hashu.storage.hadData";
/** When the database was last found cleared (ms), "0" = never. */
export const LOST_AT_KEY = "hashu.storage.lostAt";

export type DbCounts = {
  proofs: number;
  paymentHistory: number;
  ecashHistory: number;
};

type KeyValueStore = Pick<Storage, "getItem" | "setItem">;

/**
 * Checks `counts` against the marker and keeps the marker up to date.
 * Returns the time the loss was found when the database was found empty
 * now, else null.
 */
export function detectLostDatabase(
  counts: DbCounts,
  storage: KeyValueStore,
  now = Date.now()
): number | null {
  const total = counts.proofs + counts.paymentHistory + counts.ecashHistory;
  if (total > 0) {
    if (storage.getItem(HAD_DATA_KEY) !== "1") {
      storage.setItem(HAD_DATA_KEY, "1");
    }
    return null;
  }
  if (storage.getItem(HAD_DATA_KEY) !== "1") return null;
  // Found once: the marker goes until the database holds data again.
  storage.setItem(HAD_DATA_KEY, "0");
  storage.setItem(LOST_AT_KEY, String(now));
  return now;
}

/** Whether the browser keeps this site's storage (null: can't tell). */
export async function storagePersisted(
  nav: Pick<Navigator, "storage"> | undefined = typeof navigator !== "undefined"
    ? navigator
    : undefined
): Promise<boolean | null> {
  const s = nav?.storage;
  if (!s || typeof s.persisted !== "function") return null;
  try {
    return await s.persisted();
  } catch {
    return null;
  }
}
