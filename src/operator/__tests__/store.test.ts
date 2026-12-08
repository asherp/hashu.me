import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useOperatorStore } from "../store";

const NOW = 1_800_000_000_000;

/** Routes fetch by path; values are bodies, Responses or functions. */
function routes(table: Record<string, any>) {
  const calls: Array<{ url: string; init: any }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: any) => {
      calls.push({ url, init });
      const path = new URL(url).pathname;
      const key = `${init?.method ?? "GET"} ${path}`;
      const v = table[key] ?? table[path];
      if (v === undefined) return new Response("", { status: 404 });
      if (typeof v === "function") return v(url, init);
      if (v instanceof Response) return v.clone();
      return new Response(JSON.stringify(v));
    })
  );
  return calls;
}

const session = { token: "t1", user: "admin", expires_in_s: 3600 };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("operator mints", () => {
  it("signs in, polls and takes the mine's own name", async () => {
    const calls = routes({
      "POST /operator/api/session": session,
      "/operator/api/operator": { mint: { name: "Hashu" } },
      "/operator/api/inbox": new Response("", { status: 500 }),
      "/operator/api/hashrate": { samples: [] },
    });
    const store = useOperatorStore();
    const m = await store.addOperatorMint("mint.example", "admin", "pw");
    expect(m).toMatchObject({
      kind: "operator",
      api: "https://mint.example/operator",
      mintUrl: "https://mint.example",
      token: "t1",
      user: "admin",
      tokenExpiresMs: NOW + 3600e3,
      label: "Hashu",
    });
    const snap = store.snapshots[m.id];
    expect(snap).toMatchObject({
      op: { mint: { name: "Hashu" } },
      updatedMs: NOW,
    });
    expect(snap.inbox).toBeUndefined();
    const hr = calls.find((c) => c.url.includes("/api/hashrate"))!;
    expect(hr.url).toContain(`since=${NOW - 6 * 60_000}`);
    expect(store.byId(m.id)).toEqual(m);

    // Signing in again updates the same entry.
    const again = await store.addOperatorMint("mint.example", "admin", "pw");
    expect(again.id).toBe(m.id);
    expect(store.mints).toHaveLength(1);
  });

  it("marks a mint signed out when its token is refused", async () => {
    routes({
      "POST /operator/api/session": session,
      "/operator/api/operator": new Response("", { status: 401 }),
      "/operator/api/hashrate": {},
    });
    const store = useOperatorStore();
    const m = await store.addOperatorMint("mint.example", "a", "b");
    expect(store.snapshots[m.id]).toMatchObject({
      signedOut: true,
      error: expect.stringMatching(/Sign in again/),
    });
    expect(store.alerts[m.id][0].id).toBe("signed-out");
    expect(store.alertCount).toBe(1);

    m.token = undefined;
    await store.refresh(m.id);
    expect(store.snapshots[m.id].signedOut).toBe(true);
    await store.refresh("missing");
  });

  it("keeps other errors as they are", async () => {
    routes({
      "POST /operator/api/session": session,
      "/operator/api/operator": new Response(
        JSON.stringify({ error: "db down" }),
        {
          status: 500,
        }
      ),
      "/operator/api/hashrate": {},
    });
    const store = useOperatorStore();
    const m = await store.addOperatorMint("mint.example", "a", "b");
    expect(store.snapshots[m.id]).toMatchObject({ error: "db down" });
  });

  it("signs out, telling the mine to end the session", async () => {
    const calls = routes({
      "POST /operator/api/session": session,
      "/operator/api/operator": {},
      "/operator/api/hashrate": {},
      "DELETE /operator/api/session": new Response(null, { status: 204 }),
    });
    const store = useOperatorStore();
    const m = await store.addOperatorMint("mint.example", "a", "b");
    await store.signOut(m.id);
    expect(calls.at(-1)).toMatchObject({
      url: "https://mint.example/operator/api/session",
      init: { method: "DELETE" },
    });
    expect(store.mints).toEqual([]);
    expect(store.snapshots[m.id]).toBeUndefined();
  });
});

describe("supplier mints", () => {
  it("signs in with the dashboard key and polls status and settings", async () => {
    routes({
      "/api/settings": { ask: 1 },
      "/api/supplier": {
        name: "Rig Co",
        mint_url: "https://rig.hashu.io",
        selling: false,
      },
    });
    const store = useOperatorStore();
    const m = await store.addSupplierMint("rig.hashu.io", " key ");
    expect(m).toMatchObject({
      kind: "supplier",
      label: "Rig Co",
      key: "key",
      mintUrl: "https://rig.hashu.io",
    });
    expect(store.snapshots[m.id].settings).toEqual({ ask: 1 });
    expect(store.alertCount).toBe(1);
    const again = await store.addSupplierMint("rig.hashu.io", "key2");
    expect(again.id).toBe(m.id);
    expect(again.key).toBe("key2");
    // No session to end for a supplier mint.
    await store.signOut(m.id);
    expect(store.mints).toEqual([]);
  });

  it("says when the key is refused", async () => {
    const store = useOperatorStore();
    store.mints = [
      {
        id: "s",
        kind: "supplier",
        label: "S",
        api: "https://s",
        mintUrl: "https://s",
        key: "k",
        addedMs: 0,
      },
    ];
    routes({
      "/api/supplier": new Response("", { status: 401 }),
      "/api/settings": {},
    });
    await store.refreshAll();
    expect(store.snapshots.s.error).toBe("The dashboard key was refused.");
  });
});

