// hashu.me: encrypted history backup on Nostr relays (see
// src/js/history-backup.ts). Saved a little after every change to
// History, on by default; restored from Settings > Backup & Restore or the
// lost-data banner.
import { defineStore } from "pinia";
import { useLocalStorage } from "@vueuse/core";
import { liveQuery, type Subscription } from "dexie";
import { sha256 } from "@noble/hashes/sha256";
import { SimplePool, finalizeEvent } from "nostr-tools";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";
import { cashuDb } from "src/stores/dexie";
import { useWalletStore } from "src/stores/wallet";
import { useSettingsStore } from "src/stores/settings";
import { useStorageStore } from "src/stores/storage";
import {
  BACKUP_KIND,
  backupKeys,
  backupPayload,
  dTag,
  historyRows,
  openChunks,
  openManifest,
  safeToPublish,
  seal,
  type BackupKeys,
  type Manifest,
} from "src/js/history-backup";

/** Wait after a History change before saving: changes come in bursts. */
export const DEBOUNCE_MS = 15_000;
/** Save at start when the last backup is older than this. */
export const STALE_MS = 24 * 3600 * 1000;

export type BackupEvent = {
  kind: number;
  content: string;
  tags: string[][];
  created_at: number;
};

/** How the store reaches relays (swapped out in tests). */
export type RelayIO = {
  /** Publish signed events; returns how many relays took each. */
  publish(
    relays: string[],
    privateKey: string,
    events: BackupEvent[]
  ): Promise<number[]>;
  /** Newest event per `d` tag among `dTags`, by `author`. */
  fetch(
    relays: string[],
    author: string,
    dTags: string[]
  ): Promise<Map<string, { content: string; created_at: number }>>;
};

/** Longest wait for one relay to take or answer anything. */
export const RELAY_TIMEOUT_MS = 8_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error("relay timeout")), ms)
    ),
  ]);
}

/** Relays through nostr-tools. Each relay gets its own timeout, so one
 * that is down or slow never holds the backup up. */
export const poolRelayIO: RelayIO = {
  async publish(relays, privateKey, events) {
    const pool = new SimplePool();
    try {
      const key = hexToBytes(privateKey);
      return await Promise.all(
        events.map(async (e) => {
          const signed = finalizeEvent({ ...e }, key);
          const results = await Promise.allSettled(
            pool
              .publish(relays, signed)
              .map((p) => withTimeout(p, RELAY_TIMEOUT_MS))
          );
          return results.filter((r) => r.status === "fulfilled").length;
        })
      );
    } finally {
      pool.close(relays);
    }
  },
  async fetch(relays, author, dTags) {
    const pool = new SimplePool();
    try {
      const events = await pool.querySync(
        relays,
        { kinds: [BACKUP_KIND], authors: [author], "#d": dTags },
        { maxWait: RELAY_TIMEOUT_MS }
      );
      const out = new Map<string, { content: string; created_at: number }>();
      for (const e of events) {
        const d = e.tags.find((t) => t[0] === "d")?.[1];
        if (!d) continue;
        if ((out.get(d)?.created_at ?? -1) < e.created_at) {
          out.set(d, { content: e.content, created_at: e.created_at });
        }
      }
      return out;
    } finally {
      pool.close(relays);
    }
  },
};

export type BackupResult = "saved" | "unchanged" | "blocked" | "off";

