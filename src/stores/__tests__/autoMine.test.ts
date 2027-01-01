import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { nextTick } from "vue";

const wallet = vi.hoisted(() => ({
  mnemonic: "words",
  invoiceHistory: [] as any[],
  redeemToPool: vi.fn(async () => ({ state: "PENDING" })),
}));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet }));

const notify = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn() }));
vi.mock("src/js/notify", async (importOriginal) => ({
  ...(await importOriginal<any>()),
  notifySuccess: notify.success,
  notifyWarning: notify.warning,
}));

const http = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("axios", async (importOriginal) => {
  const actual: any = await importOriginal();
  return { ...actual, default: { ...actual.default, post: http.post } };
});

import { useMineTermsStore } from "src/stores/mineTerms";
import {
  askAutoMineTerms,
  AUTO_MINE_RETRY_MS,
  AUTO_MINE_TICK_MS,
  canAutoMine,
  currentEpochProofs,
  primaryPool,
  redemptionOpen,
  useAutoMineStore,
} from "src/stores/autoMine";
import { useMintsStore } from "src/stores/mints";
import { useProofsStore } from "src/stores/proofs";
import { useEpochsStore } from "src/stores/epochs";
import { usePriceStore } from "src/stores/price";
import { useSettingsStore } from "src/stores/settings";

const MINE = "https://mine.example";
const CASHU = "https://cashu.example";
const NOW_S = 1_800_000_000;

const mine = {
  url: MINE,
  keys: [],
  keysets: [
    { id: "kp", unit: "tih", active: false },
    { id: "k1", unit: "tih", active: false },
    { id: "k2", unit: "tih", active: true },
    { id: "k3", unit: "tih", active: false },
  ],
  info: { nuts: { 5: { methods: [{ method: "hashrate", unit: "tih" }] } } },
};
const cashu = {
  url: CASHU,
  keys: [],
  keysets: [{ id: "ks", unit: "sat", active: true }],
  info: { nuts: { 5: { methods: [{ method: "bolt11", unit: "sat" }] } } },
};

/** Epoch 2 is current; 1 expired; 3 future (locked); kp perpetual. */
const index = {
  epoch: 2,
  starts_at: NOW_S - 100,
  ends_at: NOW_S + 1000,
  epochs: [
    { epoch: 1, keyset_id: "k1", starts_at: 0, ends_at: NOW_S - 100 },
    {
      epoch: 2,
      keyset_id: "k2",
      starts_at: NOW_S - 100,
      ends_at: NOW_S + 1000,
    },
    {
      epoch: 3,
      keyset_id: "k3",
      starts_at: NOW_S + 1000,
      ends_at: NOW_S + 2000,
    },
  ],
  keysets: { kp: { perpetual: true } },
};

function setPool(ok = true) {
  const s = useSettingsStore();
  s.hashuPoolId = "other";
  s.hashuPoolUrl = ok ? "stratum+tcp://pool.example:3333" : "";
  s.hashuWorkerName = "me.rig";
  s.hashuWorkerPassword = "";
  s.hashuFallbackPools = [
    {
      poolId: "other",
      poolUrl: "stratum+tcp://b1.example:3333",
      workerName: "me.b1",
      workerPassword: "",
    },
    {
      poolId: "other",
      poolUrl: "stratum+tcp://b2.example:3333",
      workerName: "me.b2",
      workerPassword: "",
    },
  ];
}

