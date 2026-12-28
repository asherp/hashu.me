import { describe, expect, it } from "vitest";
import {
  detectLostDatabase,
  HAD_DATA_KEY,
  LOST_AT_KEY,
  LOST_PERSISTED_KEY,
  LOST_SINCE_KEY,
  SEEN_AT_KEY,
  SEEN_PERSISTED_KEY,
  storagePersisted,
} from "src/js/storage-health";

class FakeStorage {
  map = new Map<string, string>();
  getItem(k: string) {
    return this.map.has(k) ? (this.map.get(k) as string) : null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}

const empty = { proofs: 0, paymentHistory: 0, ecashHistory: 0 };

describe("detectLostDatabase", () => {
  it("says nothing for a new wallet", () => {
    const s = new FakeStorage();
    expect(detectLostDatabase(empty, s, 5)).toBeNull();
    expect(s.getItem(LOST_AT_KEY)).toBeNull();
  });

  it("marks a database that held data, then finds it cleared once", () => {
    const s = new FakeStorage();
    expect(
      detectLostDatabase({ ...empty, paymentHistory: 3 }, s, 1)
    ).toBeNull();
    expect(s.getItem(HAD_DATA_KEY)).toBe("1");
    expect(detectLostDatabase(empty, s, 42)).toBe(42);
    expect(s.getItem(LOST_AT_KEY)).toBe("42");
    // Still empty on the next start: already reported.
    expect(detectLostDatabase(empty, s, 50)).toBeNull();
    // Restored, then cleared again: reported again.
    expect(detectLostDatabase({ ...empty, proofs: 1 }, s, 60)).toBeNull();
    expect(detectLostDatabase(empty, s, 70)).toBe(70);
  });
});

describe("detectLostDatabase timing", () => {
  it("records each start with data and when the loss happened after", () => {
    const s = new FakeStorage();
    const some = { ...empty, proofs: 2 };
    detectLostDatabase(some, s, 10, true);
    expect(s.getItem(SEEN_AT_KEY)).toBe("10");
    expect(s.getItem(SEEN_PERSISTED_KEY)).toBe("1");
    detectLostDatabase(some, s, 20, false);
    expect(s.getItem(SEEN_AT_KEY)).toBe("20");
    expect(s.getItem(SEEN_PERSISTED_KEY)).toBe("0");
    expect(detectLostDatabase(empty, s, 30, true)).toBe(30);
    expect(s.getItem(LOST_SINCE_KEY)).toBe("20");
    expect(s.getItem(LOST_PERSISTED_KEY)).toBe("0");
  });

  it("leaves the start unknown for markers set before it was recorded", () => {
    const s = new FakeStorage();
    s.setItem(HAD_DATA_KEY, "1");
    expect(detectLostDatabase(empty, s, 5)).toBe(5);
    expect(s.getItem(LOST_SINCE_KEY)).toBe("0");
    expect(s.getItem(LOST_PERSISTED_KEY)).toBe("");
    detectLostDatabase({ ...empty, ecashHistory: 1 }, s, 6);
    expect(s.getItem(SEEN_PERSISTED_KEY)).toBe("");
  });
});

describe("storagePersisted", () => {
  const nav = (storage: any) => ({ storage } as any);
  it("reads the browser's answer", async () => {
    expect(await storagePersisted(nav({ persisted: async () => true }))).toBe(
      true
    );
    expect(await storagePersisted(nav({ persisted: async () => false }))).toBe(
      false
    );
  });
  it("is null when it can't tell", async () => {
    expect(await storagePersisted(undefined)).toBeNull();
    expect(await storagePersisted(nav({}))).toBeNull();
    expect(
      await storagePersisted(
        nav({
          persisted: async () => {
            throw new Error("no");
          },
        })
      )
    ).toBeNull();
  });
});
