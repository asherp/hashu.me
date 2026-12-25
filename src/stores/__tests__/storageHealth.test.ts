import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { cashuDb } from "src/stores/dexie";
import { useStorageHealthStore } from "src/stores/storageHealth";

beforeEach(async () => {
  setActivePinia(createPinia());
  localStorage.clear();
  await cashuDb.proofs.clear();
  await cashuDb.paymentHistory.clear();
  await cashuDb.ecashHistory.clear();
  vi.unstubAllGlobals();
});

describe("storage health store", () => {
  it("finds a cleared database and remembers the warning was closed", async () => {
    const s = useStorageHealthStore();
    await cashuDb.paymentHistory.put({ id: "r1", quote: "q" });
    await s.checkDatabase();
    expect(s.lostAt).toBe(0);
    expect(s.showLostWarning).toBe(false);
    await cashuDb.paymentHistory.clear();
    await s.checkDatabase();
    expect(s.lostAt).toBeGreaterThan(0);
    expect(s.showLostWarning).toBe(true);
    s.dismissLostWarning();
    expect(s.showLostWarning).toBe(false);
  });

  it("reads and asks for persistent storage", async () => {
    let kept = false;
    vi.stubGlobal("navigator", {
      storage: {
        persisted: async () => kept,
        persist: async () => {
          kept = true;
          return true;
        },
      },
    });
    const s = useStorageHealthStore();
    await s.refreshPersisted();
    expect(s.persisted).toBe(false);
    await s.requestPersist();
    expect(s.persisted).toBe(true);
  });
});
