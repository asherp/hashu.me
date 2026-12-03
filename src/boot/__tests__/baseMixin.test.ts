// The app-wide mixin from boot/base.js: theme and dark mode, copy and paste,
// currency formatting, the toast helpers, and what it sets up on create
// (saved theme and language, offline flag, iOS safe areas, PWA install).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

const cap = vi.hoisted(() => ({
  read: vi.fn(async () => ({ value: "from-app" })),
  copy: vi.fn(async () => undefined),
  safe: {
    getStatusBarHeight: vi.fn(async () => ({ statusBarHeight: 44 })),
    removeAllListeners: vi.fn(),
    addListener: vi.fn(),
  },
}));
vi.mock("@capacitor/clipboard", () => ({ Clipboard: { read: cap.read } }));
vi.mock("capacitor-plugin-safe-area", () => ({ SafeArea: cap.safe }));
vi.mock("quasar", async (orig) => ({
  ...(await orig<any>()),
  copyToClipboard: cap.copy,
}));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => ({}) }));

await import("src/boot/base.js");
const mixin = (window as any).windowMixin;
const { useUiStore } = await import("src/stores/ui");

function makeVm(stored: Record<string, any> = {}) {
  const store = { ...stored };
  const vm: any = {
    ...mixin.data(),
    $q: {
      notify: vi.fn(),
      localStorage: {
        set: vi.fn((k: string, v: any) => (store[k] = v)),
        getItem: (k: string) => store[k] ?? null,
      },
      dark: {
        isActive: false,
        set: vi.fn(),
        toggle: vi.fn(function (this: any) {
          vm.$q.dark.isActive = !vm.$q.dark.isActive;
        }),
      },
    },
    $i18n: { t: (k: string) => k, locale: "en" },
  };
  for (const [k, fn] of Object.entries(mixin.methods)) {
    vm[k] = (fn as any).bind(vm);
  }
  return { vm, store };
}

beforeEach(() => {
  setActivePinia(createPinia());
  cap.read.mockClear();
  cap.copy.mockClear();
  Object.values(cap.safe).forEach((f) => f.mockClear());
});
afterEach(() => {
  delete (window as any).Capacitor;
  vi.unstubAllGlobals();
});

describe("theme and dark mode", () => {
  it("saves the colour, language and dark mode, and syncs the status bar", () => {
    const { vm, store } = makeVm();
    const header = document.createElement("div");
    header.className = "q-header";
    header.style.backgroundColor = "rgb(1, 2, 3)";
    document.body.appendChild(header);
    vm.changeColor("hashu");
    expect(document.body.getAttribute("data-theme")).toBe("hashu");
    expect(store["cashu.theme"]).toBe("hashu");
    expect(
      document
        .querySelector('meta[name="theme-color"]')!
        .getAttribute("content")
    ).toBe("rgb(1, 2, 3)");
    header.remove();
    // A transparent header falls back to the page behind it.
    vm.changeColor("monochrome");
    expect(
      document
        .querySelector('meta[name="theme-color"]')!
        .getAttribute("content")
    ).toBeTruthy();
    vm.changeLanguage({ target: { value: "de" } });
    expect(store["cashu.language"]).toBe("de");
    vm.toggleDarkMode();
    expect(store["cashu.darkMode"]).toBe(true);
  });
});

describe("copy and paste", () => {
  it("copies with a toast, and pastes on web and in the app", async () => {
    const { vm } = makeVm();
    vm.copyText("abc");
    await Promise.resolve();
    await Promise.resolve();
    expect(cap.copy).toHaveBeenCalledWith("abc");
    expect(vm.$q.notify).toHaveBeenCalledWith({
      message: "global.copy_to_clipboard.success",
      position: "bottom",
    });
    vm.copyText("abc", "Done", "top");
    await Promise.resolve();
    await Promise.resolve();
    expect(vm.$q.notify).toHaveBeenLastCalledWith({
      message: "Done",
      position: "top",
    });

    vi.stubGlobal("navigator", {
      ...navigator,
      clipboard: { readText: async () => "from-web" },
    });
    expect(await vm.pasteFromClipboard()).toBe("from-web");
    (window as any).Capacitor = { getPlatform: () => "android" };
    expect(await vm.pasteFromClipboard()).toBe("from-app");
  });
});

