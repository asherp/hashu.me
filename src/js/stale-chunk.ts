// hashu.me: after a wallet update the old page's lazy chunks are gone
// (the new service worker drops them and the server no longer has them),
// so opening a page not yet loaded fails and the tap does nothing. Load
// the page fresh instead, once per target so a real outage can't loop.

const KEY = "hashu.staleChunkReload";

/** A failed import of a lazily loaded page or its CSS. */
export function isStaleChunkError(err: unknown): boolean {
  const msg = String((err as any)?.message ?? err ?? "");
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported|Unable to preload CSS|ChunkLoadError|Loading (CSS )?chunk/i.test(
    msg
  );
}

/** Reload at `path` (the page that failed to open). False when this
 * path already got its one reload, so the error is shown as before. */
export function reloadForStaleChunk(
  path: string,
  win: Pick<Window, "location" | "sessionStorage"> = window
): boolean {
  if (win.sessionStorage.getItem(KEY) === path) return false;
  win.sessionStorage.setItem(KEY, path);
  win.location.assign(path);
  return true;
}

/** A page opened fine: a later update may reload for it again. */
export function clearStaleChunkReload(
  win: Pick<Window, "sessionStorage"> = window
): void {
  win.sessionStorage.removeItem(KEY);
}
