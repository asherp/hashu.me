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
      "/operator/api/expired-pool": { available: true, stalled: null },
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
    expect(snap.expired).toEqual({ available: true, stalled: null });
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
    expect(store.snapshots[m.id]).toMatchObject({
      error: "db down",
      failingSinceMs: NOW,
      failures: 1,
    });
  });

  it("counts failed polls in a row and resets when the mine answers", async () => {
    let up = true;
    routes({
      "POST /operator/api/session": session,
      "/operator/api/operator": () =>
        up
          ? new Response(JSON.stringify({ mint: {} }))
          : new Response("{}", { status: 502 }),
      "/operator/api/hashrate": {},
    });
    const store = useOperatorStore();
    const m = await store.addOperatorMint("mint.example", "a", "b");
    expect(store.snapshots[m.id]).toMatchObject({
      failures: 0,
      okSinceMs: NOW,
    });
    up = false;
    vi.setSystemTime(NOW + 20_000);
    await store.refresh(m.id);
    vi.setSystemTime(NOW + 40_000);
    await store.refresh(m.id);
    expect(store.snapshots[m.id]).toMatchObject({
      failures: 2,
      failingSinceMs: NOW + 20_000,
      op: { mint: {} },
    });
    up = true;
    vi.setSystemTime(NOW + 60_000);
    await store.refresh(m.id);
    expect(store.snapshots[m.id]).toMatchObject({
      failures: 0,
      failingSinceMs: undefined,
      okSinceMs: NOW + 60_000,
    });
    vi.setSystemTime(NOW + 80_000);
    await store.refresh(m.id);
    expect(store.snapshots[m.id].okSinceMs).toBe(NOW + 60_000);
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

  describe("when a mine can't be reached", () => {
    const MIN = 60_000;
    const mine = {
      id: "o",
      kind: "operator",
      label: "Mine",
      api: "https://o/operator",
      mintUrl: "https://o",
      token: "t",
      addedMs: 0,
    } as any;
    const good = { op: {}, inbox: { unread: 1 }, okSinceMs: NOW - 60 * MIN };
    const down = (forMs: number, failures = 3) => ({
      ...good,
      error: "timeout",
      failingSinceMs: NOW - forMs,
      failures,
    });
    const titles = (shown: any[]) => shown.map((s) => s[0]);

    it("waits for a sustained outage and doesn't repeat old alerts", async () => {
      const shown = withNotifications("granted");
      const store = useOperatorStore();
      store.notify = true;
      store.mints = [mine];
      store.snapshots = { o: good };
      store.notifyNew();
      await flush();
      expect(titles(shown)).toEqual([
        "Mine: No rigs connected",
        "Mine: 1 unread message",
      ]);
      // A blip: nothing new, and the old alerts stay remembered.
      store.snapshots = { o: down(20_000, 1) };
      store.notifyNew();
      await flush();
      expect(shown).toHaveLength(2);
      // Down for real.
      store.snapshots = { o: down(2 * MIN) };
      store.notifyNew();
      await flush();
      expect(titles(shown).at(-1)).toBe("Mine: Can't reach the mine");
      expect(store.notified).toContain("o:no-rigs");
      // Back: the alerts it had before don't fire again.
      store.snapshots = { o: { ...good, okSinceMs: NOW } };
      store.notifyNew();
      await flush();
      expect(shown).toHaveLength(3);
      // Down again within 10 minutes: same outage, no second alert.
      store.snapshots = { o: down(3 * MIN) };
      store.notifyNew();
      await flush();
      expect(shown).toHaveLength(3);
    });

    it("alerts again once the mine was back for 10 minutes", async () => {
      const shown = withNotifications("granted");
      const store = useOperatorStore();
      store.notify = true;
      store.mints = [mine];
      store.notified = ["o:unreachable", "o:no-rigs", "o:unread:1"];
      store.snapshots = { o: { ...good, okSinceMs: NOW - 5 * MIN } };
      store.notifyNew();
      expect(store.notified).toContain("o:unreachable");
      store.snapshots = { o: { ...good, okSinceMs: NOW - 10 * MIN } };
      store.notifyNew();
      expect(store.notified).not.toContain("o:unreachable");
      store.snapshots = { o: down(2 * MIN) };
      store.notifyNew();
      await flush();
      expect(titles(shown)).toEqual(["Mine: Can't reach the mine"]);
    });

    it("doesn't notify for a mine that never answered yet", async () => {
      const shown = withNotifications("granted");
      const store = useOperatorStore();
      store.notify = true;
      store.mints = [mine];
      store.snapshots = {
        o: { error: "timeout", failingSinceMs: NOW, failures: 1 },
      };
      store.notifyNew();
      await flush();
      expect(shown).toEqual([]);
      expect(store.notified).toEqual([]);
    });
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
