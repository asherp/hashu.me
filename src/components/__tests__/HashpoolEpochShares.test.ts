import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { VueWrapper } from "@vue/test-utils";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { useMintsStore } from "src/stores/mints";
import { useHashpoolStore } from "src/stores/hashpool";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";
import { useUiStore } from "src/stores/ui";
import { useSettingsStore } from "src/stores/settings";
import { date } from "quasar";

const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("src/js/notify", async (importOriginal) => ({
  ...(await importOriginal<any>()),
  notifySuccess: notify.success,
  notifyError: notify.error,
}));

// The wallet's redemption history, as the realized price reads it.
const wallet = vi.hoisted(() => ({ invoiceHistory: [] as any[] }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet }));

const KEY = "02" + "ab".repeat(32);
const OPEN = `hash_${KEY}_1883276439067173`;
const WAIT = `hash_${KEY}_1883183636917218`;
const PAID = `hash_${KEY}_1882082465018833`;
const UNKNOWN = `hash_${KEY}_1881000000000000`;
const EMPTY = `hash_${KEY}_1880000000000000`;
const POOL = "https://pool.example";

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

const amounts: Record<string, number> = {
  [OPEN]: 5,
  [WAIT]: 7,
  [PAID]: 10,
  [UNKNOWN]: 3,
  [EMPTY]: 0,
};

let Shares: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  Shares = (await import("../HashpoolEpochShares.vue")).default;
});
beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("", { status: 404 }))
  );
  const mints = useMintsStore();
  mints.mints = [
    {
      url: POOL,
      keys: [],
      keysets: [...Object.keys(amounts), "sat"].map((unit, i) => ({
        id: `k${i}`,
        unit,
        active: true,
      })),
      info: { nuts: { 4: { methods: [{ method: "ehash", unit: OPEN }] } } },
    } as any,
  ];
  mints.mintUnitProofs = ((_m: any, unit: string) =>
    amounts[unit] ? [{ amount: amounts[unit] }] : []) as any;
  useHashpoolStore().byMint = {
    [POOL]: { epochs: epochs as any, fetchedAt: Date.now() },
  };
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.unstubAllGlobals();
});

async function mountShares(url = POOL) {
  wrapper = await mountApp(Shares, { props: { mintUrl: url } });
  await settle();
  return wrapper;
}

describe("HashpoolEpochShares", () => {
  it("lists each epoch with shares, newest first, by stage", async () => {
    const w = await mountShares();
    expect(w.vm.rows.map((r: any) => [r.stage, r.amount])).toEqual([
      ["mining", 5],
      ["waiting", 7],
      ["paid", 10],
      ["unknown", 3],
    ]);
    expect(w.find('[data-testid="hashpool-epoch-paid"]').exists()).toBe(true);
    expect(w.findAll('[data-testid="hashpool-convert"]')).toHaveLength(1);
    expect(w.vm.rows[2].msat).toBeGreaterThan(0);
    expect(w.vm.estimate(1000)).not.toBe("****");
    useUiStore().hideBalance = true;
    expect(w.vm.estimate(1000)).toBe("****");
  });

  it("says when there are no shares", async () => {
    const w = await mountShares("https://nowhere.example");
    expect(w.find('[data-testid="hashpool-shares-empty"]').exists()).toBe(true);
  });

  it("converts a paid epoch to sats", async () => {
    const w = await mountShares();
    const miner = useHashpoolMinerStore();
    miner.convertEpoch = vi.fn(async () => 12_000) as any;
    await w.find('[data-testid="hashpool-convert"]').trigger("click");
    await settle();
    expect(miner.convertEpoch).toHaveBeenCalledWith(POOL, PAID);
    expect(notify.success).toHaveBeenCalled();
    expect(w.vm.converting).toBe("");
  });

  it("shows why a conversion failed", async () => {
    const w = await mountShares();
    const miner = useHashpoolMinerStore();
    miner.convertEpoch = vi.fn(async () => {
      throw new Error("epoch not paid yet");
    }) as any;
    await w.vm.convert(PAID);
    expect(notify.error).toHaveBeenCalledWith("epoch not paid yet");
  });
});

describe("HashpoolEpochShares realized price", () => {
  const STRATUM = "stratum+tcp://stratum.pool.example:34256";
  const START = 1794893708; // PAID epoch's start, from its id
  const END = 1_798_000_000;
  const at = (s: number) =>
    date.formatDate(new Date(s * 1000), "YYYY-MM-DD HH:mm:ss");
  const sent = (from: number, to: number, tih: number) => ({
    quote: `q${from}`,
    type: "hashrate",
    request: JSON.stringify({
      amount_tih: tih,
      pool_url: STRATUM,
      worker_name: `${KEY}.hashu`,
    }),
    amount: -tih,
    status: "paid",
    date: at(from),
    paidDate: at(to),
    poolTih: [{ pool_url: STRATUM, worker_name: `${KEY}.hashu`, tih }],
  });

  beforeEach(() => {
    const s = useSettingsStore();
    s.hashuDisplayUnit = "PiH";
    s.hashuAutoScaleUnit = false;
    useUiStore().hideBalance = false;
    useHashpoolMinerStore().conversions = {};
    wallet.invoiceHistory = [];
  });

  it("stays hidden when this wallet never redeemed to the pool", async () => {
    const w = await mountShares();
    expect(w.find('[data-testid="hashpool-realized"]').exists()).toBe(false);
  });

  it("says not yet until a converted epoch had hashes sent", async () => {
    wallet.invoiceHistory = [sent(START + 10, START + 20, 2048)];
    const w = await mountShares();
    expect(w.find('[data-testid="hashpool-realized-price"]').text()).toBe(
      "Not yet"
    );
    expect(w.find('[data-testid="hashpool-realized-note"]').text()).toContain(
      "paid and converted"
    );
  });

  it("divides sats from converted epochs by TiH sent while they ran", async () => {
    wallet.invoiceHistory = [
      // all inside the epoch: 2 PiH
      sent(START + 10, START + 20, 2048),
      // half inside: 1 of 2 PiH counts
      sent(END - 100, END + 100, 2048),
      // after the epoch: not counted
      sent(END + 1000, END + 2000, 4096),
    ];
    useHashpoolMinerStore().conversions = {
      [POOL]: [
        {
          unit: PAID,
          ehash: 10,
          msat: 150_000,
          ts: END + 10,
          start: START,
          end: END,
        },
      ],
    };
    const w = await mountShares();
    expect(w.find('[data-testid="hashpool-realized-price"]').text()).toBe(
      "50 sats/PiH"
    );
    const note = w.find('[data-testid="hashpool-realized-note"]').text();
    expect(note).toContain("1 converted epoch");
    expect(note).toContain("3 PiH");
    useUiStore().hideBalance = true;
    await settle();
    expect(w.find('[data-testid="hashpool-realized-price"]').text()).toBe(
      "****"
    );
  });
});