function hold(list: { id: string; amount: number; reserved?: boolean }[]) {
  useProofsStore().proofs = list.map((p, i) => ({
    secret: `s${i}`,
    C: "c",
    reserved: false,
    ...p,
  })) as any;
}

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(NOW_S * 1000);
  wallet.mnemonic = "words";
  wallet.invoiceHistory = [];
  wallet.redeemToPool.mockResolvedValue({ state: "PENDING" });
  useMintsStore().mints = [
    JSON.parse(JSON.stringify(mine)),
    JSON.parse(JSON.stringify(cashu)),
  ];
  const price = usePriceStore();
  price.fetchHashuInfo = vi.fn(async (url: string) => {
    price.hashuPrices = {
      ...price.hashuPrices,
      [url]: { msatPerPih: 600, minRedeemTih: 1024, updated: 0 } as any,
    };
    price.hashuMaxFallbackPools = { [url]: 1 };
    price.hashuRedeemerControls = { [url]: true };
  }) as any;
  const epochs = useEpochsStore();
  epochs.refresh = vi.fn(async () => undefined) as any;
  setPool();
  http.post.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("auto mine helpers", () => {
  it("knows which mines redeem to pools", () => {
    expect(canAutoMine(mine)).toBe(true);
    expect(canAutoMine(cashu)).toBe(false);
  });

  it("reads the Primary pool from settings", () => {
    expect(primaryPool()).toEqual({
      poolUrl: "stratum+tcp://pool.example:3333",
      workerName: "me.rig",
      workerPassword: undefined,
    });
    useSettingsStore().hashuWorkerPassword = "x";
    expect(primaryPool()?.workerPassword).toBe("x");
    useSettingsStore().hashuWorkerName = " ";
    expect(primaryPool()).toBeNull();
    setPool(false);
    expect(primaryPool()).toBeNull();
  });

  it("spends only the current epoch's vouchers on a mine with epochs", () => {
    hold([
      { id: "kp", amount: 1 },
      { id: "k1", amount: 2 },
      { id: "k2", amount: 1024 },
      { id: "k2", amount: 512, reserved: true },
      { id: "k3", amount: 4096 },
      { id: "ks", amount: 9 },
    ]);
    // Without an index every spendable TiH voucher counts.
    expect(currentEpochProofs(MINE).map((p) => p.id)).toEqual([
      "kp",
      "k1",
      "k2",
      "k3",
    ]);
    useEpochsStore().indexes = {
      [MINE]: { index: index as any, fetchedAt: Date.now() },
    };
    expect(currentEpochProofs(MINE).map((p) => p.amount)).toEqual([1024]);
    expect(currentEpochProofs("https://gone.example")).toEqual([]);
  });
});