describe("formatting", () => {
  it("formats every kind of unit, and hides balances", () => {
    const { vm } = makeVm();
    expect(vm.formatCurrency(1000)).toBeTruthy(); // defaults to sat
    expect(vm.formatCurrency(1024, "tih")).toBeTruthy();
    expect(vm.formatCurrency(5, "hash_abc_1")).toBeTruthy();
    expect(vm.formatCurrency(5n, "sat")).toBeTruthy();
    expect(vm.formatCurrency(1500, "msat")).toBe("1,500 msat");
    expect(vm.formatCurrency(250, "usd")).toMatch(/2\.50/);
    expect(vm.formatCurrency(250, "eur")).toMatch(/2\.50/);
    expect(vm.formatCurrency(5, "notacurrency!")).toBe("5 notacurrency!");
    expect(vm.formatBalance(5, "sat")).toBeTruthy();
    expect(vm.formatBalance(1500, "msat")).toBeTruthy();
    expect(vm.formatBalance("x", "msat")).toBeTruthy();
    useUiStore().hideBalance = true;
    expect(vm.formatCurrency(5, "sat")).toBe("****");
    expect(vm.formatBalance(5, "msat")).toBe("****");
    expect(vm.formatBalance(5, "msat", true)).not.toBe("****");
  });
});

describe("toasts", () => {
  it("shows API errors, successes, warnings and plain notes", async () => {
    const { vm } = makeVm();
    vm.notifyApiError({
      message: "",
      response: { status: 500, statusText: "oops", data: { detail: "d" } },
    });
    expect(vm.$q.notify).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "negative",
        message: "d",
        caption: "500 OOPS",
      })
    );
    vm.notifyApiError({
      message: "m",
      response: { status: 418, statusText: "", data: {} },
    });
    expect(vm.$q.notify.mock.lastCall[0].type).toBe("warning");
    await vm.notifySuccess("ok");
    await vm.notifyRefreshed("fresh");
    await vm.notifyError("bad", "why");
    await vm.notifyWarning("hm");
    await vm.notify("note");
    const calls = vm.$q.notify.mock.calls.map((c: any[]) => c[0]);
    expect(calls.map((c: any) => c.message)).toEqual([
      "d",
      "m",
      "ok",
      "fresh",
      "bad",
      "hm",
      "note",
    ]);
    // Every close button does nothing but close.
    for (const c of calls.slice(2)) c.actions[0].handler();
  });
});

describe("on create", () => {
  it("restores dark mode, theme and language, and tracks offline", () => {
    const { vm } = makeVm({
      "cashu.darkMode": false,
      "cashu.theme": "hashu",
      "cashu.language": "es",
    });
    mixin.created.call(vm);
    expect(vm.$q.dark.set).toHaveBeenCalledWith(false);
    expect(document.body.getAttribute("data-theme")).toBe("hashu");
    expect(vm.$i18n.locale).toBe("es");
    expect(vm.g.allowedThemes).toEqual(["classic"]);
    window.dispatchEvent(new Event("offline"));
    expect(vm.g.offline).toBe(true);
    window.dispatchEvent(new Event("online"));
    expect(vm.g.offline).toBe(false);
  });

  it("defaults to dark and monochrome, and sets iOS safe areas", async () => {
    (window as any).Capacitor = { getPlatform: () => "ios" };
    (globalThis as any).Capacitor = (window as any).Capacitor;
    const header = document.createElement("div");
    header.className = "q-header";
    document.body.appendChild(header);
    const { vm, store } = makeVm();
    mixin.created.call(vm);
    header.remove();
    expect(vm.$q.dark.set).toHaveBeenCalledWith(true);
    expect(store["cashu.theme"]).toBe("monochrome");
    await vi.waitFor(() =>
      expect(
        document.documentElement.style.getPropertyValue("--safe-area-inset-top")
      ).toBe("44px")
    );
    const onChange = cap.safe.addListener.mock.calls[0][1];
    onChange({ insets: { bottom: 20 } });
    expect(
      document.documentElement.style.getPropertyValue(
        "--safe-area-inset-bottom"
      )
    ).toBe("20px");
  });
});

describe("PWA install", () => {
  it("keeps the install prompt for later, and forgets it once installed", () => {
    const heard = vi.fn();
    window.addEventListener("bip-available", heard);
    const ev = new Event("beforeinstallprompt");
    window.dispatchEvent(ev);
    expect((window as any).__deferredBeforeInstallPrompt).toBe(ev);
    expect(ev.defaultPrevented).toBe(false); // not cancelable here
    expect(heard).toHaveBeenCalled();
    window.dispatchEvent(new Event("appinstalled"));
    expect((window as any).__deferredBeforeInstallPrompt).toBe(null);
  });
});
