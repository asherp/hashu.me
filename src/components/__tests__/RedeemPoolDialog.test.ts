import "fake-indexeddb/auto";
import { ShareReplay } from "src/js/share-replay";
import { markRaw } from "vue";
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
import { useUiStore } from "src/stores/ui";
import { useMintsStore } from "src/stores/mints";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";
import { usePriceStore } from "src/stores/price";
import { useSettingsStore } from "src/stores/settings";
import { useProofsStore } from "src/stores/proofs";
import { cashuDb } from "src/stores/dexie";
import { MINT_LOCKED } from "src/stores/walletMelt";
import { useAutoMineStore } from "src/stores/autoMine";
import { useMineTermsStore } from "src/stores/mineTerms";
import { useRedemptionSharesStore } from "src/stores/redemptionShares";
import { useEpochsStore } from "src/stores/epochs";

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("axios", async (importOriginal) => {
  const actual: any = await importOriginal();
  const mocked = { ...actual.default, get: http.get, post: http.post };
  return { ...actual, default: mocked };
});

const notify = vi.hoisted(() => ({ success: vi.fn() }));
vi.mock("src/js/notify", async (importOriginal) => ({
  ...(await importOriginal<any>()),
  notifySuccess: notify.success,
}));

// The wallet store needs the whole app around it; the dialog only reads
// its history and seed and calls two actions.
const wallet = vi.hoisted(() => ({ store: null as any }));
vi.mock("src/stores/wallet", async () => {
  const { reactive } = await import("vue");
  wallet.store = reactive({
    invoiceHistory: [] as any[],
    seed: new Uint8Array(64),
    redeemToPool: async () => undefined as any,
    checkOutgoingInvoice: async () => undefined as any,
  });
  return { useWalletStore: () => wallet.store };
});

// The stop secret needs the wallet seed; its derivation has its own tests.
vi.mock("src/js/hashu-redeem", async (importOriginal) => ({
  ...(await importOriginal<any>()),
  stopSecretFor: async (_seed: unknown, nonce: string) => `secret-${nonce}`,
}));

const MINT = "https://mine.example";
const POOL = "stratum+ssl://pool.example:3333";
const REQUEST = JSON.stringify({
  pool_url: POOL,
  worker_name: "me.rig",
  amount_tih: 4096,
  nonce: "abcd",
});

let RedeemPoolDialog: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  RedeemPoolDialog = (await import("../RedeemPoolDialog.vue")).default;
});

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  const mints = useMintsStore();
  mints.mints = [
    {
      url: MINT,
      keys: [],
      keysets: [{ id: "kt", unit: "tih", active: true }],
      info: { name: "Hashu" },
    } as any,
  ];
  mints.activeMintUrl = MINT;
  mints.activeUnit = "tih";
  const settings = useSettingsStore();
  settings.hashuPoolId = "custom";
  settings.hashuPoolUrl = POOL;
  settings.hashuWorkerName = "me.rig";
  settings.hashuWorkerPassword = "";
  const price = usePriceStore();
  price.fetchHashuInfo = vi.fn(async () => {}) as any;
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = "";
});

const VOUCHER = { id: "kt", amount: 8192, secret: "s", C: "c" };

async function open() {
  // The proofs store reloads the active mint's vouchers from the database
  // whenever its live query fires, which on a busy CI runner can be after
  // the settles below. Keep the voucher in the database too, so a late
  // reload finds it instead of emptying the balance.
  await cashuDb.proofs.put({ ...VOUCHER, reserved: false } as any);
  // Opened after mounting, as the app does: opening starts it.
  useUiStore().showRedeemPoolDialog = false;
  wrapper = await mountApp(RedeemPoolDialog);
  useUiStore().showRedeemPoolDialog = true;
  await settle();
  // Mounting starts the proofs store, which recomputes the balance from
  // the (empty) database: give the active mint its vouchers again.
  useMintsStore().activeProofs = [{ ...VOUCHER } as any];
  await settle();
  return wrapper;
}

const text = () => document.body.textContent ?? "";

