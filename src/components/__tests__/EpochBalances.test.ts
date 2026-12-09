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
import { useEpochsStore } from "src/stores/epochs";
import { useMintsStore } from "src/stores/mints";
import { useProofsStore } from "src/stores/proofs";
import { useUiStore } from "src/stores/ui";
import { useSendTokensStore } from "src/stores/sendTokensStore";
import type { HashuEpochIndex } from "src/js/hashu-epochs";

const notify = vi.hoisted(() => ({ success: vi.fn(), apiError: vi.fn() }));
vi.mock("src/js/notify", async (importOriginal) => ({
  ...(await importOriginal<any>()),
  notifySuccess: notify.success,
  notifyApiError: notify.apiError,
}));

const MINT = "https://mine.example";
const NOW = Date.now() / 1000;

const index = (freeNext = 5000): HashuEpochIndex => ({
  tip_height: 470 * 2016 + 1500,
  epoch: 470,
  blocks_left: 516,
  ends_at: NOW + 516 * 600,
  horizon_hours: 336,
  epochs: [
    {
      epoch: 470,
      start_height: 470 * 2016,
      end_height: 471 * 2016,
      starts_at: NOW - 1500 * 600,
      keyset_id: "k470",
      current: true,
      free_tih: 1000,
    },
    {
      epoch: 471,
      start_height: 471 * 2016,
      end_height: 472 * 2016,
      starts_at: NOW + 516 * 600,
      keyset_id: "k471",
      current: false,
      free_tih: freeNext,
    },
  ],
  keysets: {
    k470: { epoch: 470, perpetual: false, active: true },
    k469: { epoch: 469, perpetual: false, active: false },
    kperp: { epoch: null, perpetual: true, active: false },
  },
});

/** `index()` with epoch 469 sealed into a pool, mined or still mining. */
const sealed = (settled: boolean): HashuEpochIndex => ({
  ...index(),
  expired_pool: {
    mint: "https://pool.example",
    stratum: "stratum+tcp://pool.example:3333",
    sealed: {
      k469: {
        epoch: 469,
        owed_tih: 64,
        claimed_tih: 0,
        mining_tih: 64,
        mined: settled,
        settled,
        ehash: settled ? { hash_u_1: 96 } : {},
      },
    },
  },
});

let EpochBalances: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  EpochBalances = (await import("../EpochBalances.vue")).default;
});

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("", { status: 404 }))
  );
  useMintsStore().mints = [
    {
      url: MINT,
      keys: [],
      keysets: ["k470", "k471", "k469", "kperp"].map((id) => ({
        id,
        unit: "tih",
        active: id === "k470",
      })),
    } as any,
  ];
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.unstubAllGlobals();
});

async function mountWith(
  proofs: any[],
  props: Record<string, any> = {},
  idx: HashuEpochIndex | null = index()
) {
  const epochs = useEpochsStore();
  if (idx) epochs.indexes = { [MINT]: { index: idx, fetchedAt: Date.now() } };
  wrapper = await mountApp(EpochBalances, {
    props: { mintUrl: MINT, ...props },
  });
  await settle();
  useProofsStore().proofs = proofs;
  await settle();
  return wrapper;
}

