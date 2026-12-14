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

const ver = vi.hoisted(() => ({ apply: null as any }));
vi.mock("src/js/app-version", async (orig) => {
  const real: any = await orig();
  ver.apply = vi.fn();
  return { ...real, applyUpdate: ver.apply };
});

import { appUpdate } from "src/js/app-version";

let AppVersionItem: any;
let UpdateReadyBadge: any;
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
  UpdateReadyBadge = (await import("../UpdateReadyBadge.vue")).default;
});
beforeEach(() => {
  appUpdate.status = "idle";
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

  it("leads with the calendar version, linked to its commit", async () => {
    vi.stubGlobal("APP_VERSION", "2026.12.14.3");
    vi.stubGlobal("GIT_COMMIT", "cfcb972");
    vi.stubGlobal("BUILD_TIME", "2026-12-14T01:28:00.000Z");
    const w = await mountIt(AppVersionItem);
    const a = find(w, "app-version-commit");
    expect(a.text()).toBe("2026.12.14.3");
    expect(a.attributes("href")).toBe(
      "https://github.com/asherp/hashu.me/commit/cfcb972"
    );
    expect(find(w, "app-version-built").text()).toMatch(
      /^cfcb972 · Built .*2026/
    );
  });

  it("says when the build recorded neither", async () => {
    const w = await mountIt(AppVersionItem);
    expect(find(w, "app-version-commit").text()).toBe("development build");
    expect(find(w, "app-version-built").text()).toBe("Build time not recorded");
  });

  it("shows no update message until a new build is ready", async () => {
    const w = await mountIt(AppVersionItem);
    expect(find(w, "app-version-status").exists()).toBe(false);
    expect(find(w, "app-version-reload").exists()).toBe(false);
  });

  it("offers Reload once a new build is ready", async () => {
    appUpdate.status = "ready";
    const w = await mountIt(AppVersionItem);
    expect(find(w, "app-version-status").text()).toBe("New version ready.");
    await find(w, "app-version-reload").trigger("click");
    expect(ver.apply).toHaveBeenCalled();
  });
});

describe("AppVersionItem compact", () => {
  it("offers Reload in the menu too", async () => {
    const w = await mountApp(AppVersionItem, { props: { compact: true } });
    wrappers.push(w);
    expect(find(w, "app-version-reload").exists()).toBe(false);
    appUpdate.status = "ready";
    await nextTick();
    expect(find(w, "app-version-reload").exists()).toBe(true);
  });
});

describe("UpdateReadyBadge", () => {
  it("is hidden until a new build is ready, then reloads on tap", async () => {
    const w = await mountIt(UpdateReadyBadge);
    expect(find(w, "update-ready-badge").exists()).toBe(false);
    appUpdate.status = "ready";
    await nextTick();
    expect(find(w, "update-ready-badge").text()).toContain("Update ready");
    await find(w, "update-ready-badge").trigger("click");
    expect(ver.apply).toHaveBeenCalled();
  });
});
