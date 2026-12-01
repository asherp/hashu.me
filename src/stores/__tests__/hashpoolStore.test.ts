import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useHashpoolStore } from "src/stores/hashpool";
import { useMintsStore } from "src/stores/mints";

const KEY = "02" + "ab".repeat(32);
const OPEN = `hash_${KEY}_1883276439067173`;
const WAIT = `hash_${KEY}_1883183636917218`;
const PAID = `hash_${KEY}_1882082465018833`;
const POOL = "https://pool.example";
const NOW = 1_800_000_000_000;

const epochs = [
  {
    unit: OPEN,
    number: 13,
    issued_total: null,
    spent_total: null,
    pot_sats: null,
    paid_msat: null,
    settled_at: null,
  },
  {
    unit: WAIT,
    number: 12,
    issued_total: 100,
    spent_total: 0,
    pot_sats: null,
    paid_msat: null,
    settled_at: 1_799_000_000,
  },
  {
    unit: PAID,
    number: 11,
    issued_total: 100,
    spent_total: 0,
    pot_sats: 1000,
    paid_msat: 0,
    settled_at: 1_798_000_000,
  },
];

function hashpoolMint(url = POOL) {
  useMintsStore().mints = [
    {
      url,
      keys: [],
      keysets: [],
      info: { nuts: { 4: { methods: [{ method: "ehash", unit: OPEN }] } } },
    } as any,
    { url: "https://cashu.example", keys: [], keysets: [], info: {} } as any,
  ];
}

function serve(body: any, status = 200) {
  const fn = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fn);
  return fn;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Hashpool epochs", () => {
  it("only fetches for Hashpool mints", async () => {
    hashpoolMint();
    const pool = useHashpoolStore();
    const fetch = serve({ epochs });
    expect(pool.isHashpoolMint(POOL)).toBe(true);
    expect(pool.isHashpoolMint("https://cashu.example")).toBe(false);
    await pool.refresh("https://cashu.example");
    await pool.refresh("");
    expect(fetch).not.toHaveBeenCalled();
    await pool.refresh(POOL);
    expect(fetch).toHaveBeenCalledWith(
      "https://pool.example/v1/ehash/epochs",
      expect.anything()
    );
    expect(pool.epochs(POOL).map((e) => e.number)).toEqual([13, 12, 11]);
  });

  it("trusts a list for five minutes unless forced", async () => {
    hashpoolMint();
    const pool = useHashpoolStore();
    const fetch = serve({ epochs });
    await pool.refresh(POOL);
    await pool.refresh(POOL);
    expect(fetch).toHaveBeenCalledTimes(1);
    await pool.refresh(POOL, true);
    expect(fetch).toHaveBeenCalledTimes(2);
    vi.setSystemTime(NOW + 6 * 60e3);
    await pool.refresh(POOL);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("keeps the old list when the mint can't be read", async () => {
    hashpoolMint();
    const pool = useHashpoolStore();
    serve({ epochs });
    await pool.refresh(POOL);
    serve({}, 500);
    await pool.refresh(POOL, true);
    expect(pool.epochs(POOL)).toHaveLength(3);
    expect(pool.epochs("https://other.example")).toEqual([]);
  });

  it("names each epoch's stage", async () => {
    hashpoolMint();
    const pool = useHashpoolStore();
    serve({ epochs });
    await pool.refresh(POOL);
    expect(pool.describe(POOL, OPEN, "en-US")).toBe("Epoch 13 · mining now");
    expect(pool.describe(POOL, WAIT, "en-US")).toBe(
      "Epoch 12 · waiting for payout"
    );
    expect(pool.describe(POOL, PAID, "en-US")).toBe("Epoch 11 · paid");
    expect(pool.epoch(POOL, PAID)?.number).toBe(11);
    // An epoch the list doesn't have is named without a stage.
    expect(pool.describe(POOL, "sat")).toBe("Epoch");
  });

  it("estimates msat only for a paid epoch", async () => {
    hashpoolMint();
    const pool = useHashpoolStore();
    serve({ epochs });
    await pool.refresh(POOL);
    expect(pool.estimateMsat(POOL, OPEN, 10)).toBe(0);
    expect(pool.estimateMsat(POOL, PAID, 10)).toBeGreaterThan(0);
  });
});
