import { describe, expect, it } from "vitest";
import {
  backupKeys,
  backupPayload,
  CHUNK_BYTES,
  dTag,
  historyRows,
  MAX_BYTES,
  openChunks,
  openManifest,
  safeToPublish,
  seal,
} from "src/js/history-backup";

const seed = (b: number) => new Uint8Array(64).fill(b);

describe("history backup", () => {
  it("makes one key per seed and opaque d tags", () => {
    const a = backupKeys(seed(1));
    expect(backupKeys(seed(1))).toEqual(a);
    expect(backupKeys(seed(2)).privateKey).not.toBe(a.privateKey);
    expect(a.publicKey).toMatch(/^[0-9a-f]{64}$/);
    const tags = [dTag(a, null), dTag(a, 0), dTag(a, 1)];
    expect(new Set(tags).size).toBe(3);
    expect(tags.join()).not.toMatch(/hashu|chunk|manifest/);
  });

  it("leaves out secrets, vouchers, shares and its own state", () => {
    const out = backupPayload({
      "cashu.mnemonic": "words",
      "cashu.oldMnemonicCounters": "[]",
      "cashu.dexie.db.proofs": "[]",
      "hashu.dexie.shares": "{}",
      "hashu.historyBackup.lastAt": "1",
      "cashu.dexie.db.paymentHistory": "[]",
      "cashu.mints": "[]",
      odd: 5 as any,
    });
    expect(Object.keys(out).sort()).toEqual([
      "cashu.dexie.db.paymentHistory",
      "cashu.mints",
    ]);
  });

  it("counts history rows", () => {
    expect(
      historyRows({
        "cashu.dexie.db.paymentHistory": "[1,2]",
        "cashu.dexie.db.ecashHistory": "[3]",
      })
    ).toBe(3);
    expect(historyRows({ "cashu.dexie.db.paymentHistory": "nope" })).toBe(0);
    expect(historyRows({})).toBe(0);
  });

  it("seals and opens a backup over several chunks", async () => {
    const keys = backupKeys(seed(3));
    // Random hex barely compresses: several chunks.
    const noise = Array.from({ length: 3 * CHUNK_BYTES }, () =>
      Math.floor(Math.random() * 16).toString(16)
    ).join("");
    const data = {
      "cashu.dexie.db.paymentHistory": JSON.stringify([{ id: "a" }]),
      noise,
    };
    const s = await seal(data, keys, 1700);
    expect(s.chunks.length).toBeGreaterThan(1);
    expect(s.manifest).toMatchObject({ v: 1, created_at: 1700, rows: 1 });
    expect(s.manifest.chunks).toBe(s.chunks.length);
    const m = openManifest(s.manifestContent, keys)!;
    expect(m).toEqual(s.manifest);
    expect(await openChunks(m, s.chunks, keys)).toEqual(data);

    // Another seed can't read it.
    const other = backupKeys(seed(4));
    expect(openManifest(s.manifestContent, other)).toBeNull();
    // Missing or swapped parts are refused.
    await expect(openChunks(m, s.chunks.slice(1), keys)).rejects.toThrow(
      "incomplete"
    );
    await expect(openChunks(m, [...s.chunks].reverse(), keys)).rejects.toThrow(
      "damaged"
    );
  });

  it("refuses a manifest of another version, and huge backups", async () => {
    const keys = backupKeys(seed(5));
    expect(openManifest("garbage", keys)).toBeNull();
    const big = Array.from({ length: MAX_BYTES * 2 }, () =>
      Math.floor(Math.random() * 16).toString(16)
    ).join("");
    await expect(seal({ big }, keys)).rejects.toThrow("too large");
  });

  it("never lets an emptied wallet overwrite a fuller backup", () => {
    expect(safeToPublish(0, 0)).toBe(true);
    expect(safeToPublish(5, 0)).toBe(true);
    expect(safeToPublish(0, 10)).toBe(false);
    expect(safeToPublish(4, 10)).toBe(false);
    expect(safeToPublish(5, 10)).toBe(true);
    expect(safeToPublish(20, 10)).toBe(true);
  });
});
