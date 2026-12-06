/**
 * Ask the browser to keep this origin's storage (IndexedDB proofs and
 * history, localStorage seed) when the device runs low on space.
 *
 * Without this, storage is "best effort": Chrome on Android may clear the
 * whole site when disk is tight, and the wallet loses its vouchers (only a
 * seed restore brings them back) and its history (gone for good).
 *
 * Returns true when storage is (or already was) persistent, false when the
 * browser refused or has no Storage API.
 */
export async function requestPersistentStorage(
  nav: Pick<Navigator, "storage"> | undefined = typeof navigator !== "undefined"
    ? navigator
    : undefined
): Promise<boolean> {
  const storage = nav?.storage;
  if (!storage || typeof storage.persist !== "function") return false;
  try {
    if (typeof storage.persisted === "function" && (await storage.persisted()))
      return true;
    return await storage.persist();
  } catch (e) {
    console.warn("persistent storage request failed", e);
    return false;
  }
}
