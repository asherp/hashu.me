// Wallet system notifications (issue #43): off until turned on, one toggle
// per kind, only while the wallet is in the background.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import {
  mineHost,
  notifyPermission,
  useWalletNotificationsStore,
  walletInFront,
} from "src/stores/walletNotifications";
import { useUiStore } from "src/stores/ui";

const shown: any[] = [];

function stubNotification(permission: string, request = permission) {
  const N: any = vi.fn(function (this: any, title: string, opts: any) {
    shown.push([title, opts, "page"]);
    this.close = vi.fn();
    N.last = this;
  });
  N.permission = permission;
  N.requestPermission = vi.fn(async () => {
    N.permission = request;
    return request;
  });
  vi.stubGlobal("Notification", N);
  return N;
}

function stubWorker(reg: any) {
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { getRegistration: async () => reg },
  });
}

function background(hidden = true) {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(
    hidden ? "hidden" : "visible"
  );
  vi.spyOn(document, "hasFocus").mockReturnValue(!hidden);
}

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
  shown.length = 0;
  stubWorker({
    showNotification: async (t: string, o: any) => shown.push([t, o, "sw"]),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function enabledStore() {
  stubNotification("default", "granted");
  const store = useWalletNotificationsStore();
  await store.setEnabled(true);
  return store;
}

describe("helpers", () => {
  it("reads the browser's permission", () => {
    vi.stubGlobal("Notification", undefined);
    expect(notifyPermission()).toBe("unsupported");
    stubNotification("denied");
    expect(notifyPermission()).toBe("denied");
  });

  it("tells front from background", () => {
    background(false);
    expect(walletInFront()).toBe(true);
    vi.restoreAllMocks();
    background(true);
    expect(walletInFront()).toBe(false);
  });

  it("names a mine by its host", () => {
    expect(mineHost("https://mint.hashu.io/x")).toBe("mint.hashu.io");
    expect(mineHost("not a url")).toBe("not a url");
    expect(mineHost(undefined)).toBe("");
  });
});

describe("turning them on", () => {
  it("asks the browser, and stays off when refused", async () => {
    const N = stubNotification("default", "denied");
    const store = useWalletNotificationsStore();
    expect(store.enabled).toBe(false);
    await store.setEnabled(true);
    expect(N.requestPermission).toHaveBeenCalled();
    expect(store.enabled).toBe(false);
    expect(store.permission).toBe("denied");
  });

  it("turns on once allowed, and off again", async () => {
    const store = await enabledStore();
    expect(store.enabled).toBe(true);
    expect(store.wants("received")).toBe(true);
    store.redemption = false;
    expect(store.wants("redemption")).toBe(false);
    await store.setEnabled(false);
    expect(store.wants("received")).toBe(false);
  });
});

describe("showing", () => {
  it("shows nothing while the wallet is in front", async () => {
    const store = await enabledStore();
    background(false);
    expect(await store.show("received", "t", "b", "x")).toBe(false);
    expect(shown).toEqual([]);
  });

  it("shows received hashes from the background via the worker", async () => {
    const store = await enabledStore();
    background();
    vi.spyOn(useUiStore(), "formatCurrency").mockReturnValue("8 PiH");
    expect(
      await store.notifyReceived(
        8192,
        "tih",
        "https://mint.hashu.io",
        "q1",
        false
      )
    ).toBe(true);
    expect(shown).toEqual([
      [
        "Received 8 PiH",
        {
          body: "From mint.hashu.io. Open the wallet to claim them.",
          tag: "received:q1",
          badge: "/icons/badge-96x96.png",
          icon: "/icons/icon-192x192.png",
          data: { url: "/" },
        },
        "sw",
      ],
    ]);
    await store.notifyReceived(1, "sat", undefined, "q2");
    expect(shown[1][1].body).toBe("");
  });

  it("shows a finished redemption that opens Redemptions", async () => {
    const store = await enabledStore();
    background();
    vi.spyOn(useUiStore(), "formatCurrency").mockReturnValue("5.78 PiH");
    await store.notifyRedemptionFinished(
      5919,
      "tih",
      "stratum+tcp://stratum.braiins.com:3333",
      "m1"
    );
    expect(shown[0][0]).toBe("Redemption finished");
    expect(shown[0][1]).toMatchObject({
      body: "5.78 PiH redeemed to stratum.braiins.com.",
      tag: "redemption:m1",
      data: { url: "/?list=redemptions" },
    });
    await store.notifyRedemptionFinished(1, "tih", undefined, "m2");
    expect(shown[1][1].body).toBe("5.78 PiH redeemed.");
  });

  it("respects each kind's toggle", async () => {
    const store = await enabledStore();
    background();
    store.received = false;
    expect(await store.notifyReceived(1, "sat", "https://m", "q")).toBe(false);
    expect(shown).toEqual([]);
  });

  it("falls back to a page notification that opens the wallet", async () => {
    const store = await enabledStore();
    background();
    stubWorker(undefined);
    const focus = vi.spyOn(window, "focus").mockImplementation(() => {});
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    await store.show("redemption", "t", "b", "x", "/?list=redemptions");
    expect(shown[0][2]).toBe("page");
    const n = (Notification as any).last;
    n.onclick();
    expect(focus).toHaveBeenCalled();
    expect(n.close).toHaveBeenCalled();
    expect(assign).toHaveBeenCalledWith("/?list=redemptions");
  });

  it("reports a notification the browser refuses", async () => {
    const store = await enabledStore();
    background();
    stubWorker({
      showNotification: async () => {
        throw new Error("no");
      },
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await store.show("received", "t", "b", "x")).toBe(false);
  });
});
