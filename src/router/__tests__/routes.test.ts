// Every wallet route resolves to a page component that loads, and the
// catch-all comes last.
import { describe, expect, it, vi } from "vitest";

vi.mock("src/stores/wallet", () => ({ useWalletStore: () => ({}) }));

type Route = {
  path: string;
  component?: () => Promise<any>;
  children?: Route[];
};

function flatten(routes: Route[], prefix = ""): [string, Route][] {
  return routes.flatMap((r) => {
    const path = r.path.startsWith("/")
      ? r.path
      : `${prefix}/${r.path}`.replace(/\/+/g, "/");
    return [[path, r] as [string, Route], ...flatten(r.children ?? [], path)];
  });
}

describe("wallet routes", () => {
  it("loads each page and layout", async () => {
    (globalThis as any).windowMixin = {};
    const routes: Route[] = (await import("../routes.js")).default;
    expect(routes[routes.length - 1].path).toBe("/:pathMatch(.*)*");
    const all = flatten(routes);
    expect(all.map(([p]) => p)).toEqual(
      expect.arrayContaining(["/", "/settings", "/welcome", "/terms"])
    );
    for (const [path, route] of all) {
      if (!route.component) continue;
      const mod = await route.component();
      expect(mod.default, path).toBeTruthy();
    }
  }, 60_000);
});
