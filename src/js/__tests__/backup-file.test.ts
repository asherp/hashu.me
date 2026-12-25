import { describe, expect, it } from "vitest";
import {
  asBackupFile,
  backupFileName,
  BackupLockedError,
  openBackup,
  sealBackup,
  withoutSeed,
} from "src/js/backup-file";

const seed = new Uint8Array(64).fill(1);
const data = {
  "cashu.mnemonic": "abandon abandon",
  "cashu.oldMnemonicCounters": "[]",
  "cashu.restore.mnemonicToRestore": "x",
  "cashu.dexie.db.proofs": "[1]",
  "cashu.proofs": "[]",
  "cashu.spentProofs": "[]",
  "cashu.dexie.db.paymentHistory": '[{"id":"p"}]',
  "cashu.P2PKKeys": '[{"publicKey":"02aa","privateKey":"bb"}]',
};

async function reason(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(BackupLockedError);
    return (e as BackupLockedError).reason;
  }
  return "opened";
}

describe("backup files", () => {
  it("seed lock leaves out the seed and vouchers, keeps the rest", async () => {
    const text = await sealBackup(data, { seed });
    expect(text).not.toContain("abandon");
    expect(text).not.toContain("02aa");
    const file = asBackupFile(JSON.parse(text))!;
    expect(file.lock).toBe("seed");
    expect(await openBackup(file, { seed })).toEqual({
      "cashu.dexie.db.paymentHistory": '[{"id":"p"}]',
      "cashu.P2PKKeys": '[{"publicKey":"02aa","privateKey":"bb"}]',
    });
  });

  it("another seed, or none, won't open it", async () => {
    const file = asBackupFile(JSON.parse(await sealBackup(data, { seed })))!;
    expect(
      await reason(openBackup(file, { seed: new Uint8Array(64).fill(2) }))
    ).toBe("wrong_seed");
    expect(await reason(openBackup(file, {}))).toBe("wrong_seed");
  });

  it("password lock holds everything", async () => {
    const text = await sealBackup(data, { password: "hunter2" }, 1000);
    expect(text).not.toContain("abandon");
    const file = asBackupFile(JSON.parse(text))!;
    expect(file).toMatchObject({ lock: "password", rounds: 1000 });
    expect(await openBackup(file, { password: "hunter2" })).toEqual(data);
    expect(await reason(openBackup(file, { password: "nope" }))).toBe(
      "wrong_password"
    );
    expect(await reason(openBackup(file, { seed }))).toBe("wrong_password");
  });

  it("needs a password to seal with one", async () => {
    await expect(sealBackup(data, { password: "" })).rejects.toThrow(
      "password needed"
    );
  });

  it("files from a newer wallet say so", async () => {
    const file = asBackupFile(JSON.parse(await sealBackup(data, { seed })))!;
    expect(await reason(openBackup({ ...file, v: 99 }, { seed }))).toBe(
      "newer"
    );
  });

  it("tells backup files from other JSON", () => {
    expect(asBackupFile(null)).toBe(null);
    expect(asBackupFile({ "cashu.mints": "[]" })).toBe(null);
    expect(
      asBackupFile({ kind: "hashu-wallet-backup", lock: "x", iv: "", data: "" })
    ).toBe(null);
    expect(
      asBackupFile({ kind: "hashu-wallet-backup", lock: "seed", iv: 1 })
    ).toBe(null);
  });

  it("names and trims", () => {
    expect(backupFileName(new Date("2026-12-25T12:00:00Z"))).toBe(
      "hashu-wallet-backup-2026-12-25.json"
    );
    expect(Object.keys(withoutSeed(data))).toEqual([
      "cashu.dexie.db.paymentHistory",
      "cashu.P2PKKeys",
    ]);
  });
});
