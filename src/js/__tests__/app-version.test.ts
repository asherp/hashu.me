import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  appUpdate,
  appCommit,
  appBuildTime,
  appVersion,
  applyUpdate,
  commitUrl,
  formatBuildTime,
  UPDATE_READY_EVENT,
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

  it("formats the build time with date and minutes", () => {
    const s = formatBuildTime(new Date("2026-12-06T23:59:44Z"), "en-US");
    expect(s).toMatch(/2026/);
    expect(s).toMatch(/\d:\d\d/);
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
