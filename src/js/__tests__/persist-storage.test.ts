import { describe, it, expect, vi } from "vitest";
import { requestPersistentStorage } from "../persist-storage";

const nav = (storage: any) => ({ storage } as any);

describe("requestPersistentStorage", () => {
  it("returns false without a Storage API", async () => {
    expect(await requestPersistentStorage(undefined)).toBe(false);
    expect(await requestPersistentStorage(nav(undefined))).toBe(false);
    expect(await requestPersistentStorage(nav({}))).toBe(false);
  });

  it("does not ask again when already persistent", async () => {
    const persist = vi.fn();
    const ok = await requestPersistentStorage(
      nav({ persisted: async () => true, persist })
    );
    expect(ok).toBe(true);
    expect(persist).not.toHaveBeenCalled();
  });

  it("asks when not yet persistent and reports the answer", async () => {
    expect(
      await requestPersistentStorage(
        nav({ persisted: async () => false, persist: async () => true })
      )
    ).toBe(true);
    expect(
      await requestPersistentStorage(nav({ persist: async () => false }))
    ).toBe(false);
  });

  it("returns false when the browser throws", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(
      await requestPersistentStorage(
        nav({
          persisted: async () => false,
          persist: async () => {
            throw new Error("nope");
          },
        })
      )
    ).toBe(false);
    warn.mockRestore();
  });
});