describe("redeem form", () => {
  it("shows where it redeems from and what's available", async () => {
    await open();
    expect(text()).toContain("Redeem to pool");
    expect(text()).toContain("mine.example");
    expect(text()).toContain("Hashu");
    expect(wrapper!.vm.balance).toBe(8192);
    expect(wrapper!.vm.minTih).toBe(1024);
  });

  it("keeps the how-it-works text behind the amount's help chip", async () => {
    await open();
    expect(text()).not.toContain("Only the hashes delivered");
    const chip = wrapper!.findComponent({ name: "HelpChip" });
    expect(chip.props("text")).toContain("Only the hashes delivered");
    expect(text()).toContain("Amount (");
  });

  it("checks the amount against the minimum and the balance", async () => {
    const w = await open();
    expect(w.vm.amountError).toBe("");
    w.vm.amountTih = 500;
    expect(w.vm.amountError).toMatch(/^At least/);
    w.vm.amountTih = 1.5 as any;
    expect(w.vm.amountError).toMatch(/^At least/);
    w.vm.amountTih = 9000;
    expect(w.vm.amountError).toMatch(/^More than your balance/);
    w.vm.amountTih = 2048;
    expect(w.vm.amountError).toBe("");
    expect(w.vm.canRedeem).toBe(true);
    useSettingsStore().hashuWorkerName = " ";
    expect(w.vm.canRedeem).toBe(false);
  });

  it("draws the amount as the bits the redemption starts with", async () => {
    const w = await open();
    const bits = () =>
      Array.from(
        document.querySelectorAll(
          '[data-testid="redeem-amount-bits"] [data-testid="share-left-bit"]'
        ),
        (b) => (b.classList.contains("bit-on") ? "1" : "0")
      ).join("");
    w.vm.amountTih = 0;
    await settle();
    expect(document.querySelector('[data-testid="redeem-amount-bits"]')).toBe(
      null
    );
    w.vm.amountTih = 5;
    await settle();
    expect(bits()).toBe("101");
    // Dragging the slider redraws it as it goes.
    w.vm.amountTih = 2048.7 as any;
    await settle();
    expect(bits()).toBe("100000000000");
    expect(
      document.querySelectorAll(
        '[data-testid="redeem-amount-bits"] [data-testid="share-right-bit"]'
      ).length
    ).toBe(0);
  });

  it("won't redeem while the mine's miners are offline", async () => {
    const w = await open();
    w.vm.amountTih = 2048;
    const price = usePriceStore();
    price.hashuDelivery = { [MINT]: { hashrate_hs: 0, rigs: 0 } as any };
    await settle();
    expect(w.vm.canRedeem).toBe(false);
    expect(w.vm.redeemLabel).toBe("Miners offline");
    expect(
      document.querySelector('[data-testid="redeem-submit"]')?.textContent
    ).toContain("Miners offline");
    // Down past the mine's limit, even with a rig counted.
    price.hashuDelivery = {
      [MINT]: { hashrate_hs: 1, rigs: 1, rigs_down_since_ms: 5 } as any,
    };
    expect(w.vm.canRedeem).toBe(false);
    // Back up; an older mine with no rig count never reads as offline.
    price.hashuDelivery = { [MINT]: { hashrate_hs: 1, rigs: 1 } as any };
    expect(w.vm.canRedeem).toBe(true);
    expect(w.vm.redeemLabel).toBe("Redeem");
    price.hashuDelivery = { [MINT]: { hashrate_hs: 0 } as any };
    expect(w.vm.canRedeem).toBe(true);
  });

  it("types the amount in the display unit", async () => {
    const settings = useSettingsStore();
    settings.hashuDisplayUnit = "PiH" as any;
    settings.hashuAutoScaleUnit = false;
    const w = await open();
    expect(w.vm.typedUnit).toBe("PiH");
    expect(text()).toContain("Amount (PiH)");
    // The q-input puts the test id on its input element.
    const input = document.body.querySelector(
      'input[data-testid="redeem-amount"]'
    ) as HTMLInputElement;
    input.value = "2.5";
    input.dispatchEvent(new Event("input"));
    await settle();
    expect(w.vm.amountTih).toBe(2560);
    expect(w.vm.amountError).toBe("");
    input.value = "0.5";
    input.dispatchEvent(new Event("input"));
    await settle();
    // The minimum reads in the display unit too.
    expect(w.vm.amountError).toBe("At least 1 PiH");
    settings.hashuDisplayUnit = "TiH" as any;
    await settle();
    expect(w.vm.typedUnit).toBe("TiH");
  });

  it("warns that Hashpool doesn't pay a new key's first minutes", async () => {
    const HP = "https://mint.hashpool.dev";
    const KEY = `02${"ab".repeat(32)}`;
    useMintsStore().mints.push({
      url: HP,
      keys: [],
      keysets: [],
      info: { nuts: { 4: { methods: [{ method: "ehash" }] } } },
    } as any);
    const settings = useSettingsStore();
    settings.hashuPoolUrl = "stratum+tcp://stratum.hashpool.dev:34256";
    settings.hashuWorkerName = `${KEY}.hashu`;
    const miner = useHashpoolMinerStore();
    const read = vi.spyOn(miner, "refreshEarned").mockResolvedValue(undefined);
    const w = await open();
    // Its earnings are read first; until then, no warning.
    expect(read).toHaveBeenCalledWith(HP, [KEY]);
    expect(w.vm.newKeyWarning).toBe("");
    miner.earned = { [HP]: { [KEY]: {} } };
    await settle();
    expect(w.vm.newKeyWarning).toBe(
      "New key: Hashpool doesn't pay for its first 5 min."
    );
    expect(
      document.querySelector('[data-testid="redeem-new-key"]')
    ).not.toBeNull();
    // A key that has earned: no warning.
    miner.earned = { [HP]: { [KEY]: { hash_x_1: 3 } } };
    expect(w.vm.newKeyWarning).toBe("");
    // A mine that mines it to its own key and passes the ehash on: none.
    miner.earned = { [HP]: { [KEY]: {} } };
    usePriceStore().hashuEhashSweep = { [MINT]: [HP + "/"] };
    expect(w.vm.newKeyWarning).toBe("");
    usePriceStore().hashuEhashSweep = {};
    read.mockRestore();
  });

  it("estimates delivery from the mine's hashrate and queue", async () => {
    const w = await open();
    const price = usePriceStore();
    w.vm.amountTih = 2048;
    expect(w.vm.estimateText).toBe("");
    price.hashuDelivery = {
      [MINT]: { hashrate_hs: 0, queue_tih: 0 } as any,
    };
    expect(w.vm.estimateText).toBe("");
    expect(w.vm.etaNote).toBe("");
    price.hashuDelivery = {
      [MINT]: {
        hashrate_hs: 2 ** 40,
        queue_tih: 10,
        start_in_s: 600,
      } as any,
    };
    await settle();
    expect(w.vm.etaSeconds).toBe(2058);
    expect(w.vm.etaShort).toMatch(/^~/);
    expect(w.vm.etaNote).toMatch(/All rigs busy/);
    expect(w.vm.estimateText).toMatch(/Estimated time to redeem/);
    expect(w.vm.estimateText).toMatch(/still owed to open redemptions/);
    expect(w.vm.estimateText).not.toMatch(/rental/);
    expect(w.vm.estimateText).not.toMatch(/would rent/);
    price.hashuDelivery = {
      [MINT]: {
        ...price.hashuDelivery[MINT],
        available_hashrate_hs: 100 * 2 ** 40,
      },
    } as any;
    expect(w.vm.estimateText).toMatch(/plus rigs it would rent/);
    price.hashuDelivery = {
      [MINT]: { hashrate_hs: 2 ** 40, queue_tih: 10, start_in_s: 600 } as any,
    };
    await settle();
    expect(document.querySelector('[data-testid="redeem-eta"]')).not.toBeNull();

    price.hashuDelivery = {
      [MINT]: { hashrate_hs: 2 ** 40, queue_tih: 5 } as any,
    };
    // Just the ETA: no line about sharing rigs.
    expect(w.vm.etaNote).toBe("");
    expect(w.vm.amountHint).toBe("");
  });

  it("mentions vouchers the mine still holds and backups it can't take", async () => {
    useSettingsStore().hashuFallbackPools = [
      {
        poolId: "custom",
        poolUrl: "stratum+ssl://backup.example:3333",
        workerName: "me.b",
      },
    ] as any;
    const w = await open();
    useProofsStore().proofs = [
      { id: "kt", amount: 2048, reserved: true, quote: MINT_LOCKED } as any,
      { id: "kt", amount: 1, reserved: false } as any,
    ];
    await settle();
    expect(w.vm.heldByMint).toBe(2048);
    expect(
      document.querySelector('[data-testid="redeem-held"]')
    ).not.toBeNull();
    expect(w.vm.backupsUnsupported).toBe(true);
    expect(w.vm.sentFallbacks).toEqual([]);
    expect(w.vm.backupLabel).toMatch(/1/);
    usePriceStore().hashuMaxFallbackPools = { [MINT]: 2 };
    expect(w.vm.sentFallbacks).toHaveLength(1);
  });
});

