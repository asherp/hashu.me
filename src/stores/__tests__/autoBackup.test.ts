import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

const wallet = vi.hoisted(() => ({
  mnemonic: "seed words",
  seed: new Uint8Array(64).fill(3),
}));
const history = vi.hoisted(() => ({ refreshFromDexie: vi.fn() }));
vi.mock("src/stores/paymentHistory", () => ({
  usePaymentHistoryStore: () => history,
}));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet }));
const storage = vi.hoisted(() => ({
  sealWalletState: vi.fn(async () => "sealed"),
}));
vi.mock("src/stores/storage", () => ({ useStorageStore: () => storage }));
// Handles can't be cloned into fake-indexeddb: keep them in memory.
const kept = vi.hoisted(() => new Map<string, any>());
const changes = vi.hoisted(() => ({ next: null as null | (() => void) }));
const db = vi.hoisted(() => {
  const table = (pk: string) => {
    const rows = new Map<string, any>();
    return {
      rows,
      bulkGet: async (keys: string[]) => keys.map((k) => rows.get(k)),
      bulkAdd: async (rs: any[]) => rs.forEach((r) => rows.set(r[pk], r)),
    };
  };
  return {
    paymentHistory: table("id"),
    mintQuotes: table("quote"),
    meltQuotes: table("quote"),
    ecashHistory: table("id"),
  };
});
vi.mock("src/stores/dexie", () => ({ cashuDb: db }));
vi.mock("dexie", async (orig) => {
  const real = await orig<any>();
  class Fake {
    version() {
      return {
        stores: () => {
          (this as any).handles = {
            get: async (id: string) => kept.get(id),
            put: async (r: any) => void kept.set(r.id, r),
            delete: async (id: string) => void kept.delete(id),
          };
        },
      };
    }
  }
  return {
    ...real,
    default: Fake,
    liveQuery: () => ({
      subscribe: (o: any) => {
        changes.next = o.next;
        o.next();
        return { unsubscribe: () => (changes.next = null) };
      },
    }),
  };
});

const {
  useAutoBackupStore,
  fileSaveSupported,
  existingBackup,
  DEBOUNCE_MS,
  STALE_MS,
} = await import("src/stores/autoBackup");
const { sealBackup } = await import("src/js/backup-file");

function fakeHandle(perm: "granted" | "prompt" = "granted") {
  const written: string[] = [];
  const h = {
    name: "hashu-wallet-backup.json",
    perm,
    queryPermission: vi.fn(async () => h.perm),
    requestPermission: vi.fn(async () => (h.perm = "granted")),
    createWritable: vi.fn(async () => ({
      write: async (d: string) => void written.push(d),
      close: async () => undefined,
    })),
    written,
  };
  return h;
}

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  kept.clear();
  wallet.mnemonic = "seed words";
  Object.values(db).forEach((t) => t.rows.clear());
  history.refreshFromDexie.mockClear();
  storage.sealWalletState.mockClear();
});
afterEach(() => {
  useAutoBackupStore().stop();
  delete (window as any).showSaveFilePicker;
  vi.useRealTimers();
});

