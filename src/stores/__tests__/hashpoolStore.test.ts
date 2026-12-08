import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useHashpoolStore } from "src/stores/hashpool";
import { useMintsStore } from "src/stores/mints";
import { useSettingsStore } from "src/stores/settings";
import { formatShareAmount, formatShareTotal } from "src/stores/hashpool";
import { useProofsStore } from "src/stores/proofs";
import { ehashTih, setEhashShareScale } from "src/js/hashu";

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
    share_scale: 13,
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
  setEhashShareScale(null);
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
    expect(pool.describe(POOL, OPEN, "en-US")).toBe("Day 13 · mining now");
    expect(pool.describe(POOL, WAIT, "en-US")).toBe(
      "Day 12 · waiting for payout"
    );
    expect(pool.describe(POOL, PAID, "en-US")).toBe("Day 11 · paid");
    expect(pool.epoch(POOL, PAID)?.number).toBe(11);
    // An epoch the list doesn't have is named without a stage.
    expect(pool.describe(POOL, "sat")).toBe("Day");
  });

  it("estimates msat only for a paid epoch", async () => {
    hashpoolMint();
    const pool = useHashpoolStore();
    serve({ epochs });
    await pool.refresh(POOL);
    expect(pool.estimateMsat(POOL, OPEN, 10)).toBe(0);
    expect(pool.estimateMsat(POOL, PAID, 10)).toBeGreaterThan(0);
  });

  it("shows ehash in the chosen hash unit once the epoch's scale is known", async () => {
    hashpoolMint();
    const pool = useHashpoolStore();
    const settings = useSettingsStore();
    settings.hashuDisplayUnit = "TiH";
    settings.hashuAutoScaleUnit = false;
    // Not fetched yet: Hashpool's own figure.
    expect(pool.shareScale(OPEN)).toBeNull();
    expect(formatShareAmount(163, OPEN, "en-US")).toBe("163 ehash");
    serve({ epochs });
    await pool.refresh(POOL);
    expect(pool.shareScale(OPEN)).toBe(13);
    // A listed epoch without a scale (flat) stays a count.
    expect(pool.shareScale(WAIT)).toBeNull();
    expect(pool.shareScale(`hash_${KEY}_1`)).toBeNull();
    expect(formatShareAmount(163, OPEN, "en-US")).toBe("5,216 TiH");
    expect(formatShareAmount(163, WAIT, "en-US")).toBe("163 ehash");
    settings.hashuAutoScaleUnit = true;
    expect(formatShareAmount(163, OPEN, "en-US")).toBe("5.094 PiH");
    settings.hashuDisplayUnit = "EHASH";
    expect(formatShareAmount(163, OPEN, "en-US")).toBe("163 ehash");
    settings.hashuDisplayUnit = "nonsense" as any;
    settings.hashuAutoScaleUnit = false;
    expect(formatShareAmount(163, OPEN, "en-US")).toBe("5,216 TiH");
  });
});

