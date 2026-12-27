/**
 * hashu.me: automatic backup to a file the user picks once.
 *
 * Where the browser has the File System Access API (Chrome and Edge on
 * desktop, Chrome 132+ on Android), the user picks a file once; the wallet
 * then rewrites it, locked with the seed (see src/js/backup-file.ts), a
 * little after History changes and at least daily, while it is open.
 * Installed apps keep the permission between launches; otherwise the
 * browser asks again and Settings shows "Allow".
 *
 * Elsewhere (iPhone, Firefox, Safari) only a download works, which needs
 * a tap each time, so the wallet doesn't try.
 */
import { defineStore } from "pinia";
import { useLocalStorage } from "@vueuse/core";
import Dexie, { liveQuery, type Table } from "dexie";
import { cashuDb } from "src/stores/dexie";
import { useStorageStore } from "src/stores/storage";
import { useWalletStore } from "src/stores/wallet";
import { asBackupFile, backupFileName, openBackup } from "src/js/backup-file";
import { parseBackupFile, restoreHistoryRows } from "src/js/backup-restore";
import { normalizeCashuQuoteAmounts } from "src/js/cashu-amount";
import { usePaymentHistoryStore } from "src/stores/paymentHistory";
import { channelFileName } from "src/js/download";

/** Wait after a History change before writing. */
export const DEBOUNCE_MS = 30_000;
/** Write at start when the file is older than this. */
export const STALE_MS = 24 * 60 * 60 * 1000;

type Perm = "granted" | "denied" | "prompt";

/** The parts of a FileSystemFileHandle used here. */
export type FileHandle = {
  name: string;
  queryPermission(o: { mode: "readwrite" }): Promise<Perm>;
  requestPermission(o: { mode: "readwrite" }): Promise<Perm>;
  getFile?(): Promise<{ text(): Promise<string> }>;
  createWritable(): Promise<{
    write(data: string): Promise<void>;
    close(): Promise<void>;
  }>;
};

/**
 * The wallet data in the file's current text: {} for an empty or foreign
 * file, null for a backup this wallet can't open (another seed, or a
 * password), which must not be overwritten.
 */
export async function existingBackup(
  text: string,
  seed: Uint8Array
): Promise<Record<string, string> | null> {
  if (!text.trim()) return {};
  let v: any;
  try {
    v = JSON.parse(text);
  } catch {
    return {};
  }
  const sealed = asBackupFile(v);
  if (sealed) {
    try {
      return await openBackup(sealed, { seed });
    } catch {
      return null;
    }
  }
  const plain = parseBackupFile(text);
  return plain?.kind === "wallet" ? plain.data : {};
}

/** Where the picked file's handle is kept (handles can't go in localStorage). */
class HandleDb extends Dexie {
  handles!: Table<{ id: string; handle: FileHandle }, string>;
  constructor() {
    super("hashu-auto-backup");
    this.version(1).stores({ handles: "id" });
  }
}
let db: HandleDb | null = null;
const handleDb = () => (db ??= new HandleDb());

export function fileSaveSupported(w: any = globalThis): boolean {
  return typeof w?.showSaveFilePicker === "function";
}

let timer: ReturnType<typeof setTimeout> | null = null;
let watch: { unsubscribe(): void } | null = null;

export const useAutoBackupStore = defineStore("autoBackup", {
  state: () => ({
    lastAt: useLocalStorage<number>("hashu.autoBackup.lastAt", 0),
    fileName: useLocalStorage<string>("hashu.autoBackup.fileName", ""),
    /** The browser wants a tap before writing again. */
    needsPermission: false,
    /** On, but the link to the file is gone (the browser cleared the
     * database that kept it): the file must be picked again. */
    needsFile: false,
    busy: false,
    error: "",
    handle: null as FileHandle | null,
  }),
  getters: {
    supported: () => fileSaveSupported(),
    on: (s) => !!s.fileName,
  },
  actions: {
    async loadHandle(): Promise<FileHandle | null> {
      if (this.handle) return this.handle;
      try {
        this.handle = (await handleDb().handles.get("file"))?.handle ?? null;
      } catch (e) {
        console.warn("auto backup handle", e);
      }
      this.needsFile = !!this.fileName && !this.handle;
      return this.handle;
    },
    /** Pick the file (needs a tap), then write it. */
    async choose(): Promise<boolean> {
      const w = window as any;
      let handle: FileHandle;
      try {
        handle = await w.showSaveFilePicker({
          suggestedName: channelFileName(
            backupFileName().replace(/-\d{4}-\d\d-\d\d/, "")
          ),
          types: [
            {
              description: "Wallet backup",
              accept: { "application/json": [".json"] },
            },
          ],
        });
      } catch {
        return false; // cancelled
      }
      this.handle = handle;
      this.fileName = handle.name;
      this.needsFile = false;
      await handleDb().handles.put({ id: "file", handle });
      this.needsPermission = false;
      await this.write();
      this.start();
      return true;
    },
    /** Ask again after the browser dropped the permission (needs a tap). */
    async allow(): Promise<void> {
      const h = await this.loadHandle();
      if (!h) return;
      if ((await h.requestPermission({ mode: "readwrite" })) === "granted") {
        this.needsPermission = false;
        await this.write();
      }
    },
    async turnOff(): Promise<void> {
      this.stop();
      this.handle = null;
      this.fileName = "";
      this.needsPermission = false;
      this.needsFile = false;
      this.error = "";
      await handleDb().handles.delete("file");
    },
    /** Rewrite the file now. False when it couldn't. */
    async write(): Promise<boolean> {
      if (this.busy) return false;
      const h = await this.loadHandle();
      if (!h || !useWalletStore().mnemonic) return false;
      this.busy = true;
      try {
        if ((await h.queryPermission({ mode: "readwrite" })) !== "granted") {
          this.needsPermission = true;
          return false;
        }
        // The file may hold History this wallet lost (e.g. the browser
        // cleared its database, then the file was picked again): add its
        // rows first, so writing never drops them.
        const prev = h.getFile ? await (await h.getFile()).text() : "";
        const data = await existingBackup(prev, useWalletStore().seed);
        if (!data) {
          this.error = "other_backup";
          return false;
        }
        const added = await restoreHistoryRows(
          data,
          cashuDb,
          normalizeCashuQuoteAmounts
        );
        if (added.paymentHistory > 0)
          await usePaymentHistoryStore().refreshFromDexie();
        const text = await useStorageStore().sealWalletState();
        const out = await h.createWritable();
        await out.write(text);
        await out.close();
        this.lastAt = Date.now();
        this.error = "";
        return true;
      } catch (e: any) {
        this.error = String(e?.message ?? e);
        return false;
      } finally {
        this.busy = false;
      }
    },
    schedule() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        this.write();
      }, DEBOUNCE_MS);
    },
    /** Watch History while the wallet is open; write when stale. */
    async start() {
      if (!this.on || !this.supported) return;
      if (!watch) {
        let first = true;
        watch = liveQuery(async () => [
          await cashuDb.paymentHistory.count(),
          await cashuDb.ecashHistory.count(),
          // Status changes too (pending -> paid).
          (await cashuDb.paymentHistory.toArray()).map((r: any) => r.status),
        ]).subscribe({
          next: () => {
            if (first) {
              first = false;
              return;
            }
            this.schedule();
          },
          error: (e: unknown) => console.warn("auto backup watch", e),
        });
      }
      if (Date.now() - (Number(this.lastAt) || 0) > STALE_MS) {
        await this.write();
      }
    },
    stop() {
      watch?.unsubscribe();
      watch = null;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  },
});