describe("mine with a pool list", () => {
  it("won't redeem to an unlisted main or backup pool", async () => {
    useSettingsStore().hashuFallbackPools = [
      {
        poolId: "custom",
        poolUrl: "stratum+ssl://backup.example:3333",
        workerName: "me.b",
      },
    ] as any;
    const price = usePriceStore();
    price.hashuMaxFallbackPools = { [MINT]: 1 };
    const w = await open();
    w.vm.amountTih = 2048;
    await settle();
    expect(w.vm.canRedeem).toBe(true);
    const host = "pool.example";
    price.hashuRedeemPools = { [MINT]: ["backup.example"] };
    await settle();
    expect(w.vm.poolListedHere(MINT)).toBe(false);
    expect(w.vm.canRedeem).toBe(false);
    price.hashuRedeemPools = { [MINT]: [host] };
    await settle();
    expect(w.vm.unlistedBackup).toBe("backup.example");
    expect(
      document.querySelector('[data-testid="redeem-backup-unlisted"]')
        ?.textContent
    ).toContain("doesn't redeem to backup.example");
    expect(w.vm.canRedeem).toBe(false);
    price.hashuRedeemPools = { [MINT]: [host, "backup.example"] };
    await settle();
    expect(w.vm.unlistedBackup).toBe("");
    expect(w.vm.canRedeem).toBe(true);
  });
});

describe("ended epochs", () => {
  it("leaves their vouchers out of what's available, without a note", async () => {
    const now = Math.floor(Date.now() / 1000);
    useMintsStore().mints[0].keysets = [
      { id: "kt", unit: "tih", active: true },
      { id: "k485", unit: "tih", active: false },
    ] as any;
    const epochs = useEpochsStore();
    epochs.clock = now * 1000;
    epochs.indexes = {
      [MINT]: {
        fetchedAt: Date.now(),
        index: {
          tip_height: 0,
          epoch: 486,
          blocks_left: 100,
          ends_at: now + 60_000,
          epochs: [],
          keysets: {
            k485: { epoch: 485, perpetual: false, active: false },
            kt: { epoch: 486, perpetual: false, active: true },
          },
        },
      },
    } as any;
    const w = await open();
    const proofs = useProofsStore();
    proofs.proofs = [
      { ...VOUCHER, reserved: false } as any,
      { id: "k485", amount: 32768, secret: "old", C: "c", reserved: false },
    ] as any;
    proofs.updateActiveProofs();
    await settle();
    expect(w.vm.balance).toBe(8192);
    expect(
      document.querySelector('[data-testid="redeem-expired-left-out"]')
    ).toBeNull();
    // Typing more than the current epoch holds is refused.
    w.vm.amountTih = 16384;
    expect(w.vm.amountError).not.toBe("");
  });
});

