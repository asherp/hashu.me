// hashu.me: notice when the wallet can't save because the device is full.
//
// Chrome doesn't tell a site how much space the device has left, but its
// writes fail when space runs out (Chrome refuses writes once free space
// falls under min(1 GB, 1% of the disk)), and a write that fails that way
// can leave the database damaged so that Chrome later deletes it. So every
// failed write that looks like a full disk is reported here, and the
// wallet page warns while there is still time to free space.
import { reactive } from "vue";
import type Dexie from "dexie";

export const storageFull = reactive({
  /** When a write last failed for lack of space (ms), 0 = not seen. */
  at: 0,
  /** The `at` the user closed the warning for. */
  seen: 0,
});

/** Whether `e` (or the error inside it) means the disk is full. */
export function isStorageFullError(e: any): boolean {
  for (let x = e, i = 0; x && i < 4; x = x.inner ?? x.cause, i++) {
    const name = String(x.name ?? "");
    if (name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED")
      return true;
    // Chrome's IndexedDB reports a failed disk write as UnknownError.
    if (name === "UnknownError") return true;
    if (/quota|disk.?full|no space/i.test(String(x.message ?? ""))) return true;
  }
  return false;
}

/** Records `e` when it means the disk is full. Returns whether it did. */
export function noteWriteFailure(e: unknown, now = Date.now()): boolean {
  if (!isStorageFullError(e)) return false;
  storageFull.at = now;
  return true;
}

/** Dexie middleware: reports writes that fail for lack of space. */
export function watchWriteFailures(db: Dexie) {
  db.use({
    stack: "dbcore",
    name: "hashuWriteFailures",
    create(down) {
      return {
        ...down,
        transaction(stores, mode, options) {
          const tx: any = down.transaction(stores, mode, options);
          if (mode === "readwrite" && tx?.addEventListener) {
            tx.addEventListener("abort", () => noteWriteFailure(tx.error));
          }
          return tx;
        },
        table(name) {
          const t = down.table(name);
          return {
            ...t,
            mutate: (req) =>
              t.mutate(req).catch((e: unknown) => {
                noteWriteFailure(e);
                throw e;
              }),
          };
        },
      };
    },
  });
}
