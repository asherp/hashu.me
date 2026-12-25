// Nostr history backup store: saves after changes, never over a fuller
// backup unless asked, restores what it saved. Relays are a fake RelayIO.
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const wallet = vi.hoisted(() => ({ seed: new Uint8Array(64).fill(7) }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet }));
const storage = vi.hoisted(() => ({
  state: {} as Record<string, string>,
  restored: [] as any[],
}));
vi.mock("src/stores/storage", () => ({
  useStorageStore: () => ({
    collectWalletState: vi.fn(async (shares: boolean) => {
      expect(shares).toBe(false);
      return { ...storage.state };
    }),
    restoreParts: vi.fn(async (b: any, parts: string[]) => {
      storage.restored.push({ b, parts });
      return { history: 2, settings: 1, shares: 0 };
    }),
  }),
}));
const notes = vi.hoisted(() => ({
  notify: vi.fn(),
  notifyError: vi.fn(),
  notifySuccess: vi.fn(),
}));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));

const { useHistoryBackupStore, DEBOUNCE_MS } = await import(
  "src/stores/historyBackup"
);
const { useSettingsStore } = await import("src/stores/settings");
const { restoreHistoryFromNostr } = await import("src/js/history-backup-ui");
const { cashuDb } = await import("src/stores/dexie");

/** Relays in memory: newest event per d tag. */
function fakeRelays(take = 1) {
  const events = new Map<string, { content: string; created_at: number }>();
  const io = {
    published: 0,
    publish: vi.fn(async (_r: string[], _k: string, evs: any[]) => {
      io.published++;
      for (const e of evs) {
        if (take > 0) events.set(e.tags[0][1], e);
      }
      return evs.map(() => take);
    }),
    fetch: vi.fn(async (_r: string[], _a: string, tags: string[]) => {
      const out = new Map();
      for (const d of tags) if (events.has(d)) out.set(d, events.get(d));
      return out;
    }),
  };
  return io;
}

const rows = (n: number) =>
  JSON.stringify(Array.from({ length: n }, (_, i) => ({ id: "r" + i })));

beforeEach(() => {
  localStorage.clear();
  storage.state = {
    "cashu.mnemonic": "secret words",
    "cashu.dexie.db.paymentHistory": rows(10),
    "cashu.mints": "[]",
  };
  storage.restored = [];
  useSettingsStore().defaultNostrRelays = ["wss://relay.example"];
  const b = useHistoryBackupStore();
  b.$reset();
  b.enabled = true;
  b.lastBackupAt = 0;
  b.lastHash = "";
  Object.values(notes).forEach((n) => n.mockClear());
});
afterEach(() => {
  useHistoryBackupStore().stop();
  vi.useRealTimers();
});

describe("history backup store", () => {
  it("saves, skips an unchanged copy, and restores it", async () => {
    const b = useHistoryBackupStore();
    const io = fakeRelays();
    b.io = io as any;
    expect(await b.backupNow()).toBe("saved");
    expect(b.lastBackupAt).toBeGreaterThan(0);
    expect(b.remoteRows).toBe(10);
    // Nothing secret went out.
    const sent = io.publish.mock.calls[0][2];
    expect(JSON.stringify(sent)).not.toContain("secret words");
    // The manifest is published last.
    expect(sent).toHaveLength(2);
    expect(await b.backupNow()).toBe("unchanged");
    expect(io.published).toBe(1);

    const done = await b.restore();
    expect(done).toEqual({ history: 2, settings: 1 });
    expect(storage.restored[0].parts).toEqual(["history", "settings"]);
    expect(storage.restored[0].b.data["cashu.dexie.db.paymentHistory"]).toBe(
      rows(10)
    );
    expect(storage.restored[0].b.data["cashu.mnemonic"]).toBeUndefined();
  });

  it("won't overwrite a fuller backup unless asked", async () => {
    const b = useHistoryBackupStore();
    b.io = fakeRelays() as any;
    await b.backupNow();
    // The browser cleared the database: one row rebuilt from chats.
    storage.state["cashu.dexie.db.paymentHistory"] = rows(1);
    expect(await b.backupNow()).toBe("blocked");
    expect(b.remoteAhead).toBe(true);
    expect(await b.backupNow(true)).toBe("saved");
    expect(b.remoteAhead).toBe(false);
    expect(b.remoteRows).toBe(1);
  });

  it("is off when turned off, needs relays, and needs a relay to take it", async () => {
    const b = useHistoryBackupStore();
    b.io = fakeRelays(0) as any;
    b.enabled = false;
    expect(await b.backupNow()).toBe("off");
    b.enabled = true;
    await expect(b.backupNow()).rejects.toThrow("No relay took");
    expect(b.lastBackupAt).toBe(0);
    expect(b.busy).toBe(false);
    useSettingsStore().defaultNostrRelays = [];
    await expect(b.backupNow()).rejects.toThrow("No Nostr relays");
  });

  it("finds nothing to restore on empty relays, or refuses a partial one", async () => {
    const b = useHistoryBackupStore();
    const io = fakeRelays();
    b.io = io as any;
    expect(await b.restore()).toBeNull();
    expect(b.remoteRows).toBe(0);
    await b.backupNow();
    // A chunk from another save doesn't belong.
    const chunkTag = io.publish.mock.calls[0][2][0].tags[0][1];
    const real = io.fetch.getMockImplementation()!;
    io.fetch.mockImplementation(async (r: any, a: any, tags: string[]) => {
      const out = await real(r, a, tags);
      if (out.has(chunkTag))
        out.set(chunkTag, { ...out.get(chunkTag), created_at: 1 });
      return out;
    });
    await expect(b.restore()).rejects.toThrow("incomplete");
    expect(b.busy).toBe(false);
  });

  it("saves a while after History changes", async () => {
    vi.useFakeTimers();
    const b = useHistoryBackupStore();
    const spy = vi.spyOn(b, "backupNow").mockResolvedValue("saved");
    b.lastBackupAt = Date.now();
    b.schedule();
    b.schedule();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS - 1);
    expect(spy).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(spy).toHaveBeenCalledTimes(1);
    b.enabled = false;
    b.schedule();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("watches History once started", async () => {
    const b = useHistoryBackupStore();
    const spy = vi.spyOn(b, "schedule").mockImplementation(() => {});
    b.lastBackupAt = 0; // stale: saves at start
    b.start();
    b.start();
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    await cashuDb.ecashHistory.put({ id: "x" } as any);
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    b.stop();
    await cashuDb.ecashHistory.delete("x");
  });
});

describe("restore action", () => {
  const t = (k: string, v?: any) => (v ? `${k}:${JSON.stringify(v)}` : k);

  it("says what it restored and reloads for settings", async () => {
    const b = useHistoryBackupStore();
    b.io = fakeRelays() as any;
    expect(await restoreHistoryFromNostr(t)).toBeNull();
    expect(notes.notify).toHaveBeenCalledWith("none");
    await b.backupNow();
    const reload = vi.fn();
    expect(await restoreHistoryFromNostr(t, reload)).toBe(2);
    expect(notes.notifySuccess).toHaveBeenCalledWith('restored:{"n":2}');
    expect(reload).toHaveBeenCalled();
  });

  it("reports a failure", async () => {
    const b = useHistoryBackupStore();
    b.io = {
      fetch: vi.fn(async () => {
        throw new Error("relay down");
      }),
    } as any;
    expect(await restoreHistoryFromNostr(t)).toBeNull();
    expect(notes.notifyError).toHaveBeenCalledWith("relay down");
  });
});