describe("pool test before redeeming", () => {
  beforeEach(() => {
    usePriceStore().hashuPoolCheck = { [MINT]: true };
  });

  it("goes ahead when the mine can't test pools", async () => {
    usePriceStore().hashuPoolCheck = {};
    const w = await open();
    expect(await w.vm.poolCheckPasses()).toBe(true);
    expect(http.post).not.toHaveBeenCalled();
  });

  it("passes an encrypted pool that accepted the worker", async () => {
    http.post.mockResolvedValueOnce({
      data: { ok: true, transport: "tls", encrypted: true },
    });
    const w = await open();
    expect(await w.vm.poolCheckPasses()).toBe(true);
    expect(http.post.mock.calls[0][0]).toBe(
      "https://mine.example/checkout/api/pool-check"
    );
    expect(w.vm.poolCheckText).toMatch(/over TLS/);
    expect(w.vm.poolCheckSummary).toBe("Connected · encrypted (TLS)");
    expect(w.vm.poolCheckIcon).toBe("lock");
    expect(w.vm.poolCheckClass).toBe("text-positive");
  });

  it("asks again for a plain or failing pool, then lets it through", async () => {
    http.post.mockResolvedValueOnce({
      data: {
        ok: false,
        transport: "plain",
        encrypted: false,
        stage: "connect",
      },
    });
    const w = await open();
    expect(await w.vm.poolCheckPasses()).toBe(false);
    expect(w.vm.poolCheckNeedsAck).toBe(true);
    expect(w.vm.redeemLabel).toBe("Redeem anyway");
    expect(w.vm.poolCheckText).toMatch(/Pool test failed: connect/);
    expect(w.vm.poolCheckText).toMatch(/not encrypted/);
    expect(w.vm.poolCheckSummary).toBe("Pool test failed");
    expect(w.vm.poolCheckIcon).toBe("error_outline");
    expect(w.vm.poolCheckClass).toBe("text-negative");
    expect(await w.vm.poolCheckPasses()).toBe(true);
    // Typing another worker forgets the test.
    useSettingsStore().hashuWorkerName = "me.other";
    expect(w.vm.poolCheckText).toBe("");
    expect(w.vm.poolCheckSummary).toBe("");
    expect(w.vm.poolCheckIcon).toBe("");
    expect(w.vm.poolCheckClass).toBe("");
    expect(w.vm.redeemLabel).toBe("Redeem");
  });

  it("warns about a plain pool that works", async () => {
    http.post.mockResolvedValueOnce({
      data: { ok: true, transport: "plain", encrypted: false },
    });
    const w = await open();
    await w.vm.poolCheckPasses();
    expect(w.vm.poolCheckIcon).toBe("lock_open");
    expect(w.vm.poolCheckClass).toBe("text-warning");
    expect(w.vm.poolCheckSummary).toBe("Connected · not encrypted");
    expect(w.vm.poolCheckText).toMatch(/stratum\+ssl/);
  });

  it("lets a plain pool through when Unencrypted pools is Warn or Allow", async () => {
    const plain = { ok: true, transport: "plain", encrypted: false };
    const settings = useSettingsStore();
    settings.hashuPlainPools = "warn";
    http.post.mockResolvedValueOnce({ data: plain });
    let w = await open();
    expect(await w.vm.poolCheckPasses()).toBe(true);
    expect(w.vm.poolCheckNeedsAck).toBe(false);
    expect(w.vm.redeemLabel).toBe("Redeem");
    expect(w.vm.poolCheckClass).toBe("text-warning");
    expect(w.vm.poolCheckText).toMatch(/stratum\+ssl/);
    expect(w.vm.poolCheckText).not.toMatch(/Redeem anyway/);
    w.unmount();

    settings.hashuPlainPools = "allow";
    http.post.mockResolvedValueOnce({ data: plain });
    w = await open();
    expect(await w.vm.poolCheckPasses()).toBe(true);
    expect(w.vm.poolCheckClass).toBe("text-grey-6");
    expect(w.vm.poolCheckSummary).toBe("Connected · not encrypted");
    expect(w.vm.poolCheckText).not.toMatch(/stratum\+ssl/);
    w.unmount();

    // A failing pool still needs the second tap.
    http.post.mockResolvedValueOnce({
      data: { ok: false, transport: "plain", encrypted: false },
    });
    w = await open();
    expect(await w.vm.poolCheckPasses()).toBe(false);
    expect(w.vm.redeemLabel).toBe("Redeem anyway");
    settings.hashuPlainPools = "block";
  });

  it("names Stratum V2 in the one line", async () => {
    http.post.mockResolvedValueOnce({
      data: { ok: true, transport: "sv2", encrypted: true },
    });
    const w = await open();
    await w.vm.poolCheckPasses();
    expect(w.vm.poolCheckSummary).toBe("Connected · encrypted (Stratum V2)");
  });

  it("shows the mine's refusal and blocks", async () => {
    http.post.mockRejectedValueOnce({
      response: { status: 400, data: { error: "private address" } },
    });
    const w = await open();
    expect(await w.vm.poolCheckPasses()).toBe(false);
    expect(w.vm.poolCheckText).toBe("private address");
    expect(w.vm.poolCheckSummary).toBe("private address");
    expect(w.vm.poolCheckNeedsAck).toBe(false);
  });

  it("doesn't block when the test itself fails", async () => {
    http.post.mockRejectedValueOnce(new Error("timeout"));
    const w = await open();
    expect(await w.vm.poolCheckPasses()).toBe(true);
  });
});