export const useHistoryBackupStore = defineStore("historyBackup", {
  state: () => ({
    enabled: useLocalStorage<boolean>("hashu.historyBackup.enabled", true),
    /** When the last backup reached a relay (ms), 0 = never. */
    lastBackupAt: useLocalStorage<number>("hashu.historyBackup.lastAt", 0),
    /** Hash of what was last saved, to skip saving the same again. */
    lastHash: useLocalStorage<string>("hashu.historyBackup.lastHash", ""),
    /** The relays hold a fuller backup than this wallet: not overwritten
     * until the user restores or saves anyway. */
    remoteAhead: false,
    /** Rows in the relays' backup, when known. */
    remoteRows: null as number | null,
    busy: false,
    io: poolRelayIO as RelayIO,
    timer: null as ReturnType<typeof setTimeout> | null,
    sub: null as Subscription | null,
  }),
  actions: {
    keys(): BackupKeys {
      return backupKeys(useWalletStore().seed);
    },
    relays(): string[] {
      return [...(useSettingsStore().defaultNostrRelays ?? [])];
    },
    /** The relays' newest manifest for this seed, if any. */
    async remoteManifest(keys = this.keys()): Promise<Manifest | null> {
      const d = dTag(keys, null);
      const got = await this.io.fetch(this.relays(), keys.publicKey, [d]);
      const e = got.get(d);
      const m = e ? openManifest(e.content, keys) : null;
      this.remoteRows = m?.rows ?? 0;
      return m;
    },
    /**
     * Save History and settings to the relays. `force` saves even when
     * off, unchanged, or over a fuller backup (the user asked).
     */
    async backupNow(force = false): Promise<BackupResult> {
      if (!this.enabled && !force) return "off";
      if (this.busy) return "unchanged";
      const relays = this.relays();
      if (!relays.length) throw new Error("No Nostr relays set");
      this.busy = true;
      try {
        const data = backupPayload(
          await useStorageStore().collectWalletState(false)
        );
        const hash = bytesToHex(
          sha256(new TextEncoder().encode(JSON.stringify(data)))
        );
        if (!force && hash === this.lastHash) return "unchanged";
        const keys = this.keys();
        if (!force) {
          const remote = await this.remoteManifest(keys);
          if (remote && !safeToPublish(historyRows(data), remote.rows)) {
            this.remoteAhead = true;
            return "blocked";
          }
        }
        const sealed = await seal(data, keys);
        const at = sealed.manifest.created_at;
        const events: BackupEvent[] = sealed.chunks.map((content, i) => ({
          kind: BACKUP_KIND,
          content,
          tags: [["d", dTag(keys, i)]],
          created_at: at,
        }));
        // The manifest last: it names chunks that are already there.
        events.push({
          kind: BACKUP_KIND,
          content: sealed.manifestContent,
          tags: [["d", dTag(keys, null)]],
          created_at: at,
        });
        const taken = await this.io.publish(relays, keys.privateKey, events);
        if (taken.length !== events.length || taken.some((n) => n < 1)) {
          throw new Error("No relay took the backup");
        }
        this.lastBackupAt = Date.now();
        this.lastHash = hash;
        this.remoteAhead = false;
        this.remoteRows = sealed.manifest.rows;
        return "saved";
      } finally {
        this.busy = false;
      }
    },
    /** Save a little after History stops changing. */
    schedule() {
      if (!this.enabled) return;
      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        this.timer = null;
        this.backupNow().catch((e) => console.warn("history backup", e));
      }, DEBOUNCE_MS);
    },
    /** Watch History; save after changes, and now if the last is old. */
    start() {
      if (this.sub) return;
      let first = true;
      this.sub = liveQuery(() =>
        Promise.all([
          cashuDb.paymentHistory.toArray(),
          cashuDb.ecashHistory.toArray(),
        ])
      ).subscribe({
        next: () => {
          if (first) {
            first = false;
            if (Date.now() - this.lastBackupAt > STALE_MS) this.schedule();
            return;
          }
          this.schedule();
        },
        error: (e) => console.warn("history backup watch", e),
      });
    },
    stop() {
      this.sub?.unsubscribe();
      this.sub = null;
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
    },
    /**
     * Bring back History and settings from the relays. Returns what was
     * added (null: no backup there). Settings need a reload to apply.
     */
    async restore(): Promise<{
      history: number;
      settings: number;
    } | null> {
      this.busy = true;
      try {
        const keys = this.keys();
        const manifest = await this.remoteManifest(keys);
        if (!manifest) return null;
        const tags = Array.from({ length: manifest.chunks }, (_, i) =>
          dTag(keys, i)
        );
        const got = await this.io.fetch(this.relays(), keys.publicKey, tags);
        const contents = tags
          .map((d) => got.get(d))
          .filter((e) => e && e.created_at === manifest.created_at)
          .map((e) => e!.content);
        const data = await openChunks(manifest, contents, keys);
        const done = await useStorageStore().restoreParts(
          { kind: "wallet", data },
          ["history", "settings"]
        );
        this.remoteAhead = false;
        return { history: done.history, settings: done.settings };
      } finally {
        this.busy = false;
      }
    },
  },
});
