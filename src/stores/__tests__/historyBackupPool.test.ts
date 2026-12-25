// The nostr-tools relay adapter: per-relay timeouts, newest event per d tag.
import { describe, expect, it, vi } from "vitest";

const pool = vi.hoisted(() => ({
  publish: vi.fn(),
  querySync: vi.fn(),
  close: vi.fn(),
}));
vi.mock("nostr-tools", async (orig) => {
  const real = await orig<any>();
  return {
    ...real,
    SimplePool: class {
      publish = pool.publish;
      querySync = pool.querySync;
      close = pool.close;
    },
  };
});

const { poolRelayIO, RELAY_TIMEOUT_MS } = await import(
  "src/stores/historyBackup"
);
const KEY = "11".repeat(32);

describe("pool relay IO", () => {
  it("counts relays that took each event; a silent one times out", async () => {
    vi.useFakeTimers();
    pool.publish.mockImplementation(() => [
      Promise.resolve("ok"),
      Promise.reject(new Error("blocked")),
      new Promise(() => {}),
    ]);
    const done = poolRelayIO.publish(["a", "b", "c"], KEY, [
      { kind: 30078, content: "x", tags: [["d", "1"]], created_at: 5 },
      { kind: 30078, content: "y", tags: [["d", "2"]], created_at: 5 },
    ]);
    await vi.advanceTimersByTimeAsync(RELAY_TIMEOUT_MS);
    expect(await done).toEqual([1, 1]);
    const signed = pool.publish.mock.calls[0][1];
    expect(signed.sig).toMatch(/^[0-9a-f]{128}$/);
    expect(pool.close).toHaveBeenCalledWith(["a", "b", "c"]);
    vi.useRealTimers();
  });

  it("keeps the newest event per d tag", async () => {
    pool.querySync.mockResolvedValue([
      { tags: [["d", "m"]], content: "old", created_at: 1 },
      { tags: [["d", "m"]], content: "new", created_at: 2 },
      { tags: [["d", "m"]], content: "older", created_at: 0 },
      { tags: [], content: "no d", created_at: 3 },
    ]);
    const got = await poolRelayIO.fetch(["a"], "pub", ["m"]);
    expect([...got]).toEqual([["m", { content: "new", created_at: 2 }]]);
    expect(pool.querySync.mock.calls[0][1]).toEqual({
      kinds: [30078],
      authors: ["pub"],
      "#d": ["m"],
    });
  });
});
