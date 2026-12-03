// The router factory: hash history by default, web history when asked.
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("src/router/routes", () => ({
  default: [{ path: "/", component: { template: "<div />" } }],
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
});
