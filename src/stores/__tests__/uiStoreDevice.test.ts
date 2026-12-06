// The UI store's device and dialog helpers: which dialogs count as open
// for the back button, closing them, the payment mutex (foreground
// payments go first), currency formatting fallbacks, clipboard and
// vibration on web and in the native app, and the debug console.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cap = vi.hoisted(() => ({
  read: vi.fn(async () => ({ value: "from-app" })),
  vibrate: vi.fn(),
}));
vi.mock("@capacitor/clipboard", () => ({ Clipboard: { read: cap.read } }));
vi.mock("@capacitor/haptics", () => ({
  Haptics: { vibrate: cap.vibrate },
  ImpactStyle: {},
}));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => ({}) }));

const { useUiStore } = await import("src/stores/ui");
const { useMintsStore } = await import("src/stores/mints");
const { useSettingsStore } = await import("src/stores/settings");

beforeEach(() => {
  cap.read.mockClear();
  cap.vibrate.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as any).Capacitor;
});

describe("dialogs", () => {
  it("counts any open dialog or local sheet, and closes them all", () => {
    const ui = useUiStore();
    expect(ui.hasOpenDialogs()).toBe(false);
    ui.showRedeemPoolDialog = true;
    expect(ui.hasOpenDialogs()).toBe(true);
    ui.showRedeemPoolDialog = false;
    ui.openLocalSheets = 1;
    expect(ui.hasOpenDialogs()).toBe(true);
    ui.showSendDialog = true;
    ui.closeDialogs();
    expect(ui.showSendDialog).toBe(false);
    expect(ui.closeLocalSheetsSignal).toBeGreaterThan(0);
  });
});

describe("the payment mutex", () => {
  it("serves waiters in turn, foreground payments before background work", async () => {
    const ui = useUiStore();
    const order: string[] = [];
    await ui.lockMutex("normal");
    ui.beginForegroundPayment();
    const bg = ui.lockMutex("background").then(() => order.push("bg"));
    const fg = ui.lockMutex("foreground").then(() => order.push("fg"));
    ui.unlockMutex();
    await fg;
    expect(order).toEqual(["fg"]);
    ui.endForegroundPayment();
    ui.unlockMutex();
    await bg;
    expect(order).toEqual(["fg", "bg"]);
    ui.endForegroundPayment(); // never below zero
    expect(ui.foregroundPaymentRequests).toBe(0);
    ui.unlockMutex();
  });
});

describe("formatting", () => {
  it("hides balances, and falls back for units Intl doesn't know", () => {
    const ui = useUiStore();
    expect(ui.formatCurrency(1500, "msat")).toContain("msat");
    expect(ui.formatCurrency(250, "usd")).toMatch(/2\.50/);
    expect(ui.formatCurrency(5, "notacurrency!")).toBe("5 notacurrency!");
    expect(ui.formatCurrency(5, undefined as any)).toBeTruthy();
    ui.hideBalance = true;
    expect(ui.formatCurrency(5, "sat")).toBe("****");
    expect(ui.formatCurrency(5, "sat", true)).not.toBe("****");
    ui.hideBalance = false;
    // History and Redemptions live in the menu now: old tabs open Mines.
    ui.setTab("history");
    expect(ui.tab).toBe("mines");
    ui.setTab("pools");
    expect(ui.tab).toBe("pools");
  });

  it("gives a short ticker for the active unit", () => {
    const ms = useMintsStore();
    ms.activeUnit = "usd";
    expect(useUiStore().tickerShort).toBe("USD");
    ms.activeUnit = "sat";
    useSettingsStore().moneyUnit = "sat" as any;
    expect(useUiStore().tickerShort).toBeTruthy();
  });
});

describe("device features", () => {
  it("reads the clipboard and vibrates on web and in the app", async () => {
    const ui = useUiStore();
    const readText = vi.fn(async () => "from-web");
    const vibrate = vi.fn();
    vi.stubGlobal("navigator", {
      ...navigator,
      clipboard: { readText },
      vibrate,
      language: "en-US",
    });
    expect(await ui.pasteFromClipboard()).toBe("from-web");
    await ui.vibrate();
    expect(vibrate).toHaveBeenCalledWith(200);
    (window as any).Capacitor = { getPlatform: () => "android" };
    expect(await ui.pasteFromClipboard()).toBe("from-app");
    await ui.vibrate();
    expect(cap.vibrate).toHaveBeenCalledWith({ duration: 200 });
    expect(ui.ndefSupported).toBe(false);
    (window as any).Capacitor = { getPlatform: () => "web" };
    expect(typeof ui.ndefSupported).toBe("boolean");
  });

  it("loads and removes the debug console", () => {
    const ui = useUiStore();
    // Keep the script out of the page: the test must not fetch eruda.
    const added: HTMLScriptElement[] = [];
    const append = vi
      .spyOn(document.body, "appendChild")
      .mockImplementation((n: any) => (added.push(n), n));
    ui.showDebugConsole = false;
    ui.enableDebugConsole(); // off: does nothing
    expect(added).toEqual([]);
    ui.toggleDebugConsole();
    expect(added[0].src).toContain("eruda");
    (globalThis as any).eruda = { init: vi.fn() };
    added[0].onload!(new Event("load"));
    expect((globalThis as any).eruda.init).toHaveBeenCalled();
    append.mockRestore();
    const el = document.createElement("div");
    el.id = "eruda";
    document.body.appendChild(el);
    ui.toggleDebugConsole();
    expect(document.querySelector("#eruda")).toBe(null);
  });
});
