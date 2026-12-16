import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  appUpdate,
  appCommit,
  appBuildTime,
  appVersion,
  applyUpdate,
  commitUrl,
  buildAge,
  UPDATE_READY_EVENT,
  appChangelog,
  checkWhatsNew,
  compareVersions,
  entryUrl,
  isNewSince,
  markWhatsNewSeen,
  whatsNew,
} from "../app-version";

beforeEach(() => {
  appUpdate.status = "idle";
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("build info", () => {
  it("reads the commit and build time baked in at build", () => {
    vi.stubGlobal("GIT_COMMIT", "186ab8c");
    vi.stubGlobal("BUILD_TIME", "2026-12-06T23:59:44.000Z");
    expect(appCommit()).toBe("186ab8c");
    expect(appBuildTime()?.toISOString()).toBe("2026-12-06T23:59:44.000Z");
  });

  it("has none when the build did not record them", () => {
    expect(appCommit()).toBeNull();
    expect(appBuildTime()).toBeNull();
    vi.stubGlobal("GIT_COMMIT", "unknown");
    vi.stubGlobal("BUILD_TIME", "not a date");
    expect(appCommit()).toBeNull();
    expect(appBuildTime()).toBeNull();
  });

  it("reads the calendar version, with or without a day counter", () => {
    expect(appVersion()).toBeNull();
    vi.stubGlobal("APP_VERSION", "2026.12.14.3");
    expect(appVersion()).toBe("2026.12.14.3");
    vi.stubGlobal("APP_VERSION", "2026.12.14");
    expect(appVersion()).toBe("2026.12.14");
    vi.stubGlobal("APP_VERSION", "");
    expect(appVersion()).toBeNull();
    vi.stubGlobal("APP_VERSION", "cfcb972");
    expect(appVersion()).toBeNull();
  });

  it("links only clean commit hashes", () => {
    expect(commitUrl("186ab8c")).toBe(
      "https://github.com/asherp/hashu.me/commit/186ab8c"
    );
    expect(commitUrl("186ab8c-dirty")).toBeNull();
    expect(commitUrl(null)).toBeNull();
  });

  it("says how long ago a build was made, in its largest unit", () => {
    const d = new Date("2026-12-16T12:00:00Z");
    const at = (s: number) => buildAge(d, d.getTime() + s * 1000);
    expect(at(0)).toBeNull();
    expect(at(59)).toBeNull();
    expect(at(-120)).toBeNull();
    expect(at(60)).toBe("1 min");
    expect(at(3599)).toBe("59 min");
    expect(at(3 * 3600 + 1799)).toBe("3 h");
    expect(at(86399)).toBe("23 h");
    expect(at(2 * 86400 + 80000)).toBe("2 d");
    expect(buildAge(new Date(Date.now() - 7200_000))).toBe("2 h");
  });
});

describe("updates", () => {
  it("is ready when the service worker installs a new build", () => {
    window.dispatchEvent(new CustomEvent(UPDATE_READY_EVENT));
    expect(appUpdate.status).toBe("ready");
  });

  it("reloads to apply the update", () => {
    const reload = vi.fn();
    const orig = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...orig, reload },
    });
    applyUpdate();
    expect(reload).toHaveBeenCalled();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: orig,
    });
  });
});

describe("what's new", () => {
  const log = [
    { v: "2026.12.15.2", c: "bbbbbbb", t: "Second", pr: 12 },
    { v: "2026.12.15.1", c: "aaaaaaa", t: "First", pr: null },
    { v: "2026.12.14.10", c: "9999999", t: "Older", pr: 9 },
  ];
  const store = () => {
    const m = new Map<string, string>();
    return {
      getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
      m,
    } as unknown as Storage & { m: Map<string, string> };
  };
  beforeEach(() => {
    whatsNew.since = null;
  });

  it("reads the changelog baked in at build", () => {
    expect(appChangelog()).toEqual([]);
    vi.stubGlobal("APP_CHANGELOG", "nope");
    expect(appChangelog()).toEqual([]);
    vi.stubGlobal("APP_CHANGELOG", log);
    expect(appChangelog()).toHaveLength(3);
  });

  it("orders versions by number, not text", () => {
    expect(compareVersions("2026.12.14.10", "2026.12.14.9")).toBeGreaterThan(0);
    expect(compareVersions("2026.12.14", "2026.12.14.1")).toBeLessThan(0);
    expect(compareVersions("2026.12.14.3", "2026.12.14.3")).toBe(0);
    expect(isNewSince(log[0], "2026.12.15.1")).toBe(true);
    expect(isNewSince(log[1], "2026.12.15.1")).toBe(false);
    expect(isNewSince(log[0], null)).toBe(false);
  });

  it("links the PR, else the commit", () => {
    expect(entryUrl(log[0])).toBe("https://github.com/asherp/hashu.me/pull/12");
    expect(entryUrl(log[1])).toBe(
      "https://github.com/asherp/hashu.me/commit/aaaaaaa"
    );
    expect(entryUrl({ v: "x", c: "", t: "x", pr: null })).toBeNull();
  });

  it("shows nothing on a first run, then remembers the version", () => {
    vi.stubGlobal("APP_VERSION", "2026.12.15.2");
    vi.stubGlobal("APP_CHANGELOG", log);
    const s = store();
    checkWhatsNew(s);
    expect(whatsNew.since).toBeNull();
    expect(s.m.get("hashu.lastVersion")).toBe("2026.12.15.2");
  });

  it("after an update, keeps the old version until seen", () => {
    vi.stubGlobal("APP_VERSION", "2026.12.15.2");
    vi.stubGlobal("APP_CHANGELOG", log);
    const s = store();
    s.setItem("hashu.lastVersion", "2026.12.14.10");
    checkWhatsNew(s);
    expect(whatsNew.since).toBe("2026.12.14.10");
    // Reload: still unseen.
    whatsNew.since = null;
    checkWhatsNew(s);
    expect(whatsNew.since).toBe("2026.12.14.10");
    markWhatsNewSeen(s);
    expect(whatsNew.since).toBeNull();
    checkWhatsNew(s);
    expect(whatsNew.since).toBeNull();
  });

  it("keeps the oldest unseen version across two updates", () => {
    vi.stubGlobal("APP_CHANGELOG", log);
    const s = store();
    s.setItem("hashu.lastVersion", "2026.12.14.10");
    vi.stubGlobal("APP_VERSION", "2026.12.15.1");
    checkWhatsNew(s);
    vi.stubGlobal("APP_VERSION", "2026.12.15.2");
    checkWhatsNew(s);
    expect(whatsNew.since).toBe("2026.12.14.10");
  });

  it("stays quiet when no listed change is newer, or no version", () => {
    vi.stubGlobal("APP_VERSION", "2026.12.15.2");
    vi.stubGlobal("APP_CHANGELOG", []);
    const s = store();
    s.setItem("hashu.lastVersion", "2026.12.14.10");
    checkWhatsNew(s);
    expect(whatsNew.since).toBeNull();
    vi.stubGlobal("APP_VERSION", "");
    const t = store();
    checkWhatsNew(t);
    expect(t.m.size).toBe(0);
  });

  it("survives blocked storage", () => {
    vi.stubGlobal("APP_VERSION", "2026.12.15.2");
    const bad = {
      getItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    } as unknown as Storage;
    expect(() => checkWhatsNew(bad)).not.toThrow();
    whatsNew.since = "x";
    expect(() => markWhatsNewSeen(bad)).not.toThrow();
    expect(whatsNew.since).toBeNull();
  });
});
