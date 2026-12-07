import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  appUpdate,
  appCommit,
  appBuildTime,
  applyUpdate,
  checkForUpdate,
  commitUrl,
  formatBuildTime,
  UPDATE_READY_EVENT,
} from "../app-version";

function setSw(reg: any) {
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value:
      reg === undefined
        ? undefined
        : { getRegistration: () => Promise.resolve(reg) },
  });
}

beforeEach(() => {
  appUpdate.status = "idle";
});
afterEach(() => {
  vi.unstubAllGlobals();
  setSw(undefined);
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

  it("is unavailable without a service worker", async () => {
    expect(await checkForUpdate()).toBe("unavailable");
    setSw(null);
    expect(await checkForUpdate()).toBe("unavailable");
  });

  it("stays ready without asking again", async () => {
    appUpdate.status = "ready";
    expect(await checkForUpdate()).toBe("ready");
  });

  it("says current when nothing new is found", async () => {
    const reg = { update: vi.fn().mockResolvedValue(undefined) };
    setSw(reg);
    expect(await checkForUpdate()).toBe("current");
    expect(reg.update).toHaveBeenCalled();
  });

  it("says downloading while a new build installs", async () => {
    setSw({ update: async () => undefined, installing: {} });
    expect(await checkForUpdate()).toBe("downloading");
  });

  it("is ready when the worker finishes during the check", async () => {
    setSw({ update: async () => markReady() });
    expect(await checkForUpdate()).toBe("ready");
  });

  it("says failed when the check fails", async () => {
    setSw({ update: () => Promise.reject(new Error("offline")) });
    expect(await checkForUpdate()).toBe("failed");
  });

  it("keeps ready when the worker lands while a failed check ends", async () => {
    setSw({
      update: () => {
        markReady();
        return Promise.reject(new Error("x"));
      },
    });
    expect(await checkForUpdate()).toBe("ready");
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

function markReady() {
  window.dispatchEvent(new CustomEvent(UPDATE_READY_EVENT));
}