describe("EpochBalances", () => {
  it("stays hidden without epochs, or with only current vouchers", async () => {
    let w = await mountWith([{ id: "k470", amount: 4 }], {}, null);
    expect(w.find('[data-testid="epoch-balances"]').exists()).toBe(false);
    w.unmount();
    w = await mountWith([{ id: "k470", amount: 4 }], {}, index(0));
    expect(w.vm.show).toBe(false);
  });

  it("lists vouchers by epoch, each with the bits of the TiH it holds", async () => {
    const w = await mountWith([
      { id: "k470", amount: 4 },
      { id: "k471", amount: 8 },
      { id: "k469", amount: 16 },
      { id: "kperp", amount: 32 },
    ]);
    for (const s of ["current", "future", "expired", "perpetual"]) {
      expect(w.find(`[data-testid="epoch-row-${s}"]`).exists()).toBe(true);
    }
    const pixels = w.findAll('[data-testid="epoch-pixels"]');
    expect(pixels.map((p) => p.attributes("data-tih"))).toEqual(
      expect.arrayContaining(["4", "8", "16", "32"])
    );
    // 4 TiH = 100, highest bit first
    const current = w.find('[data-testid="epoch-row-current"]');
    expect(
      current
        .findAll(".epoch-pixel")
        .map((p) => p.classes().includes("epoch-pixel--on"))
    ).toEqual([true, false, false]);
    expect(w.text()).toContain("Epoch 470");
    expect(w.text()).toContain("Perpetual");
    expect(w.text()).toContain("Expired. Convert to the current epoch");
    expect(w.text()).toMatch(/Spendable from about/);
    expect(w.text()).toMatch(/Not dated to an epoch/);
    expect(w.vm.icon("future")).toBe("schedule");
    expect(w.find('[data-testid="epoch-buy"]').exists()).toBe(true);
    await w.find('[data-testid="epoch-buy"]').trigger("click");
    expect(useUiStore().showCreateInvoiceDialog).toBe(true);
  });

  it("hides amounts with the balance", async () => {
    const w = await mountWith([{ id: "k470", amount: 4 }], { embedded: true });
    expect(w.vm.show).toBe(true);
    expect(w.find('[data-testid="epoch-pixels"]').exists()).toBe(true);
    useUiStore().hideBalance = true;
    expect(w.vm.amount(4)).toBe("****");
    // The bits would give the amount away too.
    await settle();
    expect(w.find('[data-testid="epoch-pixels"]').exists()).toBe(false);
  });

  it("converts an expired epoch and says where it went", async () => {
    const w = await mountWith([{ id: "k469", amount: 16 }]);
    const epochs = useEpochsStore();
    epochs.convert = vi.fn(async () => ({ epoch: 470, amount: 16 })) as any;
    await w.find('[data-testid="epoch-convert-469"]').trigger("click");
    await settle();
    expect(epochs.convert).toHaveBeenCalledWith(
      MINT,
      [expect.objectContaining({ id: "k469" })],
      "auto"
    );
    expect(notify.success.mock.calls[0][0]).toMatch(
      /^Converted .* to epoch 470$/
    );
    expect(w.vm.converting).toBeNull();
  });

  it("reports a failed conversion, and skips an empty one", async () => {
    const w = await mountWith([{ id: "k469", amount: 16 }]);
    const epochs = useEpochsStore();
    epochs.convert = vi.fn(async () => {
      throw new Error("mine down");
    }) as any;
    const row = w.vm.rows.find((r: any) => r.status === "expired");
    await w.vm.convert(row);
    expect(notify.apiError).toHaveBeenCalledWith(
      expect.any(Error),
      "Could not convert"
    );
    await w.vm.convert({ ...row, epoch: 400 });
    expect(epochs.convert).toHaveBeenCalledTimes(1);
  });

  it("shows a sealed epoch being mined into the pool, without Convert", async () => {
    const idx = sealed(false);
    const w = await mountWith([{ id: "k469", amount: 16 }], {}, idx);
    expect(w.text()).toContain(
      "Expired. Being mined into pool.example for its holders"
    );
    expect(w.find('[data-testid="epoch-convert-469"]').exists()).toBe(false);
    expect(w.find('[data-testid="epoch-claim-469"]').exists()).toBe(false);
  });

  it("claims a mined epoch's share and says how much came in", async () => {
    const w = await mountWith([{ id: "k469", amount: 16 }], {}, sealed(true));
    // 16 of 64 unclaimed TiH: a quarter of 96 ehash.
    expect(w.text()).toContain(
      "Expired. Mined into pool.example: claim about 24 ehash"
    );
    const epochs = useEpochsStore();
    epochs.claim = vi.fn(async () => ({ hash_u_1: 24 })) as any;
    await w.find('[data-testid="epoch-claim-469"]').trigger("click");
    await settle();
    expect(epochs.claim).toHaveBeenCalledWith(
      MINT,
      [expect.objectContaining({ id: "k469" })],
      469
    );
    expect(notify.success.mock.calls[0][0]).toBe(
      "Claimed 24 ehash for epoch 469"
    );
    expect(w.vm.claiming).toBeNull();
  });

  it("reports a failed claim, and skips an empty one", async () => {
    const w = await mountWith([{ id: "k469", amount: 16 }], {}, sealed(true));
    const epochs = useEpochsStore();
    epochs.claim = vi.fn(async () => {
      throw new Error("pool down");
    }) as any;
    const row = w.vm.rows.find((r: any) => r.status === "expired");
    await w.vm.claim(row);
    expect(notify.apiError).toHaveBeenCalledWith(
      expect.any(Error),
      "Could not claim"
    );
    await w.vm.claim({ ...row, epoch: 400 });
    await w.vm.claim({ ...row, epoch: null });
    expect(epochs.claim).toHaveBeenCalledTimes(1);
  });

  it("sends future vouchers as a token shown in the send dialog", async () => {
    const w = await mountWith([
      { id: "k471", amount: 16 },
      { id: "k471", amount: 4 },
    ]);
    const epochs = useEpochsStore();
    const history = { amount: -16, token: "cashuBfuture", status: "pending" };
    epochs.sendFuture = vi.fn(async () => ({
      token: "cashuBfuture",
      proofs: [{ id: "k471", amount: 16 }],
      historyToken: history,
    })) as any;
    // Only future rows offer Send.
    expect(w.find('[data-testid="epoch-send-470"]').exists()).toBe(false);
    await w.find('[data-testid="epoch-send-471"]').trigger("click");
    await settle();
    expect(w.vm.sendOpen).toBe(true);
    expect(w.vm.sendAmount).toBe(20);
    // Typed in TiH while the display unit is TiH.
    expect(w.vm.typedUnit).toBe("TiH");
    w.vm.sendAmount = 25;
    expect(w.vm.sendValid).toBe(false);
    w.vm.sendAmount = 16;
    expect(w.vm.sendValid).toBe(true);
    // No lock by default; a bad key blocks the send.
    expect(w.vm.lockKey).toBe("");
    expect(w.vm.lockHint).toContain("Unlocked");
    w.vm.sendLock = "not a key";
    expect(w.vm.lockInvalid).toBe(true);
    expect(w.vm.sendValid).toBe(false);
    w.vm.sendLock = null;
    expect(w.vm.lockInvalid).toBe(false);
    await w.vm.send();
    expect(epochs.sendFuture).toHaveBeenCalledWith(MINT, 471, 16, undefined);
    const send = useSendTokensStore();
    expect(send.sendData.tokensBase64).toBe("cashuBfuture");
    expect(send.sendData.historyToken).toEqual(history);
    expect(send.showSendTokens).toBe(true);
    expect(w.vm.sendOpen).toBe(false);
    expect(w.vm.sending).toBe(false);
  });

  it("locks a future send to the receiver's npub or key", async () => {
    const w = await mountWith([{ id: "k471", amount: 16 }]);
    const epochs = useEpochsStore();
    epochs.sendFuture = vi.fn(async () => ({
      token: "cashuBlocked",
      proofs: [{ id: "k471", amount: 16 }],
      historyToken: { amount: -16 },
    })) as any;
    w.vm.openSend(w.vm.rows.find((r: any) => r.status === "future"));
    await settle();
    expect(
      document.body.querySelector('[data-testid="epoch-send-lock"]')
    ).not.toBeNull();
    // An npub becomes its x-only key with the 02 prefix.
    const hex =
      "79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798";
    w.vm.sendLock =
      " npub10xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqpkge6d ";
    expect(w.vm.lockKey).toBe("02" + hex);
    expect(w.vm.lockInvalid).toBe(false);
    expect(w.vm.lockHint).toContain("final now");
    await w.vm.send();
    expect(epochs.sendFuture).toHaveBeenCalledWith(MINT, 471, 16, "02" + hex);
    // A key that isn't an npub passes through as typed; a broken npub
    // is refused.
    w.vm.sendLock = "03" + hex;
    expect(w.vm.lockKey).toBe("03" + hex);
    w.vm.sendLock = "npub1broken";
    expect(w.vm.lockInvalid).toBe(true);
    // Reopening clears the lock.
    w.vm.openSend(w.vm.rows.find((r: any) => r.status === "future"));
    expect(w.vm.sendLock).toBe("");
  });

  it("reports a failed send and keeps the dialog open", async () => {
    const w = await mountWith([{ id: "k471", amount: 16 }]);
    const epochs = useEpochsStore();
    epochs.sendFuture = vi.fn(async () => {
      throw new Error("mine down");
    }) as any;
    w.vm.openSend(w.vm.rows.find((r: any) => r.status === "future"));
    await w.vm.send();
    expect(notify.apiError).toHaveBeenCalledWith(
      expect.any(Error),
      "Could not send"
    );
    expect(w.vm.sendOpen).toBe(true);
    // Nothing to send without a valid amount.
    w.vm.sendAmount = 0;
    await w.vm.send();
    expect(epochs.sendFuture).toHaveBeenCalledTimes(1);
  });
});