describe("today's ehash size", () => {
  it("is read from the open day once the epochs load", async () => {
    hashpoolMint();
    const pool = useHashpoolStore();
    expect(pool.ehashShareScale).toBeNull();
    expect(ehashTih()).toBeNull();
    serve({ epochs });
    await pool.refresh(POOL);
    expect(pool.ehashShareScale).toBe(13);
    expect(ehashTih()).toBe(32);
    // The next day can have another scale: it follows the list.
    const next = epochs.map((e) =>
      e.unit === OPEN ? { ...e, share_scale: 14 } : e
    );
    serve({ epochs: next });
    await pool.refresh(POOL, true);
    expect(ehashTih()).toBe(64);
  });

  it("is unknown for a flat open day or no open day", () => {
    hashpoolMint();
    const pool = useHashpoolStore();
    const flat = epochs.map((e) =>
      e.unit === OPEN ? { ...e, share_scale: null } : e
    );
    pool.byMint = { [POOL]: { epochs: flat, fetchedAt: NOW } } as any;
    expect(pool.ehashShareScale).toBeNull();
    pool.byMint = {
      [POOL]: { epochs: epochs.slice(1), fetchedAt: NOW },
    } as any;
    expect(pool.ehashShareScale).toBeNull();
  });

  it("is each pool's own: the picked pool, never another's", () => {
    hashpoolMint();
    const OTHER = "https://pool2.example";
    useMintsStore().mints = [
      ...useMintsStore().mints,
      { ...useMintsStore().mints[0], url: OTHER } as any,
    ];
    const other = epochs.map((e) =>
      e.unit === OPEN ? { ...e, share_scale: 12 } : e
    );
    const pool = useHashpoolStore();
    const settings = useSettingsStore();
    pool.byMint = {
      [POOL]: { epochs, fetchedAt: NOW },
      [OTHER]: { epochs: other, fetchedAt: NOW },
    } as any;
    expect(pool.ehashMints).toEqual([POOL, OTHER]);
    expect(pool.ehashShareScaleAt(POOL)).toBe(13);
    expect(pool.ehashShareScaleAt(OTHER)).toBe(12);
    expect(pool.ehashShareScaleAt("https://cashu.example")).toBeNull();
    // Two pools and none picked: no size.
    settings.hashuEhashMint = "";
    expect(pool.ehashMint).toBe("");
    expect(pool.ehashShareScale).toBeNull();
    settings.hashuEhashMint = OTHER;
    expect(pool.ehashShareScale).toBe(12);
    pool.syncEhashRate();
    expect(ehashTih()).toBe(16);
    settings.hashuEhashMint = POOL;
    expect(pool.ehashShareScale).toBe(13);
    // A picked pool that left the wallet falls back to the only one left.
    settings.hashuEhashMint = OTHER;
    useMintsStore().mints = useMintsStore().mints.filter(
      (m) => m.url !== OTHER
    );
    expect(pool.ehashMint).toBe(POOL);
    settings.hashuEhashMint = "";
  });

  it("ignores epoch lists of mines no longer in the wallet", () => {
    useMintsStore().mints = [];
    const pool = useHashpoolStore();
    pool.byMint = { [POOL]: { epochs, fetchedAt: NOW } } as any;
    expect(pool.ehashShareScale).toBeNull();
  });
});

describe("pending ehash", () => {
  it("lists the days holding ehash and their paid estimate", () => {
    useMintsStore().mints = [
      {
        url: POOL,
        keys: [],
        keysets: [
          { id: "ko", unit: OPEN, active: true },
          { id: "kp", unit: PAID, active: true },
          { id: "kw", unit: WAIT, active: true },
          { id: "km", unit: "msat", active: true },
        ],
        info: { nuts: { 4: { methods: [{ method: "ehash", unit: OPEN }] } } },
      } as any,
    ];
    useProofsStore().proofs = [
      { id: "ko", amount: 4, secret: "a" },
      { id: "ko", amount: 2, secret: "b" },
      { id: "kp", amount: 10, secret: "c" },
      { id: "km", amount: 999, secret: "d" },
    ] as any;
    const pool = useHashpoolStore();
    pool.byMint = { [POOL]: { epochs, fetchedAt: NOW } } as any;
    const rows = pool.pendingShares(POOL);
    expect(rows).toEqual(
      expect.arrayContaining([
        { unit: OPEN, amount: 6 },
        { unit: PAID, amount: 10 },
      ])
    );
    expect(rows).toHaveLength(2);
    expect(pool.pendingShares("https://nope")).toEqual([]);
    // only the paid day has an estimate
    expect(pool.pendingMsat(POOL, rows)).toBe(
      pool.estimateMsat(POOL, PAID, 10)
    );
    // days with different scales: a plain ehash count
    expect(formatShareTotal(rows, "en-US")).toBe("16 ehash");
    // one day: in the chosen unit
    expect(formatShareTotal([rows[0]], "en-US")).toBe(
      formatShareAmount(rows[0].amount, rows[0].unit, "en-US")
    );
    expect(formatShareTotal([], "en-US")).toBe("0 ehash");
  });
});
