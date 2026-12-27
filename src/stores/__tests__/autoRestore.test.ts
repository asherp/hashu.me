import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

const wallet = vi.hoisted(() => ({ mnemonic: "own seed words" }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet }));
const mints = vi.hoisted(() => ({
  mints: [] as { url: string }[],
  activeMintUrl: "",
  activateMintUrl: vi.fn(async (u: string) => {
    mints.activeMintUrl = u;
  }),
}));
vi.mock("src/stores/mints", () => ({ useMintsStore: () => mints }));
const restore = vi.hoisted(() => ({
  mnemonicToRestore: "",
  seen: [] as string[],
  _restoreMint: vi.fn(async (url: string) => {
    restore.seen.push(`${url}:${restore.mnemonicToRestore}`);
    mints.activeMintUrl = url;
  }),
}));
vi.mock("src/stores/restore", () => ({ useRestoreStore: () => restore }));

const { useAutoRestoreStore } = await import("src/stores/autoRestore");

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  wallet.mnemonic = "own seed words";
  mints.mints = [{ url: "https://a" }, { url: "https://b" }];
  mints.activeMintUrl = "https://b";
  mints.activateMintUrl.mockClear();
  restore.mnemonicToRestore = "another seed";
  restore.seen = [];
  restore._restoreMint.mockClear();
});

describe("restoring hashes on their own after a wipe", () => {
  it("does nothing until a wipe is queued", async () => {
    const s = useAutoRestoreStore();
    expect(await s.run()).toBe(false);
    s.queue(0);
    expect(await s.run()).toBe(false);
    expect(restore._restoreMint).not.toHaveBeenCalled();
  });

  it("restores every mine with this wallet's seed, then puts things back", async () => {
    const s = useAutoRestoreStore();
    s.queue(42);
    expect(await s.run()).toBe(true);
    expect(restore.seen).toEqual([
      "https://a:own seed words",
      "https://b:own seed words",
    ]);
    // The restore page's other seed and the active mine are kept.
    expect(restore.mnemonicToRestore).toBe("another seed");
    expect(mints.activateMintUrl).not.toHaveBeenCalled();
    expect(s.pendingFor).toBe(0);
    expect(s.doneFor).toBe(42);
    expect(s.running).toBe(false);
    // Done: not again.
    expect(await s.run()).toBe(false);
  });

  it("switches back to the mine that was active", async () => {
    mints.activeMintUrl = "https://a";
    const s = useAutoRestoreStore();
    s.queue(1);
    await s.run();
    expect(mints.activateMintUrl).toHaveBeenCalledWith("https://a");
  });

  it("tries again next start when a mine fails", async () => {
    restore._restoreMint.mockImplementationOnce(async () => {
      throw new Error("offline");
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const s = useAutoRestoreStore();
    s.queue(7);
    expect(await s.run()).toBe(false);
    expect(restore._restoreMint).toHaveBeenCalledTimes(2);
    expect(s.pendingFor).toBe(7);
    expect(await s.run()).toBe(true);
    expect(s.doneFor).toBe(7);
  });

  it("waits for a seed and a mine", async () => {
    const s = useAutoRestoreStore();
    s.queue(3);
    wallet.mnemonic = "";
    expect(await s.run()).toBe(false);
    wallet.mnemonic = "own seed words";
    mints.mints = [];
    expect(await s.run()).toBe(false);
    expect(s.pendingFor).toBe(3);
  });
});
