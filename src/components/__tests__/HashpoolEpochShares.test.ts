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
let Accounting: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  Shares = (await import("../HashpoolEpochShares.vue")).default;
  Accounting = (await import("src/pages/AccountingPage.vue")).default;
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
  // Convert to sats shows by hand only while auto-convert is off.
  useSettingsStore().hashpoolAutoConvert = false;
  const miner = useHashpoolMinerStore();
  miner.error = "";
  miner.lastConvert = null;
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.unstubAllGlobals();
});

async function mountAccounting() {
  wrapper = await mountApp(Accounting);
  await settle();
  return wrapper;
}

async function mountShares(
  url: string | Record<string, unknown> = POOL,
  extra: Record<string, unknown> = {}
) {
  if (typeof url !== "string") return mountShares(POOL, url);
  wrapper = await mountApp(Shares, { props: { mintUrl: url, ...extra } });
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

describe("Accounting: Hashpool realized price", () => {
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

  it("is left out when this wallet never redeemed to the pool", async () => {
    const w = await mountAccounting();
    expect(w.find('[data-testid="accounting-realized"]').exists()).toBe(false);
    expect(w.find('[data-testid="accounting-empty"]').exists()).toBe(true);
  });

  it("says not yet until a converted epoch had hashes sent", async () => {
    wallet.invoiceHistory = [sent(START + 10, START + 20, 2048)];
    const w = await mountAccounting();
    expect(w.find('[data-testid="accounting-realized-price"]').text()).toBe(
      "Not yet"
    );
    expect(w.find('[data-testid="accounting-realized-note"]').text()).toBe(
      "2 PiH sent, nothing paid yet"
    );
    expect(w.find('[data-testid="accounting-realized"]').text()).toContain(
      "Hashpool"
    );
  });

  it("is not on the pool card any more", async () => {
    wallet.invoiceHistory = [sent(START + 10, START + 20, 2048)];
    const w = await mountShares();
    expect(w.text()).not.toContain("Realized price");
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
    const w = await mountAccounting();
    expect(w.find('[data-testid="accounting-realized-price"]').text()).toBe(
      "50 sats/PiH"
    );
    const note = w.find('[data-testid="accounting-realized-note"]').text();
    expect(note).toContain("from 1 epoch for 3 PiH");
    useUiStore().hideBalance = true;
    await settle();
    expect(w.find('[data-testid="accounting-realized-price"]').text()).toBe(
      "****"
    );
    expect(w.find('[data-testid="accounting-realized-note"]').text()).toContain(
      "****"
    );
  });
});

describe("HashpoolEpochShares auto-convert toggle", () => {
  it("puts a paid day's actions on their own centered line", async () => {
    const w = await mountShares();
    const paid = w.find('[data-testid="hashpool-epoch-paid"]');
    const actions = paid.find('[data-testid="hashpool-epoch-actions"]');
    expect(actions.classes()).toContain("justify-center");
    expect(actions.find('[data-testid="hashpool-convert"]').text()).toBe(
      "Convert to sats"
    );
    const open = w.find('[data-testid="hashpool-epoch-mining"]');
    expect(open.find('[data-testid="hashpool-epoch-actions"]').exists()).toBe(
      false
    );
  });

  it("hides Convert to sats while auto-convert is on, unless it failed", async () => {
    useSettingsStore().hashpoolAutoConvert = true;
    const w = await mountShares();
    const paid = () => w.find('[data-testid="hashpool-epoch-paid"]');
    expect(paid().find('[data-testid="hashpool-convert"]').exists()).toBe(
      false
    );
    // Nothing else to do on that day: no empty actions line.
    expect(paid().find('[data-testid="hashpool-epoch-actions"]').exists()).toBe(
      false
    );
    useHashpoolMinerStore().lastConvert = { msat: 0, epochs: 0, failed: 1 };
    await settle();
    expect(paid().find('[data-testid="hashpool-convert"]').exists()).toBe(true);
    useHashpoolMinerStore().lastConvert = null;
    useHashpoolMinerStore().error = "mine down";
    await settle();
    expect(paid().find('[data-testid="hashpool-convert"]').exists()).toBe(true);
  });

  it("is labelled as converting to sats, only where asked", async () => {
    let w = await mountShares();
    expect(w.find('[data-testid="hashpool-autoswap"]').exists()).toBe(false);
    w.unmount();
    w = await mountShares({ autoswap: true });
    expect(w.find('[data-testid="hashpool-autoswap"]').text()).toContain(
      "Auto-convert to sats"
    );
  });

  it("is the same setting as Settings > Pool's auto-convert", async () => {
    const s = useSettingsStore();
    s.hashpoolAutoConvert = true;
    const w = await mountShares({ autoswap: true });
    const toggle = w.find('[data-testid="hashpool-autoswap-toggle"]');
    expect(toggle.attributes("aria-checked")).toBe("true");
    await toggle.trigger("click");
    await settle();
    expect(s.hashpoolAutoConvert).toBe(false);
    s.hashpoolAutoConvert = true;
    await settle();
    expect(
      w
        .find('[data-testid="hashpool-autoswap-toggle"]')
        .attributes("aria-checked")
    ).toBe("true");
  });
});

describe("HashpoolEpochShares swap for TiH", () => {
  const MINE = "https://mine.example";
  beforeEach(async () => {
    const { usePriceStore } = await import("src/stores/price");
    const price = usePriceStore();
    price.hashuEhashMints = { [MINE]: [`${POOL}/`] };
    price.hashuStock = {
      [MINE]: { availableTih: null, minBuyTih: 128, updated: Date.now() },
    };
    useHashpoolStore().byMint = {
      [POOL]: {
        epochs: epochs.map((e) =>
          e.unit === OPEN ? { ...e, share_scale: 13 } : e
        ) as any,
        fetchedAt: Date.now(),
      },
    };
    const s = useSettingsStore();
    s.hashuDisplayUnit = "TiH";
    s.hashuAutoScaleUnit = false;
  });

  it("offers a swap only for days with a share scale, at a mine that takes the pool", async () => {
    const w = await mountShares();
    expect(w.vm.swapMine).toBe(MINE);
    expect(w.vm.rows.map((r: any) => r.swapTih)).toEqual([
      160,
      null,
      null,
      null,
    ]);
    const btn = w.findAll('[data-testid="hashpool-swap"]');
    expect(btn).toHaveLength(1);
    expect(btn[0].text()).toBe("Swap for hashrate");
    const paid = w.vm.rows.find((r: any) => r.unit === OPEN);
    expect(w.vm.swapTih(paid)).toBe(160);
    expect(w.find('[data-testid="hashpool-swap-min"]').exists()).toBe(false);
  });

  it("says when the day's ehash is under the mine's smallest purchase", async () => {
    const { usePriceStore } = await import("src/stores/price");
    usePriceStore().hashuStock = {
      [MINE]: { availableTih: null, minBuyTih: 1024, updated: Date.now() },
    };
    const w = await mountShares();
    expect(w.find('[data-testid="hashpool-swap-min"]').text()).toContain(
      "mine.example"
    );
  });

  it("caps the swap at what the mine has for sale, and says so", async () => {
    const { usePriceStore } = await import("src/stores/price");
    // 5 ehash = 160 TiH held; 100 TiH in stock: 3 ehash = 96 TiH.
    usePriceStore().hashuStock = {
      [MINE]: { availableTih: 100, minBuyTih: 64, updated: Date.now() },
    };
    const w = await mountShares();
    const btn = w.find('[data-testid="hashpool-swap"]');
    expect(btn.text()).toBe("Swap for hashrate");
    const paid = w.vm.rows.find((r: any) => r.unit === OPEN);
    expect(w.vm.swapTih(paid)).toBe(96);
    expect(w.find('[data-testid="hashpool-swap-stock"]').text()).toContain(
      "Only 100"
    );
    let msg = "";
    vi.spyOn(w.vm.$q, "dialog").mockImplementation((o: any) => {
      msg = o.message;
      return { onOk: () => {} } as any;
    });
    w.vm.confirmSwap(w.vm.rows[0]);
    expect(msg).toContain("3 ehash");
    // Sold out: no swap.
    usePriceStore().hashuStock = {
      [MINE]: { availableTih: 0, minBuyTih: 64, updated: Date.now() },
    };
    await w.vm.$nextTick();
    expect(w.vm.swapTih(w.vm.rows[0])).toBe(0);
    expect(btn.attributes("disabled")).toBeDefined();
    expect(w.vm.swapTih({ swapTih: null })).toBe(0);
    expect(w.vm.swapEhash({ swapTih: null })).toBe(0);
  });

  it("offers nothing when no mine takes the pool", async () => {
    const { usePriceStore } = await import("src/stores/price");
    usePriceStore().hashuEhashMints = {};
    const w = await mountShares();
    expect(w.find('[data-testid="hashpool-swap"]').exists()).toBe(false);
    w.vm.confirmSwap(w.vm.rows[0]);
  });

  it("asks, then swaps and says what came back", async () => {
    const w = await mountShares();
    const miner = useHashpoolMinerStore();
    miner.swapForTih = vi.fn(async () => 160) as any;
    let ok: any;
    const dialog = vi
      .spyOn(w.vm.$q, "dialog")
      .mockReturnValue({ onOk: (f: any) => (ok = f) } as any);
    await w.find('[data-testid="hashpool-swap"]').trigger("click");
    expect(dialog.mock.calls[0][0].message).toContain("5 ehash");
    expect(dialog.mock.calls[0][0].message).toContain("mine.example");
    // One short line: matches the work done at the pool.
    expect(dialog.mock.calls[0][0].message).toMatch(
      /^5 ehash from .+ buys .+ at mine\.example, matching the work done at pool\.example\.$/
    );
    await ok();
    await settle();
    expect(miner.swapForTih).toHaveBeenCalledWith(POOL, OPEN, MINE);
    expect(notify.success).toHaveBeenCalled();
    expect(w.vm.swapping).toBe("");
  });

  it("names the pool by its card's name in the swap confirm", async () => {
    const w = await mountShares({ poolName: "Hashpool" });
    const dialog = vi
      .spyOn(w.vm.$q, "dialog")
      .mockReturnValue({ onOk: () => {} } as any);
    w.vm.confirmSwap(w.vm.rows[0]);
    expect(dialog.mock.calls[0][0].message).toMatch(
      /, matching the work done at Hashpool\.$/
    );
  });

  it("shows why a swap failed", async () => {
    const w = await mountShares();
    const miner = useHashpoolMinerStore();
    miner.swapForTih = vi.fn(async () => {
      throw new Error("sold out. Nothing was spent");
    }) as any;
    await w.vm.swap(OPEN, MINE);
    expect(notify.error).toHaveBeenCalledWith("sold out. Nothing was spent");
  });

  it("asks Hashu mines in the wallet what they take", async () => {
    const { usePriceStore } = await import("src/stores/price");
    const price = usePriceStore();
    const fetchInfo = vi.spyOn(price, "fetchHashuInfo").mockResolvedValue();
    const mints = useMintsStore();
    mints.mints = [
      ...mints.mints,
      {
        url: MINE,
        keys: [],
        keysets: [{ id: "t", unit: "tih", active: true }],
      } as any,
      {
        url: "https://sats.example",
        keys: [],
        keysets: [{ id: "s", unit: "sat", active: true }],
      } as any,
    ];
    await mountShares();
    expect(fetchInfo).toHaveBeenCalledWith(MINE);
    expect(fetchInfo).toHaveBeenCalledTimes(1);
  });
});
