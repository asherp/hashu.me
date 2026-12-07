import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { nextTick } from "vue";
import { bootApp, mountApp } from "app/test/vitest/helpers/mountApp";

const ver = vi.hoisted(() => ({
  check: null as any,
  apply: null as any,
}));
vi.mock("src/js/app-version", async (orig) => {
  const real: any = await orig();
  ver.check = vi.fn(async () => {
    real.appUpdate.status = "current";
  });
  ver.apply = vi.fn();
  return { ...real, checkForUpdate: ver.check, applyUpdate: ver.apply };
});

import { appUpdate } from "src/js/app-version";

let AppVersionItem: any;
let UpdateReadyBanner: any;
const wrappers: any[] = [];
const mountIt = async (c: any) => {
  const w = await mountApp(c);
  wrappers.push(w);
  return w;
};
const find = (w: any, id: string) => w.find(`[data-testid="${id}"]`);

beforeAll(async () => {
  await bootApp();
  AppVersionItem = (await import("../AppVersionItem.vue")).default;
  UpdateReadyBanner = (await import("../UpdateReadyBanner.vue")).default;
});
beforeEach(() => {
  appUpdate.status = "idle";
  ver.check.mockClear();
  ver.apply.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  while (wrappers.length) wrappers.pop().unmount();
});

describe("AppVersionItem", () => {
  it("shows the commit as a GitHub link and the build time", async () => {
    vi.stubGlobal("GIT_COMMIT", "186ab8c");
    vi.stubGlobal("BUILD_TIME", "2026-12-06T23:59:44.000Z");
    const w = await mountIt(AppVersionItem);
    const a = find(w, "app-version-commit");
    expect(a.element.tagName).toBe("A");
    expect(a.attributes("href")).toBe(
      "https://github.com/asherp/hashu.me/commit/186ab8c"
    );
    expect(find(w, "app-version-built").text()).toMatch(/^Built .*2026/);
  });

  it("says when the build recorded neither", async () => {
    const w = await mountIt(AppVersionItem);
    expect(find(w, "app-version-commit").text()).toBe("development build");
    expect(find(w, "app-version-built").text()).toBe("Build time not recorded");
  });

  it("checks for updates and shows the result", async () => {
    const w = await mountIt(AppVersionItem);
    expect(find(w, "app-version-status").exists()).toBe(false);
    await find(w, "app-version-check").trigger("click");
    await nextTick();
    expect(ver.check).toHaveBeenCalled();
    expect(find(w, "app-version-status").text()).toBe(
      "You have the latest version."
    );
  });

  it.each([
    ["downloading", "Downloading a new version…"],
    ["failed", "Couldn't check. Are you offline?"],
    ["unavailable", "Updates can't be checked in this browser."],
    ["checking", ""],
  ])("words the %s state", async (status, text) => {
    appUpdate.status = status as any;
    const w = await mountIt(AppVersionItem);
    expect(find(w, "app-version-status").exists()).toBe(!!text);
    if (text) expect(find(w, "app-version-status").text()).toBe(text);
  });

  it("offers Reload once a new build is ready", async () => {
    appUpdate.status = "ready";
    const w = await mountIt(AppVersionItem);
    expect(find(w, "app-version-check").exists()).toBe(false);
    expect(find(w, "app-version-status").text()).toBe(
      "New version ready. Reload to use it."
    );
    await find(w, "app-version-reload").trigger("click");
    expect(ver.apply).toHaveBeenCalled();
  });
});

describe("AppVersionItem compact", () => {
  it("leaves Check to Settings but still offers Reload", async () => {
    const w = await mountApp(AppVersionItem, { props: { compact: true } });
    wrappers.push(w);
    expect(find(w, "app-version-check").exists()).toBe(false);
    appUpdate.status = "ready";
    await nextTick();
    expect(find(w, "app-version-reload").exists()).toBe(true);
  });
});

describe("UpdateReadyBanner", () => {
  it("is hidden until a new build is ready", async () => {
    const w = await mountIt(UpdateReadyBanner);
    expect(find(w, "update-ready-banner").exists()).toBe(false);
    appUpdate.status = "ready";
    await nextTick();
    expect(find(w, "update-ready-banner").text()).toContain(
      "A new version of the app is ready."
    );
  });

  it("reloads, or hides until next time on Later", async () => {
    appUpdate.status = "ready";
    const w = await mountIt(UpdateReadyBanner);
    await find(w, "update-ready-reload").trigger("click");
    expect(ver.apply).toHaveBeenCalled();
    await find(w, "update-ready-later").trigger("click");
    expect(find(w, "update-ready-banner").exists()).toBe(false);
  });
});
