// hashu.me: a page can come up empty under the header (seen once going back
// from What's new on the dev wallet, right after several updates; a reload
// fixed it and it couldn't be reproduced). When the page a navigation
// landed on rendered nothing, load it fresh, once per page so a page that
// is really broken can't loop.

const KEY = "hashu.blankPageReload";
/** Time for the page to mount after the navigation is confirmed. */
export const BLANK_CHECK_MS = 1500;

type Win = Pick<Window, "location" | "sessionStorage">;

/** The page instance of the deepest matched route, as vue-router keeps it. */
type Matched = { instances?: Record<string, any> }[];

/** True when the route's own page did not render an element: never
 * mounted, or its render failed (Vue then leaves only a comment). */
export function isBlankPage(matched: Matched): boolean {
  const last = matched[matched.length - 1];
  if (!last) return false;
  const inst = last.instances?.default;
  if (!inst) return true;
  const el = inst.$el as Node | null | undefined;
  return !el || el.nodeType === 8;
}

/** After `path` was opened: reload at it when it came up blank (once),
 * or forget an earlier reload when it rendered. True when reloading. */
export function checkBlankPage(
  path: string,
  matched: Matched,
  win: Win = window
): boolean {
  if (!isBlankPage(matched)) {
    if (win.sessionStorage.getItem(KEY) === path)
      win.sessionStorage.removeItem(KEY);
    return false;
  }
  if (win.sessionStorage.getItem(KEY) === path) return false;
  console.warn("blank page, reloading", path);
  win.sessionStorage.setItem(KEY, path);
  win.location.assign(path);
  return true;
}
