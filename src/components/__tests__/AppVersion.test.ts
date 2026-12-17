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

import { appUpdate, whatsNew } from "src/js/app-version";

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
  it("shows the commit as a GitHub link and the build's age", async () => {
    vi.stubGlobal("GIT_COMMIT", "186ab8c");
    vi.stubGlobal(
      "BUILD_TIME",
      new Date(Date.now() - 3 * 3600_000 - 60_000).toISOString()
    );
    const w = await mountIt(AppVersionItem);
    const a = find(w, "app-version-commit");
    expect(a.element.tagName).toBe("A");
    expect(a.attributes("href")).toBe(
      "https://github.com/asherp/hashu.me/commit/186ab8c"
    );
    expect(find(w, "app-version-built").text()).toBe("Built 3 h ago");
  });

  it("leads with the calendar version, which opens What's new", async () => {
    vi.stubGlobal("APP_VERSION", "2026.12.14.3");
    vi.stubGlobal("GIT_COMMIT", "cfcb972");
    vi.stubGlobal("BUILD_TIME", new Date().toISOString());
    const push = vi.fn();
    const w = await mountApp(AppVersionItem, {
      props: { compact: true },
      global: { mocks: { $router: { push } } },
    });
    wrappers.push(w);
    const { useUiStore } = await import("src/stores/ui");
    useUiStore().showMainMenu = true;
    const a = find(w, "app-version-commit");
    expect(a.text()).toBe("2026.12.14.3");
    expect(a.attributes("href")).toBe("/settings/whats-new");
    await a.trigger("click");
    expect(push).toHaveBeenCalledWith("/settings/whats-new");
    expect(useUiStore().showMainMenu).toBe(false);
    expect(find(w, "app-version-github").attributes("href")).toBe(
      "https://github.com/asherp/hashu.me/commit/cfcb972"
    );
    expect(find(w, "app-version-built").text()).toBe(
      "cfcb972 · Built just now"
    );
  });

  it("keeps the age current while open", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    try {
      vi.stubGlobal("BUILD_TIME", new Date().toISOString());
      const w = await mountIt(AppVersionItem);
      expect(find(w, "app-version-built").text()).toBe("Built just now");
      vi.advanceTimersByTime(2 * 60_000);
      await nextTick();
      expect(find(w, "app-version-built").text()).toBe("Built 2 min ago");
      vi.stubGlobal("APP_VERSION", "2026.12.14.3");
      vi.stubGlobal("GIT_COMMIT", "cfcb972");
      const v = await mountIt(AppVersionItem);
      expect(find(v, "app-version-built").text()).toBe(
        "cfcb972 · Built 2 min ago"
      );
    } finally {
      vi.useRealTimers();
    }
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

describe("What's new badge", () => {
  it("shows after an update and opens What's new", async () => {
    whatsNew.since = "2026.12.14.1";
    const push = vi.fn();
    const w = await mountApp(UpdateReadyBadge, {
      global: { mocks: { $router: { push } } },
    });
    wrappers.push(w);
    expect(find(w, "whats-new-badge").text()).toBe("What's new");
    await find(w, "whats-new-badge").trigger("click");
    expect(push).toHaveBeenCalledWith("/settings/whats-new");
    // A pending update wins the spot.
    appUpdate.status = "ready";
    await nextTick();
    expect(find(w, "whats-new-badge").exists()).toBe(false);
    expect(find(w, "update-ready-badge").exists()).toBe(true);
    whatsNew.since = null;
  });
});

describe("WhatsNewSettings", () => {
  it("lists real merges, marks those since the last version, clears the badge", async () => {
    vi.stubGlobal("APP_CHANGELOG", [
      {
        v: "2026.12.15.1",
        c: "bbbbbbb",
        t: "Newer",
        pr: 12,
        d: ["First detail.", "Second detail."],
      },
      { v: "2026.12.14.1", c: "aaaaaaa", t: "Older", pr: null },
      { v: "2026.12.13.1", c: "", t: "No link", pr: null },
    ]);
    whatsNew.since = "2026.12.14.1";
    const Page = (await import("src/pages/settings/WhatsNewSettings.vue"))
      .default;
    const w = await mountIt(Page);
    expect(whatsNew.since).toBeNull();
    const rows = w.findAll('[data-testid="whats-new-entry"]');
    expect(rows.map((r: any) => r.text())).toEqual([
      expect.stringContaining("Newer"),
      expect.stringContaining("Older"),
      expect.stringContaining("No link"),
    ]);
    const link = rows[0].find('[data-testid="whats-new-link"]');
    expect(link.text()).toBe("#12");
    expect(link.attributes("href")).toBe(
      "https://github.com/asherp/hashu.me/pull/12"
    );
    expect(
      rows[0]
        .findAll('[data-testid="whats-new-details"] li')
        .map((l: any) => l.text())
    ).toEqual(["First detail.", "Second detail."]);
    expect(rows[1].find('[data-testid="whats-new-details"]').exists()).toBe(
      false
    );
    expect(rows[1].find('[data-testid="whats-new-link"]').text()).toBe(
      "aaaaaaa"
    );
    expect(rows[2].find('[data-testid="whats-new-link"]').exists()).toBe(false);
    expect(rows[0].find('[data-testid="whats-new-new"]').exists()).toBe(true);
    expect(rows[1].find('[data-testid="whats-new-new"]').exists()).toBe(false);
  });

  it("says so when the build recorded none", async () => {
    const Page = (await import("src/pages/settings/WhatsNewSettings.vue"))
      .default;
    const w = await mountIt(Page);
    expect(find(w, "whats-new-none").text()).toBe(
      "No changes recorded in this build."
    );
  });
});
