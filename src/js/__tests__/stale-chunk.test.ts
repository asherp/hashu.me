// Stale chunks after a wallet update: the page is loaded fresh, once.
import { describe, expect, it, vi } from "vitest";
import {
  clearStaleChunkReload,
  isStaleChunkError,
  reloadForStaleChunk,
} from "src/js/stale-chunk";

function fakeWin() {
  const store = new Map<string, string>();
  return {
    location: { assign: vi.fn() },
    sessionStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  } as any;
}

describe("isStaleChunkError", () => {
  it("knows each browser's failed lazy import", () => {
    for (const m of [
      "Failed to fetch dynamically imported module: https://x/a.js",
      "Importing a module script failed.",
      "error loading dynamically imported module",
      "Unable to preload CSS for /assets/a.css",
      "Loading chunk 3 failed",
    ])
      expect(isStaleChunkError(new Error(m))).toBe(true);
  });
  it("leaves other errors alone", () => {
    expect(isStaleChunkError(new Error("boom"))).toBe(false);
    expect(isStaleChunkError(undefined)).toBe(false);
    expect(isStaleChunkError("Importing a module script failed.")).toBe(true);
  });
});

describe("reloadForStaleChunk", () => {
  it("reloads at the page once, again after a page opened", () => {
    const win = fakeWin();
    expect(reloadForStaleChunk("/cardsettings?pool=a", win)).toBe(true);
    expect(win.location.assign).toHaveBeenCalledWith("/cardsettings?pool=a");
    expect(reloadForStaleChunk("/cardsettings?pool=a", win)).toBe(false);
    expect(win.location.assign).toHaveBeenCalledTimes(1);
    clearStaleChunkReload(win);
    expect(reloadForStaleChunk("/cardsettings?pool=a", win)).toBe(true);
  });
});

describe("defaults", () => {
  it("uses window", () => {
    const assign = vi.fn();
    vi.stubGlobal("window", { ...fakeWin(), location: { assign } });
    expect(reloadForStaleChunk("/x")).toBe(true);
    clearStaleChunkReload();
    expect(assign).toHaveBeenCalledWith("/x");
    vi.unstubAllGlobals();
  });
});
