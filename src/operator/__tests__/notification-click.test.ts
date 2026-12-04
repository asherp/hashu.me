// public-operator/notification-click.js runs inside the operator's service
// worker: tapping an alert must open or focus the app on that mine's page.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";

const SRC = readFileSync(
  resolve(__dirname, "../../../public-operator/notification-click.js"),
  "utf8"
);
const ORIGIN = "https://ops.example";

function worker(windows: any[]) {
  let handler: any;
  const clients = {
    matchAll: vi.fn(async () => windows),
    openWindow: vi.fn(async (url: string) => ({ url })),
  };
  const self = {
    location: { origin: ORIGIN },
    clients,
    addEventListener: (type: string, fn: any) => {
      expect(type).toBe("notificationclick");
      handler = fn;
    },
  };
  vm.runInNewContext(SRC, { self, URL, Promise });
  async function click(data?: any) {
    let wait: Promise<any> = Promise.resolve();
    const notification = { data, close: vi.fn() };
    handler({ notification, waitUntil: (p: Promise<any>) => (wait = p) });
    const result = await wait;
    return { notification, result };
  }
  return { clients, click };
}

function win(url: string, focusReturns: "self" | "null" = "self") {
  const w: any = { url, navigate: vi.fn(async (u: string) => ({ url: u })) };
  w.focus = vi.fn(async () => (focusReturns === "self" ? w : null));
  return w;
}

describe("operator notification click", () => {
  it("opens a new window on the mine's page when none is open", async () => {
    const { clients, click } = worker([win("https://elsewhere.example/")]);
    const { notification } = await click({ url: "/mint/abc" });
    expect(notification.close).toHaveBeenCalled();
    expect(clients.matchAll).toHaveBeenCalledWith({
      type: "window",
      includeUncontrolled: true,
    });
    expect(clients.openWindow).toHaveBeenCalledWith(`${ORIGIN}/mint/abc`);
  });

  it("opens the home page when the notification has no url", async () => {
    const { clients, click } = worker([]);
    await click();
    expect(clients.openWindow).toHaveBeenCalledWith(`${ORIGIN}/`);
  });

  it("focuses an open window and moves it to the mine's page", async () => {
    const w = win(`${ORIGIN}/settings`);
    const { clients, click } = worker([w]);
    await click({ url: "/mint/abc" });
    expect(w.focus).toHaveBeenCalled();
    expect(w.navigate).toHaveBeenCalledWith(`${ORIGIN}/mint/abc`);
    expect(clients.openWindow).not.toHaveBeenCalled();
  });

  it("only focuses a window already on that page", async () => {
    const w = win(`${ORIGIN}/mint/abc`, "null");
    const { click } = worker([w]);
    const { result } = await click({ url: "/mint/abc" });
    expect(w.focus).toHaveBeenCalled();
    expect(w.navigate).not.toHaveBeenCalled();
    expect(result).toBe(w);
  });
});
