// A page that came up empty under the header is loaded fresh, once.
import { describe, expect, it, vi } from "vitest";
import { checkBlankPage, isBlankPage } from "src/js/blank-page";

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
const page = (el: Node | null) => [
  { instances: { default: {} } },
  { instances: { default: { $el: el } } },
];
const div = () => document.createElement("div");
const comment = () => document.createComment("");

describe("isBlankPage", () => {
  it("is blank when the page didn't mount or rendered only a comment", () => {
    expect(isBlankPage([{ instances: {} }])).toBe(true);
    expect(isBlankPage([{}])).toBe(true);
    expect(isBlankPage(page(null))).toBe(true);
    expect(isBlankPage(page(comment()))).toBe(true);
  });
  it("is not blank when the page has an element, or nothing matched", () => {
    expect(isBlankPage(page(div()))).toBe(false);
    expect(isBlankPage([])).toBe(false);
  });
});

describe("checkBlankPage", () => {
  it("reloads a blank page once, again after it rendered", () => {
    const win = fakeWin();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(checkBlankPage("/", page(comment()), win)).toBe(true);
    expect(win.location.assign).toHaveBeenCalledWith("/");
    // Still blank after the reload: leave it.
    expect(checkBlankPage("/", page(comment()), win)).toBe(false);
    expect(win.location.assign).toHaveBeenCalledTimes(1);
    // Another page rendering doesn't forget the reload of "/".
    expect(checkBlankPage("/settings", page(div()), win)).toBe(false);
    expect(checkBlankPage("/", page(comment()), win)).toBe(false);
    // "/" rendered: a later blank "/" may reload again.
    expect(checkBlankPage("/", page(div()), win)).toBe(false);
    expect(checkBlankPage("/", page(comment()), win)).toBe(true);
    expect(win.location.assign).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});