describe("a redemption", () => {
  function startedRedemption(state = "UNPAID") {
    const ws = wallet.store;
    ws.redeemToPool = vi.fn(async () => ({
      quote: { quote: "q1" },
      state,
      request: REQUEST,
    })) as any;
    return ws;
  }

  function historyEntry(status: "pending" | "paid", extra: any = {}) {
    wallet.store.invoiceHistory = [
      {
        type: "hashrate",
        quote: "q1",
        mint: MINT,
        request: REQUEST,
        amount: status === "paid" ? -3000 : -4096,
        status,
        date: "2026-12-01 10:00",
        paidDate: status === "paid" ? "2026-12-01 11:00" : undefined,
        ...extra,
      },
    ] as any;
  }

  it("starts, polls the mine and follows delivery", async () => {
    const ws = startedRedemption();
    historyEntry("pending");
    // One clock reading, so the rate is exactly 2^40 H/s however slow
    // the runner.
    const t = Date.now();
    http.get.mockResolvedValue({
      data: {
        state: "active",
        amount_tih: 4096,
        filled_tih: 1024,
        can_stop: true,
        pool_url: POOL,
        worker_name: "me.rig",
        serving_pool: 1,
        serving_pool_url: "stratum+ssl://backup.example:3333",
        // 2^40 hashes a second for a minute: about 1 TH/s.
        track: {
          opened_ms: t - 60_000,
          points: [
            [t - 60_000, 0],
            [t, 60 * 2 ** 40],
          ],
        },
        now_ms: t,
      },
    });
    const w = await open();
    w.vm.amountTih = 4096;
    await w.vm.redeem();
    await settle();
    expect(ws.redeemToPool).toHaveBeenCalledWith(
      expect.objectContaining({
        poolUrl: POOL,
        workerName: "me.rig",
        amountTih: 4096,
        stopKey: false,
      })
    );
    expect(w.vm.started).toBe(true);
    expect(w.vm.progressUrl).toMatch(
      /^https:\/\/mine\.example\/checkout\/api\/redemption\/[0-9a-f]{32}$/
    );
    const bar = document.querySelector('[data-testid="share-transfer"]')!;
    expect(bar.textContent).toMatch(/remaining.*of .* delivered/s);
    expect(w.vm.showControls).toBe(true);
    expect(w.vm.backupNotice).toBe(
      `${POOL.replace(
        /^[a-z+]+:\/\//,
        ""
      )} isn't taking work. Mining at backup backup.example:3333.`
    );
    // The logo and Pool/Worker rows follow the pool getting the work.
    expect(w.vm.servingPoolUrl).toBe("stratum+ssl://backup.example:3333");
    expect(w.vm.servingWorker).toBe("me.rig");
    expect(
      w.vm.detailRows.find((r: any) => r.value === "backup.example:3333")
    ).toBeTruthy();
    // A newer mine says why, in the pool's words.
    w.vm.progress = {
      ...w.vm.progress,
      serving_pool_reason: "10 shares rejected in a row (Stale share)",
    };
    expect(w.vm.backupNotice).toBe(
      "pool.example:3333 isn't taking work (10 shares rejected in a row (Stale share)). Mining at backup backup.example:3333."
    );
    // In the unit system's speed (Binary here), auto scaled.
    expect(w.vm.rateText).toMatch(/[0-9] [TP]iH\/s · .* left$/);
    // The replay timeline runs to the same estimate: 3072 TiH at 2^40 H/s.
    expect(w.vm.replayEtaMs).toBe(w.vm.progress.now_ms + 3072 * 1000);
    expect(w.vm.replayPausedLeftMs).toBeNull();
    // Paused: the time left at that speed stays, the finish moves on.
    w.vm.progress = { ...w.vm.progress, paused: true, rigs_hashrate_hs: null };
    expect(w.vm.replayEtaMs).toBeNull();
    expect(w.vm.replayPausedLeftMs).toBe(3072 * 1000);
    w.vm.progress = { ...w.vm.progress, paused: false };
    useSettingsStore().hashuAutoScaleUnit = false;
    expect(w.vm.rateText).toMatch(/TiH\/s · .* left$/);
    useSettingsStore().hashuAutoScaleUnit = true;
    useSettingsStore().setUnitSystem("decimal");
    expect(w.vm.rateText).toMatch(/H\/s · .* left$/);
    expect(w.vm.rateText).not.toMatch(/iH\/s/);
    useSettingsStore().setUnitSystem("binary");
    // "Live" sits at the end of the rate line only while the mine's share
    // stream is open; polled shares show no chip.
    const chip = () =>
      document.querySelector(
        '[data-testid="redeem-rate-row"] [data-testid="live-shares-chip"]'
      );
    expect(w.vm.sharesLive).toBe(false);
    expect(chip()).toBeNull();
    const shares = useRedemptionSharesStore();
    shares.streams[w.vm.progressUrl] = "live";
    await settle();
    expect(w.vm.sharesLive).toBe(true);
    expect(chip()?.textContent).toMatch(/Live/);
    expect(chip()?.getAttribute("data-past")).toBeNull();
    // Scrubbed into the past: greyed out; a tap goes back to now.
    const replay = markRaw(
      new ShareReplay([
        { creditedMs: Date.now(), filledTih: 1, flightMs: null },
      ])
    );
    const pause = vi.spyOn(replay, "pause");
    w.vm.shareReplay = replay;
    await settle();
    expect(chip()?.getAttribute("data-past")).toBe("true");
    (chip() as HTMLElement).click();
    await settle();
    expect(pause).toHaveBeenCalled();
    expect(w.vm.shareReplay).toBeNull();
    w.vm.toPresent(); // already there
    shares.streams[w.vm.progressUrl] = "unavailable";
    await settle();
    expect(chip()).toBeNull();
    delete shares.streams[w.vm.progressUrl];
    expect(w.vm.detailRows.map((r: any) => r.label)).toEqual([
      "Pool",
      "Worker",
      "Committed",
      "Started",
    ]);
    // Energy figures the sheet hands its share bar: the mine's stated
    // J/TH now, and the delivered work's.
    expect(w.vm.sheetJPerTh).toBeNull();
    expect(w.vm.deliveredJPerTh).toBeNull();
    usePriceStore().hashuEfficiency = {
      [w.vm.sheetMintUrl]: { jPerTh: 21.5, watts: 1 },
    };
    w.vm.progress = {
      ...w.vm.progress,
      delivered_efficiency: { j_per_th: 20 },
    };
    expect(w.vm.sheetJPerTh).toBe(21.5);
    expect(w.vm.deliveredJPerTh).toBe(20);
    usePriceStore().hashuEfficiency = {};
    w.vm.stopPolling();
  });

  it("tells the user when the sheet was closed while it started", async () => {
    startedRedemption();
    const w = await open();
    w.vm.amountTih = 2048;
    const pending = w.vm.redeem();
    useUiStore().showRedeemPoolDialog = false;
    await pending;
    expect(notify.success).toHaveBeenCalled();
    expect(w.vm.started).toBe(false);
  });

  it("asks for the mine's terms before a first redemption there", async () => {
    const ws = startedRedemption();
    usePriceStore().hashuSeller = {
      [MINT]: { name: "S", termsUrl: `${MINT}/terms/` },
    };
    const w = await open();
    w.vm.amountTih = 2048;
    await w.vm.redeem();
    expect(ws.redeemToPool).not.toHaveBeenCalled();
    const terms = useMineTermsStore();
    expect(terms.asking?.mintUrl).toBe(MINT);
    await terms.confirm();
    await settle();
    expect(ws.redeemToPool).toHaveBeenCalledTimes(1);
    w.vm.stopPolling();
    usePriceStore().hashuSeller = {};
  });

  it("does nothing while the form isn't valid, and recovers from errors", async () => {
    const ws = startedRedemption();
    const w = await open();
    await w.vm.redeem();
    expect(ws.redeemToPool).not.toHaveBeenCalled();
    ws.redeemToPool = vi.fn(async () => {
      throw new Error("mine says no");
    }) as any;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    w.vm.amountTih = 2048;
    await w.vm.redeem();
    expect(err).toHaveBeenCalled();
    expect(w.vm.busy).toBe(false);
  });

  it("settles when delivery ends and the change is back", async () => {
    const ws = startedRedemption();
    historyEntry("pending");
    ws.checkOutgoingInvoice = vi.fn(async () => {
      historyEntry("paid", { amount: -3072 });
    }) as any;
    http.get.mockResolvedValue({
      data: { state: "completed", amount_tih: 4096, filled_tih: 3072 },
    });
    const w = await open();
    w.vm.amountTih = 4096;
    await w.vm.redeem();
    await settle();
    expect(ws.checkOutgoingInvoice).toHaveBeenCalledWith("q1", false);
    expect(w.vm.settled).toBe(true);
    expect(w.vm.settledText).toMatch(/^Stopped after delivering/);
    expect(w.vm.settledText).toMatch(/came back to your wallet/);
    // No "Live" chip once delivered, even while replaying shares.
    w.vm.shareReplay = markRaw(
      new ShareReplay([
        { creditedMs: Date.now(), filledTih: 1, flightMs: null },
      ])
    );
    await settle();
    expect(w.vm.showLiveChip).toBe(false);
    expect(
      document.querySelector('[data-testid="live-shares-chip"]')
    ).toBeNull();
  });

  it("says when the mine doesn't show progress", async () => {
    startedRedemption();
    http.get.mockRejectedValue(new Error("404"));
    const w = await open();
    w.vm.amountTih = 2048;
    await w.vm.redeem();
    await settle();
    expect(w.vm.progressUnavailable).toBe(true);
    w.vm.stopPolling();
  });

  it("reopens a finished one with its summary", async () => {
    historyEntry("paid", { amount: -4096 });
    http.get.mockResolvedValue({
      data: {
        state: "completed",
        amount_tih: 4096,
        filled_tih: 4096,
        pool_tih: [
          { pool_url: POOL, worker_name: "me.rig", tih: 2048 },
          {
            pool_url: "stratum+ssl://b.example:1",
            worker_name: "me.b",
            tih: 2048,
          },
        ],
      },
    });
    useUiStore().redeemPoolQuote = "q1";
    const w = await open();
    await settle();
    expect(w.vm.started).toBe(true);
    expect(w.vm.settled).toBe(true);
    expect(w.vm.showPoolTotals).toBe(true);
    expect(w.vm.settledText).toMatch(/^Delivered .* to 2 pools\.$/);
    expect(w.vm.detailRows.map((r: any) => r.label)).toContain("Finished");
    expect(text()).toContain("Hashes by pool");
  });

  it("chimes a finished one on opening, and on a jump to its end", async () => {
    const chime = await import("src/js/share-chime");
    const audio = await import("src/js/share-audio");
    const at = vi.spyOn(chime, "chimeAt").mockResolvedValue(true);
    const stop = vi.spyOn(audio, "stopChime");
    const stopNotes = vi.spyOn(audio, "stopShareNotes");
    vi.spyOn(audio, "pageHidden").mockReturnValue(false);
    const settings = useSettingsStore();
    historyEntry("paid", { amount: -4096 });
    http.get.mockResolvedValue({
      data: { state: "completed", amount_tih: 4096, filled_tih: 4096 },
    });
    settings.shareSounds = true;
    useUiStore().redeemPoolQuote = "q1";
    const w = await open();
    await settle();
    expect(at).toHaveBeenCalledTimes(1);
    expect(at).toHaveBeenCalledWith(w.vm.progressUrl);
    // A jump to the end, reported by the bar and the timeline: once.
    w.vm.chimedAt = 0;
    w.vm.chime();
    w.vm.chime();
    expect(at).toHaveBeenCalledTimes(2);
    // Sounds off: none.
    settings.shareSounds = false;
    w.vm.chimedAt = 0;
    w.vm.chime();
    expect(at).toHaveBeenCalledTimes(2);
    // Closing stops a chime still ringing.
    useUiStore().showRedeemPoolDialog = false;
    await settle();
    expect(stop).toHaveBeenCalled();
    expect(stopNotes).toHaveBeenCalled();
  });

  it("reopens a running one and polls it", async () => {
    historyEntry("pending");
    http.get.mockResolvedValue({
      data: {
        state: "active",
        amount_tih: 4096,
        filled_tih: 0,
        waiting_for_rig: true,
        start_in_s: 300,
      },
    });
    useUiStore().redeemPoolQuote = "q1";
    const w = await open();
    await settle();
    expect(w.vm.rigWaitText).toMatch(/Waiting for a rig/);
    w.vm.progress = { ...w.vm.progress, start_in_s: null };
    expect(w.vm.rigWaitText).toMatch(/once one frees up/);
    expect(w.vm.controlsUnsupported).toBe(false);
    w.vm.progress = { ...w.vm.progress, can_stop: false };
    expect(w.vm.controlsUnsupported).toBe(true);
    w.vm.stopPolling();
  });

  it("keeps the shares the mine sends for a running one", async () => {
    historyEntry("pending");
    const GENESIS =
      "0100000000000000000000000000000000000000000000000000000000000000" +
      "000000003ba3edfd7a7b12b27ac72c3e67768f617fc81bc3888a51323a9fb8aa" +
      "4b1e5e4a29ab5f49ffff001d1dac2b7c";
    const one = { seq: 0, header: GENESIS, target_bits: 0x1d00ffff, ntime: 1 };
    const { leafHash, merkleRootHex } = await import("src/js/share-proofs");
    http.get.mockImplementation(async (url: string) =>
      url.includes("/shares?")
        ? {
            data: {
              from: 0,
              next: 1,
              leaf_count: 1,
              more: false,
              root: merkleRootHex([leafHash(one)]),
              shares: [one],
            },
          }
        : { data: { state: "active", amount_tih: 4096, filled_tih: 1 } }
    );
    useUiStore().redeemPoolQuote = "q1";
    const w = await open();
    await settle(10);
    const shares = document.querySelector('[data-testid="redemption-shares"]');
    expect(shares?.textContent).toContain("Shares");
    expect(shares?.textContent).toContain("AuditPassed");
    w.vm.stopPolling();
  });

  it("puts the mine's logo left of the bar and the pool's right", async () => {
    historyEntry("pending");
    http.get.mockResolvedValue({
      data: {
        state: "active",
        amount_tih: 4096,
        filled_tih: 10,
        pool_url: "stratum+ssl://stratum.braiins.com:3443",
      },
    });
    useUiStore().redeemPoolQuote = "q1";
    const w = await open();
    await settle();
    const mine = () =>
      document.querySelector('[data-testid="redeem-mine-logo"]')!;
    const pool = () =>
      document.querySelector('[data-testid="redeem-pool-logo"]')!;
    // No icon from the mine: Hashu's cup.
    expect(mine().querySelector("img")).toBeNull();
    expect(pool().getAttribute("data-logo")).toBe("image");
    const m = useMintsStore().mints.find((x: any) => x.url === MINT) as any;
    m.info = { ...(m.info ?? {}), icon_url: "https://mine.example/icon.png" };
    await settle();
    expect(mine().querySelector("img")?.getAttribute("src")).toBe(
      "https://mine.example/icon.png"
    );
    w.vm.progress = { ...w.vm.progress, pool_url: POOL };
    await settle();
    expect(pool().getAttribute("data-logo")).toBe("none");
    w.vm.stopPolling();
  });

  it("ignores a quote that isn't in the history", async () => {
    useUiStore().redeemPoolQuote = "missing";
    const w = await open();
    expect(w.vm.started).toBe(false);
  });
});