describe("automatic backup", () => {
  it("knows where the browser can save on its own", () => {
    expect(fileSaveSupported({})).toBe(false);
    expect(fileSaveSupported({ showSaveFilePicker: () => 0 })).toBe(true);
    expect(useAutoBackupStore().supported).toBe(false);
  });

  it("picks a file once, writes it, and rewrites after History changes", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const h = fakeHandle();
    (window as any).showSaveFilePicker = vi.fn(async () => h);
    const s = useAutoBackupStore();
    expect(s.supported).toBe(true);
    expect(await s.choose()).toBe(true);
    expect(s.on).toBe(true);
    expect(s.fileName).toBe("hashu-wallet-backup.json");
    expect(h.written).toEqual(["sealed"]);
    expect(s.lastAt).toBeGreaterThan(0);
    // A change waits, then writes once.
    changes.next!();
    changes.next!();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(h.written).toHaveLength(2);
  });

  it("suggests a dev- file name in the dev wallet only", async () => {
    const picker = vi.fn(async () => fakeHandle());
    (window as any).showSaveFilePicker = picker;
    await useAutoBackupStore().choose();
    expect(picker.mock.calls[0][0].suggestedName).toBe(
      "hashu-wallet-backup.json"
    );
    process.env.HASHU_CHANNEL = "dev";
    try {
      await useAutoBackupStore().choose();
    } finally {
      delete process.env.HASHU_CHANNEL;
    }
    expect(picker.mock.calls[1][0].suggestedName).toBe(
      "dev-hashu-wallet-backup.json"
    );
  });

  it("cancelled picker: nothing changes", async () => {
    (window as any).showSaveFilePicker = vi.fn(async () => {
      throw new Error("AbortError");
    });
    const s = useAutoBackupStore();
    expect(await s.choose()).toBe(false);
    expect(s.on).toBe(false);
  });

  it("on a later launch: writes when stale, asks again when the browser forgot", async () => {
    (window as any).showSaveFilePicker = () => 0;
    const h = fakeHandle("prompt");
    kept.set("file", { id: "file", handle: h });
    localStorage.setItem("hashu.autoBackup.fileName", "b.json");
    const s = useAutoBackupStore();
    s.lastAt = Date.now() - STALE_MS - 1;
    await s.start();
    expect(s.needsPermission).toBe(true);
    expect(h.written).toHaveLength(0);
    await s.allow();
    expect(s.needsPermission).toBe(false);
    expect(h.written).toEqual(["sealed"]);
    // Fresh: start doesn't write again.
    s.stop();
    await s.start();
    expect(h.written).toHaveLength(1);
  });

  it("keeps the error and turns off cleanly", async () => {
    const h = fakeHandle();
    h.createWritable = vi.fn(async () => {
      throw new Error("disk full");
    });
    kept.set("file", { id: "file", handle: h });
    localStorage.setItem("hashu.autoBackup.fileName", "b.json");
    const s = useAutoBackupStore();
    expect(await s.write()).toBe(false);
    expect(s.error).toBe("disk full");
    await s.turnOff();
    expect(s.on).toBe(false);
    expect(kept.size).toBe(0);
    expect(await s.write()).toBe(false);
  });

  it("does nothing without a seed or when off", async () => {
    const h = fakeHandle();
    kept.set("file", { id: "file", handle: h });
    wallet.mnemonic = "";
    const s = useAutoBackupStore();
    expect(await s.write()).toBe(false);
    await s.start(); // off: no file name
    expect(changes.next).toBe(null);
    expect(h.written).toHaveLength(0);
  });

  it("reads what the picked file already holds", async () => {
    const data = { "cashu.dexie.db.paymentHistory": '[{"id":"r1"}]' };
    expect(await existingBackup("", wallet.seed)).toEqual({});
    expect(await existingBackup("notes", wallet.seed)).toEqual({});
    expect(
      await existingBackup(
        await sealBackup(data, { seed: wallet.seed }),
        wallet.seed
      )
    ).toEqual(data);
    // Another wallet's, or a password's: can't open, must not overwrite.
    expect(
      await existingBackup(
        await sealBackup(data, { seed: new Uint8Array(64).fill(9) }),
        wallet.seed
      )
    ).toBeNull();
    expect(
      await existingBackup(
        await sealBackup(data, { password: "pw" }, 1),
        wallet.seed
      )
    ).toBeNull();
    // The old plain file.
    const plain = JSON.stringify({ "cashu.mints": "[]", ...data });
    expect(await existingBackup(plain, wallet.seed)).toMatchObject(data);
  });

  it("adds the file's History before rewriting it, never dropping rows", async () => {
    const h: any = fakeHandle();
    const text = await sealBackup(
      {
        "cashu.dexie.db.paymentHistory": JSON.stringify([
          { id: "r1", quote: "m1", status: "paid" },
        ]),
        "cashu.dexie.db.ecashHistory": JSON.stringify([{ id: "e1" }]),
      },
      { seed: wallet.seed }
    );
    h.getFile = async () => ({ text: async () => text });
    kept.set("file", { id: "file", handle: h });
    const s = useAutoBackupStore();
    expect(await s.write()).toBe(true);
    expect(db.paymentHistory.rows.get("r1")?.quote).toBe("m1");
    expect(db.ecashHistory.rows.has("e1")).toBe(true);
    expect(history.refreshFromDexie).toHaveBeenCalledTimes(1);
    expect(h.written).toEqual(["sealed"]);
  });

  it("won't overwrite another wallet's backup", async () => {
    const h: any = fakeHandle();
    const text = await sealBackup(
      { a: "b" },
      { seed: new Uint8Array(64).fill(9) }
    );
    h.getFile = async () => ({ text: async () => text });
    kept.set("file", { id: "file", handle: h });
    const s = useAutoBackupStore();
    expect(await s.write()).toBe(false);
    expect(s.error).toBe("other_backup");
    expect(h.written).toHaveLength(0);
  });

  it("notices when the browser cleared the link to the file", async () => {
    localStorage.setItem("hashu.autoBackup.fileName", "b.json");
    const s = useAutoBackupStore();
    expect(await s.loadHandle()).toBeNull();
    expect(s.needsFile).toBe(true);
    expect(await s.write()).toBe(false);
    const h = fakeHandle();
    (window as any).showSaveFilePicker = vi.fn(async () => h);
    expect(await s.choose()).toBe(true);
    expect(s.needsFile).toBe(false);
    s.needsFile = true;
    await s.turnOff();
    expect(s.needsFile).toBe(false);
  });
});