describe("notifications", () => {
  function withNotifications(permission: string, viaWorker = false) {
    const shown: any[] = [];
    const N: any = vi.fn(function (this: any, title: string, opts: any) {
      shown.push([title, opts]);
      this.close = vi.fn();
      N.last = this;
    });
    N.permission = permission;
    vi.stubGlobal("Notification", N);
    const reg = viaWorker
      ? { showNotification: (t: string, o: any) => shown.push([t, o, "sw"]) }
      : undefined;
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { getRegistration: async () => reg },
    });
    return shown;
  }
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it("notifies each new warning once, and again after it clears", async () => {
    const shown = withNotifications("granted");
    const store = useOperatorStore();
    store.notify = true;
    store.mints = [
      {
        id: "s",
        kind: "supplier",
        label: "Rig Co",
        api: "https://s",
        mintUrl: "https://s",
        key: "k",
        addedMs: 0,
      },
    ];
    store.snapshots = { s: { supplier: { selling: false } } };
    store.notifyNew();
    await flush();
    expect(shown).toEqual([
      [
        "Rig Co: Not selling",
        {
          body: "Set an ask price to sell.",
          tag: "s:not-selling",
          badge: "/icons/badge-96x96.png",
          data: { url: "/mint/s" },
        },
      ],
    ]);
    store.notifyNew();
    await flush();
    expect(shown).toHaveLength(1);
    store.snapshots = { s: { supplier: { selling: true } } };
    store.notifyNew();
    expect(store.notified).toEqual([]);
  });

  it("uses the service worker when there is one", async () => {
    const shown = withNotifications("granted", true);
    const store = useOperatorStore();
    store.notify = true;
    store.mints = [
      {
        id: "s",
        kind: "supplier",
        label: "S",
        api: "https://s",
        mintUrl: "https://s",
        key: "k",
        addedMs: 0,
      },
    ];
    store.snapshots = { s: { supplier: { selling: false } } };
    store.notifyNew();
    await flush();
    expect(shown[0][2]).toBe("sw");
    expect(shown[0][1].data).toEqual({ url: "/mint/s" });
  });

  it("opens the mine's page when a window notification is clicked", async () => {
    withNotifications("granted");
    const focus = vi.spyOn(window, "focus").mockImplementation(() => {});
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    const store = useOperatorStore();
    store.notify = true;
    store.mints = [
      {
        id: "a b",
        kind: "supplier",
        label: "S",
        api: "https://s",
        mintUrl: "https://s",
        key: "k",
        addedMs: 0,
      },
    ];
    store.snapshots = { "a b": { supplier: { selling: false } } };
    store.notifyNew();
    await flush();
    const n = (Notification as any).last;
    n.onclick();
    expect(focus).toHaveBeenCalled();
    expect(n.close).toHaveBeenCalled();
    expect(assign).toHaveBeenCalledWith("/mint/a%20b");
    focus.mockRestore();
  });

  it("doesn't notify a brief outage, nor old alerts again after it", async () => {
    const shown = withNotifications("granted");
    const store = useOperatorStore();
    store.notify = true;
    store.mints = [
      {
        id: "s",
        kind: "supplier",
        label: "S",
        api: "https://s",
        mintUrl: "https://s",
        key: "k",
        addedMs: 0,
      },
    ];
    store.snapshots = { s: { supplier: { selling: false } } };
    store.notifyNew();
    await flush();
    expect(shown).toHaveLength(1);
    // A poll fails: a blip, so no alert, and the old one stays notified.
    routes({ "/api/supplier": new Response("", { status: 502 }) });
    await store.refreshAll();
    await flush();
    const since = store.snapshots.s.errorSinceMs;
    expect(since).toBeGreaterThan(0);
    expect(store.alerts.s[0].id).toBe("reconnecting");
    expect(shown).toHaveLength(1);
    expect(store.notified).toContain("s:not-selling");
    // Still failing: the first failure's time is kept.
    await store.refreshAll();
    expect(store.snapshots.s.errorSinceMs).toBe(since);
    // Back: the old alert doesn't notify again.
    routes({ "/api/supplier": { selling: false }, "/api/settings": {} });
    await store.refreshAll();
    await flush();
    expect(store.snapshots.s.errorSinceMs).toBeUndefined();
    expect(shown).toHaveLength(1);
  });

  it("notifies once a mine stays unreachable", async () => {
    const shown = withNotifications("granted");
    const store = useOperatorStore();
    store.notify = true;
    store.mints = [
      {
        id: "s",
        kind: "supplier",
        label: "S",
        api: "https://s",
        mintUrl: "https://s",
        key: "k",
        addedMs: 0,
      },
    ];
    store.snapshots = {
      s: { error: "down", errorSinceMs: Date.now() - 10 * 60_000 },
    };
    store.notifyNew();
    await flush();
    expect(shown.map((x) => x[0])).toEqual(["S: Can't reach the mine"]);
  });

  it("stays quiet when off or not allowed", () => {
    const shown = withNotifications("denied");
    const store = useOperatorStore();
    store.notifyNew();
    store.notify = true;
    store.mints = [
      {
        id: "s",
        kind: "supplier",
        label: "S",
        api: "https://s",
        mintUrl: "https://s",
        key: "k",
        addedMs: 0,
      },
    ];
    store.snapshots = { s: { supplier: { selling: false } } };
    store.notifyNew();
    expect(shown).toEqual([]);
  });
});