describe("useAutoMineStore", () => {
  it("is off by default and needs a Primary pool to turn on", async () => {
    const s = useAutoMineStore();
    expect(s.isOn(MINE)).toBe(false);
    setPool(false);
    expect(await s.setOn(MINE, true)).toBe(false);
    expect(notify.warning).toHaveBeenCalledWith(
      "Set a Primary pool and worker first"
    );
    expect(s.isOn(MINE)).toBe(false);
    expect(localStorage.getItem("hashu.autoMine")).toBe("{}");
  });

  it("redeems the balance to the Primary pool when switched on", async () => {
    hold([
      { id: "k2", amount: 1024 },
      { id: "k2", amount: 512 },
    ]);
    const s = useAutoMineStore();
    expect(await s.setOn(MINE, true)).toBe(true);
    expect(JSON.parse(localStorage.getItem("hashu.autoMine")!)).toEqual({
      [MINE]: true,
    });
    expect(wallet.redeemToPool).toHaveBeenCalledTimes(1);
    const [input, priority] = wallet.redeemToPool.mock.calls[0] as any;
    expect(priority).toBe("background");
    expect(input).toMatchObject({
      poolUrl: "stratum+tcp://pool.example:3333",
      workerName: "me.rig",
      amountTih: 1536,
      mintUrl: MINE,
      stopKey: true,
      fallbackPools: [
        { pool_url: "stratum+tcp://b1.example:3333", worker_name: "me.b1" },
      ],
    });
    expect(input.proofs).toHaveLength(2);
    expect(notify.success).toHaveBeenCalledWith(
      expect.stringContaining("Auto mining")
    );
    expect(s.starting).toEqual({});

    await s.setOn(MINE, false);
    expect(s.isOn(MINE)).toBe(false);
    expect(await s.check(MINE)).toBe(false);
  });

  it("waits while a redemption at that mine is open", async () => {
    hold([{ id: "k2", amount: 2048 }]);
    const row = (mint: string, status: string) => ({
      type: "hashrate",
      quote: `q-${mint}-${status}`,
      mint,
      amount: -1024,
      status,
      date: "2026-12-31T00:00:00Z",
    });
    // Another mine's open redemption and this mine's finished one don't hold it.
    wallet.invoiceHistory = [row(CASHU, "pending"), row(MINE, "paid")];
    const s = useAutoMineStore();
    s.enabled = { [MINE]: true };
    // Open here, even started by hand (URL written differently).
    wallet.invoiceHistory.push(row(`${MINE}/`, "pending"));
    expect(redemptionOpen(MINE)).toBe(true);
    expect(await s.check(MINE)).toBe(false);
    expect(wallet.redeemToPool).not.toHaveBeenCalled();
    expect(s.failedAt).toEqual({});

    wallet.invoiceHistory[2].status = "paid";
    expect(redemptionOpen(MINE)).toBe(false);
    expect(await s.check(MINE)).toBe(true);
    expect(wallet.redeemToPool).toHaveBeenCalledTimes(1);
  });

  it("leaves out backups the mine doesn't redeem to", async () => {
    hold([{ id: "k2", amount: 2048 }]);
    const price = usePriceStore();
    price.hashuMaxFallbackPools = { [MINE]: 2 };
    price.hashuRedeemPools = { [MINE]: ["pool.example"] };
    const s = useAutoMineStore();
    expect(await s.setOn(MINE, true)).toBe(true);
    const [input] = wallet.redeemToPool.mock.calls[0] as any;
    expect(input.fallbackPools).toEqual([]);
  });

  it("waits below the floor and without seed words, pool or support", async () => {
    const s = useAutoMineStore();
    hold([{ id: "k2", amount: 1000 }]);
    await s.setOn(MINE, true);
    expect(wallet.redeemToPool).not.toHaveBeenCalled();

    hold([{ id: "k2", amount: 2048 }]);
    wallet.mnemonic = "";
    expect(await s.check(MINE)).toBe(false);
    wallet.mnemonic = "words";

    setPool(false);
    expect(await s.check(MINE)).toBe(false);
    setPool();

    s.enabled = { ...s.enabled, [CASHU]: true, "https://gone.example": true };
    expect(await s.check(CASHU)).toBe(false);
    expect(await s.check("https://gone.example")).toBe(false);

    s.starting = { [MINE]: true };
    expect(await s.check(MINE)).toBe(false);
    s.starting = {};

    // Miners offline: the mine would refuse it.
    const price = usePriceStore();
    price.hashuDelivery = { [MINE]: { rigs: 0 } as any };
    expect(await s.check(MINE)).toBe(false);
    price.hashuDelivery = { [MINE]: { rigs: 1 } as any };
    expect(wallet.redeemToPool).not.toHaveBeenCalled();

    expect(await s.check(MINE)).toBe(true);
  });

  it("uses the 1 PiH floor when the mine gives none, and known info", async () => {
    const price = usePriceStore();
    price.fetchHashuInfo = vi.fn(async () => {}) as any;
    hold([{ id: "k2", amount: 1023 }]);
    const s = useAutoMineStore();
    await s.setOn(MINE, true);
    expect(wallet.redeemToPool).not.toHaveBeenCalled();
    hold([{ id: "k2", amount: 1024 }]);
    expect(await s.check(MINE)).toBe(true);
    const [input] = wallet.redeemToPool.mock.calls[0] as any;
    expect(input.fallbackPools).toEqual([]);
    expect(input.stopKey).toBe(false);

    // Known info isn't fetched again (the mine names no seller).
    price.hashuSeller = { [MINE]: null };
    price.hashuPrices = {
      [MINE]: { msatPerPih: 1, minRedeemTih: 2048 } as any,
    };
    (price.fetchHashuInfo as any).mockClear();
    expect(await s.check(MINE)).toBe(false);
    expect(price.fetchHashuInfo).not.toHaveBeenCalled();
  });

  it("asks for the mine's terms before switching on, and waits for them", async () => {
    const price = usePriceStore();
    price.hashuSeller = { [MINE]: { name: "S", termsUrl: `${MINE}/terms/` } };
    hold([{ id: "k2", amount: 4096 }]);
    const s = useAutoMineStore();
    const terms = useMineTermsStore();
    expect(await s.setOn(MINE, true)).toBe(false);
    expect(s.isOn(MINE)).toBe(false);
    expect(terms.asking?.mintUrl).toBe(MINE);
    await terms.confirm();
    expect(s.isOn(MINE)).toBe(true);
    expect(wallet.redeemToPool).toHaveBeenCalledTimes(1);
  });

  it("waits at a mine switched on before its terms were agreed", async () => {
    const price = usePriceStore();
    price.hashuSeller = { [MINE]: { name: "S", termsUrl: `${MINE}/terms/` } };
    hold([{ id: "k2", amount: 4096 }]);
    const s = useAutoMineStore();
    s.enabled = { [MINE]: true };
    expect(await s.check(MINE)).toBe(false);
    expect(wallet.redeemToPool).not.toHaveBeenCalled();

    // Opening the wallet asks; agreeing lets it redeem.
    await askAutoMineTerms();
    const terms = useMineTermsStore();
    expect(terms.asking?.mintUrl).toBe(MINE);
    await terms.confirm();
    expect(wallet.redeemToPool).toHaveBeenCalledTimes(1);

    // Nothing left to ask.
    await askAutoMineTerms();
    expect(terms.asking).toBeNull();
  });

  it("backs off after a failed start", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    wallet.redeemToPool.mockRejectedValueOnce(new Error("pool down"));
    hold([{ id: "k2", amount: 4096 }]);
    const s = useAutoMineStore();
    await s.setOn(MINE, true);
    expect(wallet.redeemToPool).toHaveBeenCalledTimes(1);
    expect(s.failedAt[MINE]).toBe(NOW_S * 1000);
    expect(await s.check(MINE)).toBe(false);
    vi.setSystemTime(NOW_S * 1000 + AUTO_MINE_RETRY_MS);
    expect(await s.check(MINE)).toBe(true);
    // Switching on again clears the wait.
    wallet.redeemToPool.mockRejectedValueOnce(new Error("again"));
    await s.check(MINE);
    await s.setOn(MINE, true);
    expect(wallet.redeemToPool).toHaveBeenCalledTimes(4);
  });

  it("checks when vouchers arrive and every minute", async () => {
    const s = useAutoMineStore();
    s.enabled = { [MINE]: true };
    const check = vi.spyOn(s, "check").mockResolvedValue(false);
    const stop = s.start();
    expect(s.start()).toBeTypeOf("function");
    await Promise.resolve();
    expect(check).toHaveBeenCalledTimes(1);
    hold([{ id: "k2", amount: 4096 }]);
    await nextTick();
    await Promise.resolve();
    expect(check).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(AUTO_MINE_TICK_MS);
    expect(check).toHaveBeenCalledTimes(3);
    stop();
    expect(s.started).toBe(false);
    await vi.advanceTimersByTimeAsync(AUTO_MINE_TICK_MS);
    expect(check).toHaveBeenCalledTimes(3);
  });

  describe("pool test", () => {
    const plain = { ok: true, transport: "plain", encrypted: false };
    beforeEach(() => {
      hold([{ id: "k2", amount: 4096 }]);
      const price = usePriceStore();
      const fetch = price.fetchHashuInfo as any;
      price.fetchHashuInfo = vi.fn(async (url: string) => {
        await fetch(url);
        price.hashuPoolCheck = { [url]: true };
      }) as any;
      vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    it("tests the Primary pool and goes ahead when it's encrypted", async () => {
      http.post.mockResolvedValueOnce({
        data: { ok: true, transport: "tls", encrypted: true },
      });
      await useAutoMineStore().setOn(MINE, true);
      expect(http.post).toHaveBeenCalledWith(
        `${MINE}/checkout/api/pool-check`,
        {
          pool_url: "stratum+tcp://pool.example:3333",
          worker_name: "me.rig",
          worker_password: undefined,
        },
        { timeout: 25000 }
      );
      expect(wallet.redeemToPool).toHaveBeenCalledTimes(1);
      expect(notify.success).toHaveBeenCalled();
    });

    it("waits on a plain pool when blocked and says so once", async () => {
      http.post.mockResolvedValue({ data: plain });
      const s = useAutoMineStore();
      await s.setOn(MINE, true);
      expect(wallet.redeemToPool).not.toHaveBeenCalled();
      expect(notify.warning).toHaveBeenCalledTimes(1);
      expect(notify.warning.mock.calls[0][0]).toMatch(/isn't encrypted/);
      vi.setSystemTime(NOW_S * 1000 + AUTO_MINE_RETRY_MS);
      expect(await s.check(MINE)).toBe(false);
      expect(notify.warning).toHaveBeenCalledTimes(1);
      // Switching it on again shows the reason again.
      await s.setOn(MINE, true);
      expect(notify.warning).toHaveBeenCalledTimes(2);
    });

    it("goes ahead on a plain pool with a warning under Warn", async () => {
      useSettingsStore().hashuPlainPools = "warn";
      http.post.mockResolvedValueOnce({ data: plain });
      await useAutoMineStore().setOn(MINE, true);
      expect(wallet.redeemToPool).toHaveBeenCalledTimes(1);
      expect(notify.warning.mock.calls[0][0]).toMatch(/unencrypted pool/);
      expect(notify.success).not.toHaveBeenCalled();
    });

    it("goes ahead quietly on a plain pool under Allow", async () => {
      useSettingsStore().hashuPlainPools = "allow";
      http.post.mockResolvedValueOnce({ data: plain });
      await useAutoMineStore().setOn(MINE, true);
      expect(wallet.redeemToPool).toHaveBeenCalledTimes(1);
      expect(notify.success).toHaveBeenCalled();
      expect(notify.warning).not.toHaveBeenCalled();
    });

    it("waits when the test fails or the mine refuses the pool", async () => {
      useSettingsStore().hashuPlainPools = "allow";
      const s = useAutoMineStore();
      http.post.mockResolvedValueOnce({
        data: { ...plain, ok: false, stage: "connect" },
      });
      await s.setOn(MINE, true);
      expect(notify.warning.mock.calls[0][0]).toBe(
        "Auto mine is waiting: pool test failed (connect)."
      );
      http.post.mockResolvedValueOnce({
        data: { ...plain, ok: false },
      });
      await s.setOn(MINE, true);
      expect(notify.warning.mock.calls[1][0]).toMatch(/pool test failed \(\)/);
      http.post.mockRejectedValueOnce({
        response: { status: 400, data: { error: "private address" } },
      });
      await s.setOn(MINE, true);
      expect(notify.warning.mock.calls[2][0]).toBe(
        "Auto mine is waiting: the mine refused your pool (private address)."
      );
      expect(wallet.redeemToPool).not.toHaveBeenCalled();
    });

    it("goes ahead when the test itself can't run", async () => {
      http.post.mockRejectedValueOnce(new Error("timeout"));
      await useAutoMineStore().setOn(MINE, true);
      expect(wallet.redeemToPool).toHaveBeenCalledTimes(1);
    });
  });
});
