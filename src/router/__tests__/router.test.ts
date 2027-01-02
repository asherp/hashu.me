// The router factory: hash history by default, web history when asked.
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("src/router/routes", () => ({
  default: [
    { path: "/", component: { template: "<div />" } },
    { path: "/empty", component: { template: "<div />" } },
    {
      path: "/gone",
      component: () =>
        Promise.reject(
          new TypeError("Failed to fetch dynamically imported module: /a.js")
        ),
    },
    {
      path: "/broken",
      component: () => Promise.reject(new Error("boom")),
    },
  ],
}));

afterEach(() => {
  delete process.env.VUE_ROUTER_MODE;
  vi.resetModules();
});

describe("router", () => {
  it("builds with hash history, or web history in history mode", async () => {
    const make = (await import("src/router/index.js")).default as any;
    const hash = make({});
    expect(hash.options.history.base).toContain("#");
    process.env.VUE_ROUTER_MODE = "history";
    const web = make({});
    expect(web.options.history.base).not.toContain("#");
    expect(web.options.scrollBehavior()).toEqual({ left: 0, top: 0 });
  });

  it("opens a page whose chunk is gone with a fresh load", async () => {
    const assign = vi
      .spyOn(window.location, "assign")
      .mockImplementation(() => {});
    sessionStorage.clear();
    const make = (await import("src/router/index.js")).default as any;
    const r = make({});
    await r.push("/");
    await r.push("/gone?pool=a").catch(() => {});
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign.mock.calls[0][0]).toContain("/gone?pool=a");
    await r.push("/broken").catch(() => {});
    expect(assign).toHaveBeenCalledTimes(1);
    assign.mockRestore();
  });

  it("loads a page that came up blank fresh", async () => {
    vi.useFakeTimers();
    const assign = vi
      .spyOn(window.location, "assign")
      .mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    sessionStorage.clear();
    const make = (await import("src/router/index.js")).default as any;
    const r = make({});
    await r.push("/");
    // Rendered: no reload.
    r.currentRoute.value.matched[0].instances.default = {
      $el: document.createElement("div"),
    };
    await vi.advanceTimersByTimeAsync(2000);
    expect(assign).not.toHaveBeenCalled();
    // Left before the check: nothing to do for that page.
    await r.push("/empty");
    await r.push("/");
    // Never mounted (no instance): reload at it.
    r.currentRoute.value.matched[0].instances.default = undefined;
    await vi.advanceTimersByTimeAsync(2000);
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign.mock.calls[0][0]).toContain("/");
    // A failed navigation doesn't check.
    await r.push("/broken").catch(() => {});
    await vi.advanceTimersByTimeAsync(2000);
    expect(assign).toHaveBeenCalledTimes(1);
    assign.mockRestore();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
});
