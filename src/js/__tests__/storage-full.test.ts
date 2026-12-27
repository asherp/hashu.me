import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  isStorageFullError,
  noteWriteFailure,
  storageFull,
  watchWriteFailures,
} from "src/js/storage-full";

const err = (name: string, message = "") =>
  Object.assign(new Error(message), { name });

beforeEach(() => {
  storageFull.at = 0;
  storageFull.seen = 0;
});

describe("isStorageFullError", () => {
  it("knows a full disk, also wrapped by Dexie", () => {
    expect(isStorageFullError(err("QuotaExceededError"))).toBe(true);
    expect(isStorageFullError(err("NS_ERROR_DOM_QUOTA_REACHED"))).toBe(true);
    expect(isStorageFullError(err("UnknownError"))).toBe(true);
    expect(
      isStorageFullError({
        name: "AbortError",
        inner: err("QuotaExceededError"),
      })
    ).toBe(true);
    expect(
      isStorageFullError({ name: "Error", cause: err("x", "No space left") })
    ).toBe(true);
  });
  it("leaves other failures alone", () => {
    expect(
      isStorageFullError(err("ConstraintError", "Key already exists"))
    ).toBe(false);
    expect(isStorageFullError(null)).toBe(false);
    expect(isStorageFullError("oops")).toBe(false);
  });
});

describe("noteWriteFailure", () => {
  it("records only full-disk failures", () => {
    expect(noteWriteFailure(err("ConstraintError"), 5)).toBe(false);
    expect(storageFull.at).toBe(0);
    expect(noteWriteFailure(err("QuotaExceededError"), 7)).toBe(true);
    expect(storageFull.at).toBe(7);
  });
});

describe("watchWriteFailures", () => {
  function setup(mutate: () => Promise<any>) {
    let mw: any;
    watchWriteFailures({ use: (m: any) => (mw = m) } as any);
    const listeners: Record<string, () => void> = {};
    const tx: any = {
      error: null,
      addEventListener: (ev: string, fn: () => void) => (listeners[ev] = fn),
    };
    const down: any = {
      transaction: vi.fn(() => tx),
      table: () => ({ name: "t", mutate }),
    };
    return { core: mw.create(down), tx, listeners, mw };
  }

  it("reports a write that fails for lack of space, and still rejects", async () => {
    const { core, mw } = setup(() => Promise.reject(err("QuotaExceededError")));
    expect(mw.stack).toBe("dbcore");
    await expect(core.table("t").mutate({})).rejects.toThrow();
    expect(storageFull.at).toBeGreaterThan(0);
  });

  it("passes good writes through", async () => {
    const { core } = setup(() => Promise.resolve({ numFailures: 0 }));
    expect(await core.table("t").mutate({})).toEqual({ numFailures: 0 });
    expect(storageFull.at).toBe(0);
  });

  it("reports a write transaction aborted for lack of space", () => {
    const { core, tx, listeners } = setup(() => Promise.resolve());
    expect(core.transaction(["t"], "readwrite", {})).toBe(tx);
    tx.error = err("QuotaExceededError");
    listeners.abort();
    expect(storageFull.at).toBeGreaterThan(0);
    // Read transactions aren't watched.
    storageFull.at = 0;
    const { core: c2, listeners: l2 } = setup(() => Promise.resolve());
    c2.transaction(["t"], "readonly", {});
    expect(l2.abort).toBeUndefined();
  });
});