describe("stop, pause and change pool", () => {
  async function running(progress: any) {
    wallet.store.invoiceHistory = [
      {
        type: "hashrate",
        quote: "q1",
        mint: MINT,
        request: REQUEST,
        amount: -4096,
        status: "pending",
        date: "2026-12-01 10:00",
      },
    ] as any;
    http.get.mockResolvedValue({ data: progress });
    useUiStore().redeemPoolQuote = "q1";
    const w = await open();
    await settle();
    w.vm.stopPolling();
    return w;
  }

  const base = {
    state: "active",
    amount_tih: 4096,
    filled_tih: 2048,
    can_stop: true,
    stop_charge_tih: 2048,
    stop_change_tih: 2048,
    floor_tih: 1024,
  };

  it("previews a stop, then stops with the wallet's stop key", async () => {
    const w = await running(base);
    expect(w.vm.stopNote).toBe("");
    w.vm.confirmingStop = true;
    expect(w.vm.stopNote).toMatch(/^Stopping now charges/);
    expect(w.vm.canStopNow).toBe(true);
    http.post.mockResolvedValueOnce({ data: { ...base, state: "settled" } });
    await w.vm.act("stop");
    expect(http.post.mock.calls[0][0]).toMatch(/\/stop$/);
    expect(http.post.mock.calls[0][1]).toEqual({ stop_secret: "secret-abcd" });
    expect(w.vm.confirmingStop).toBe(false);
  });

  it("turns Auto mine off at that mine when it stops", async () => {
    const autoMine = useAutoMineStore();
    autoMine.enabled = { [MINT]: true, "https://other.example": true };
    const w = await running(base);
    w.vm.confirmingStop = true;
    await settle();
    expect(
      document.querySelector('[data-testid="redeem-stop-auto-mine"]')
        ?.textContent
    ).toMatch(/turns off Auto mine at .*so the change stays in your wallet/);
    http.post.mockResolvedValueOnce({ data: { ...base, state: "settled" } });
    await w.vm.act("stop");
    expect(autoMine.isOn(MINT)).toBe(false);
    // Other mines keep theirs.
    expect(autoMine.isOn("https://other.example")).toBe(true);
    autoMine.enabled = {};
  });

  it("puts Auto mine back when the stop fails", async () => {
    const autoMine = useAutoMineStore();
    autoMine.enabled = { [MINT]: true };
    const w = await running(base);
    http.post.mockRejectedValueOnce({ response: { data: { error: "no" } } });
    await w.vm.act("stop");
    expect(w.vm.actionError).toMatch(/no/);
    expect(autoMine.isOn(MINT)).toBe(true);
    // Pause returns no change: Auto mine stays on.
    http.post.mockResolvedValueOnce({ data: { ...base, paused: true } });
    await w.vm.act("pause");
    expect(autoMine.isOn(MINT)).toBe(true);
    autoMine.enabled = {};
  });

  it("explains why a stop isn't offered yet when Stop is tapped", async () => {
    const w = await running({ ...base, stop_refusal: "floor" });
    expect(w.vm.stopHint).toMatch(/You can stop once/);
    expect(w.vm.stopNote).toBe("");
    expect(w.vm.canStopNow).toBe(false);
    // No note under the buttons; tapping Stop shows it instead.
    expect(
      document.querySelector('[data-testid="redeem-stop-note"]')
    ).toBeNull();
    w.vm.tapStop();
    expect(w.vm.stopHintOpen).toBe(true);
    expect(w.vm.confirmingStop).toBe(false);
    w.vm.tapStop();
    expect(w.vm.stopHintOpen).toBe(false);
    w.vm.progress = { ...w.vm.progress, paused: true };
    expect(w.vm.stopHint).toMatch(/^You can stop once .* delivered\.$/);
    w.vm.progress = { ...w.vm.progress, stop_change_tih: 0 };
    expect(w.vm.stopHint).toMatch(/would return nothing/);
  });

  it("puts Change pool between Pause and Stop, with no Close or keeps-mining note", async () => {
    const w = await running(base);
    await settle();
    const ids = Array.from(
      document.querySelectorAll(
        '[data-testid="redeem-pause"], [data-testid="redeem-change-pool"], [data-testid="redeem-stop"]'
      )
    ).map((e) => e.getAttribute("data-testid"));
    expect(ids).toEqual(["redeem-pause", "redeem-change-pool", "redeem-stop"]);
    expect(
      document.querySelector('[data-testid="redeem-keeps-mining"]')
    ).toBeNull();
    const labels = Array.from(document.querySelectorAll(".q-btn")).map((b) =>
      b.textContent?.trim()
    );
    expect(labels).not.toContain("Close");
    (
      document.querySelector(
        '[data-testid="redeem-change-pool"]'
      ) as HTMLElement
    ).click();
    await settle();
    expect(w.vm.changingPool).toBe(true);
    expect(
      document.querySelector('[data-testid="redeem-change-pool"]')
    ).toBeNull();
  });

  it("tapping Stop confirms when a stop is allowed", async () => {
    const w = await running(base);
    expect(w.vm.stopHint).toBe("");
    w.vm.tapStop();
    expect(w.vm.confirmingStop).toBe(true);
    expect(w.vm.stopHintOpen).toBe(false);
  });

  it("knows who paused it", async () => {
    const w = await running({ ...base, paused: true, paused_by: "operator" });
    expect(w.vm.paused).toBe(true);
    expect(w.vm.pausedByOperator).toBe(true);
    expect(w.vm.rateText).toBe("");
    expect(w.vm.replayEtaMs).toBeNull();
    expect(w.vm.replayPausedLeftMs).toBeNull();
    // Open with no rate yet: no estimate either.
    w.vm.progress = { ...w.vm.progress, paused: false, track: null };
    expect(w.vm.replayEtaMs).toBeNull();
  });

  it("sends the new pool, worker, password and backups", async () => {
    usePriceStore().hashuMaxFallbackPools = { [MINT]: 1 };
    const settings = useSettingsStore();
    settings.hashuWorkerPassword = " d=4096 ";
    settings.hashuFallbackPools = [
      {
        poolId: "custom",
        poolUrl: "stratum+ssl://b.example:1",
        workerName: "me.b",
      },
      {
        poolId: "custom",
        poolUrl: "stratum+ssl://c.example:1",
        workerName: "me.c",
      },
    ] as any;
    const w = await running(base);
    http.post.mockResolvedValueOnce({ data: base });
    w.vm.changingPool = true;
    await w.vm.act("pool");
    expect(http.post.mock.calls[0][1]).toEqual({
      stop_secret: "secret-abcd",
      pool_url: POOL,
      worker_name: "me.rig",
      worker_password: "d=4096",
      fallback_pools: [
        { pool_url: "stratum+ssl://b.example:1", worker_name: "me.b" },
      ],
    });
    expect(w.vm.changingPool).toBe(false);
  });

  it("opening another redemption drops the last one's replay", async () => {
    const w = await running(base);
    w.vm.shareReplay = markRaw(
      new ShareReplay([
        { creditedMs: Date.now(), filledTih: 1, flightMs: null },
      ])
    );
    await w.vm.resume("q1");
    expect(w.vm.shareReplay).toBeNull();
  });

  it("shows the mine's answer when it refuses", async () => {
    const w = await running(base);
    http.post.mockRejectedValueOnce({
      response: { data: { error: "too late" } },
    });
    await w.vm.act("pause");
    expect(w.vm.actionError).toBe("The mine didn't accept that: too late");
    expect(w.vm.actionBusy).toBe("");
  });

  it("clears everything when the sheet closes", async () => {
    const w = await running(base);
    const replay = markRaw(
      new ShareReplay([
        { creditedMs: Date.now(), filledTih: 1, flightMs: null },
      ])
    );
    w.vm.shareReplay = replay;
    w.vm.reset();
    // The next redemption opened doesn't get this one's replay.
    expect(w.vm.shareReplay).toBeNull();
    expect(w.vm.started).toBe(false);
    expect(w.vm.quoteId).toBe("");
    expect(useUiStore().redeemPoolQuote).toBe("");
  });
});
