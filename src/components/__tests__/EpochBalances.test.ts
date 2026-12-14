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
import { useSettingsStore } from "src/stores/settings";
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
const sealed = (
  settled: boolean,
  extra: Record<string, unknown> = {}
): HashuEpochIndex => ({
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
        ...extra,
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
  useSettingsStore().hashuExpiredMode = "later";
  useEpochsStore().autoClaimFailed = [];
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
    expect(w.text()).toContain("Expired. Swap to the current epoch");
    expect(w.text()).toMatch(/Begins [A-Z][a-z]{2} \d+/);
    expect(w.text()).toMatch(/Not dated to an epoch/);
    expect(w.vm.icon("future")).toBe("schedule");
    // No Buy or per-row Send: the wallet's own buttons do both.
    expect(w.find('[data-testid="epoch-buy"]').exists()).toBe(false);
    expect(w.find('[data-testid="epoch-send-471"]').exists()).toBe(false);
  });

  it("counts down hours, then 10-minute steps, within a day of the start", async () => {
    const w = await mountWith([{ id: "k471", amount: 8 }]);
    const start = NOW + 516 * 600;
    const store = useEpochsStore();
    const caption = async (leftS: number) => {
      store.clock = (start - leftS) * 1000;
      await settle();
      return w.find('[data-testid="epoch-row-future"]').text();
    };
    expect(await caption(5 * 3600 + 100)).toContain("Begins in 5 hours");
    expect(await caption(3600)).toContain("Begins in 1 hour");
    expect(await caption(43 * 60)).toContain("Begins in 40 min");
    expect(await caption(2 * 60)).toContain("Begins in 10 min");
    expect(await caption(2 * 86400)).toMatch(/Begins [A-Z]/);
    // Nothing held: the on-sale caption counts down the same way.
    useProofsStore().proofs = [];
    expect(await caption(3 * 3600)).toContain("On sale, starts in 3 hours.");
  });

  it("counts down the current epoch's end the same way", async () => {
    const w = await mountWith([{ id: "k470", amount: 4 }]);
    const end = NOW + 516 * 600;
    const store = useEpochsStore();
    const caption = async (leftS: number) => {
      store.clock = (end - leftS) * 1000;
      await settle();
      return w.find('[data-testid="epoch-row-current"]').text();
    };
    expect(await caption(5 * 3600 + 100)).toContain(
      "Current epoch, ends in 5 hours"
    );
    expect(await caption(57 * 60)).toContain("Current epoch, ends in 1 hour");
    expect(await caption(43 * 60)).toContain("Current epoch, ends in 40 min");
    expect(await caption(2 * 86400)).toMatch(
      /Current epoch, ends [A-Z][a-z]{2} \d+/
    );
  });

  it("lists future epochs on sale even with nothing held in them", async () => {
    const w = await mountWith([{ id: "k470", amount: 4 }]);
    expect(w.vm.show).toBe(true);
    const row = w.find('[data-testid="epoch-row-future"]');
    expect(row.attributes("data-epoch")).toBe("471");
    expect(row.text()).toMatch(/On sale, starts [A-Z][a-z]{2} \d+\./);
    // Sold out: nothing to pick.
    w.unmount();
    const empty = await mountWith([{ id: "k470", amount: 4 }], {}, index(0));
    expect(empty.find('[data-testid="epoch-row-future"]').exists()).toBe(false);
  });

  it("picks a future epoch for the wallet, and goes back to now", async () => {
    const mints = useMintsStore();
    mints.activeMintUrl = "https://other.example";
    mints.activateMintUrl = vi.fn(async (url: string) => {
      mints.activeMintUrl = url;
    }) as any;
    const w = await mountWith([
      { id: "k470", amount: 4 },
      { id: "k471", amount: 8 },
    ]);
    const epochs = useEpochsStore();
    const current = w.find('[data-testid="epoch-row-current"]');
    // Nothing picked: the current row does nothing.
    expect(current.attributes("role")).toBeUndefined();
    await current.trigger("click");
    expect(epochs.selection).toBeNull();

    const future = w.find('[data-testid="epoch-row-future"]');
    expect(future.attributes("role")).toBe("button");
    await future.trigger("click");
    await settle();
    // The mine becomes the wallet's, in TiH, with epoch 471 picked.
    expect(mints.activateMintUrl).toHaveBeenCalledWith(MINT);
    expect(mints.activeUnit).toBe("tih");
    expect(epochs.selection).toEqual({ mintUrl: MINT, epoch: 471 });
    expect(epochs.selectedRow(MINT)?.amount).toBe(8);
    expect(
      w.find('[data-testid="epoch-row-future"]').attributes("data-selected")
    ).toBe("true");
    // Tapping it again goes back to now; so does the current row.
    await w.find('[data-testid="epoch-row-future"]').trigger("click");
    expect(epochs.selection).toBeNull();
    await w.find('[data-testid="epoch-row-future"]').trigger("keydown.enter");
    await settle();
    expect(epochs.selection).toEqual({ mintUrl: MINT, epoch: 471 });
    expect(w.find('[data-testid="epoch-row-current"]').attributes("role")).toBe(
      "button"
    );
    await w.find('[data-testid="epoch-row-current"]').trigger("click");
    expect(epochs.selection).toBeNull();
  });

  it("stays on now if the mine can't be made the wallet's", async () => {
    const mints = useMintsStore();
    mints.activeMintUrl = "https://other.example";
    mints.activateMintUrl = vi.fn(async () => undefined) as any;
    const w = await mountWith([{ id: "k471", amount: 8 }]);
    await w.vm.pick(w.vm.rows.find((r: any) => r.status === "future"));
    expect(useEpochsStore().selection).toBeNull();
    // Expired and perpetual rows can't be picked.
    await w.vm.pick({ status: "expired", epoch: 469, amount: 1 });
    expect(useEpochsStore().selection).toBeNull();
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

  it("refreshes a pot with ehash through it, and skips nothing to do", async () => {
    const w = await mountWith([{ id: "k469", amount: 16 }], {}, sealed(true));
    const epochs = useEpochsStore();
    const spy = vi
      .spyOn(epochs, "refreshExpired")
      .mockResolvedValueOnce({ amount: 16, to: 470, current: 470 })
      .mockResolvedValueOnce({ amount: 16, to: 471, current: 470 })
      .mockResolvedValueOnce(null);
    await w.find('[data-testid="epoch-convert-469"]').trigger("click");
    await settle();
    expect(spy).toHaveBeenCalledWith(MINT, 469);
    expect(notify.success.mock.calls[0][0]).toMatch(
      /^Converted .* to epoch 470$/
    );
    notify.success.mockClear();
    const row = w.vm.rows.find((r: any) => r.status === "expired");
    // Landed past a sold-out current epoch: it says so.
    await w.vm.convert(row);
    expect(notify.success.mock.calls[0][0]).toMatch(
      /^Converted .* to epoch 471 \(epoch 470 is sold out\)$/
    );
    notify.success.mockClear();
    await w.vm.convert(row);
    await w.vm.convert({ ...row, epoch: null });
    expect(spy).toHaveBeenCalledTimes(3);
    expect(notify.success).not.toHaveBeenCalled();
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

  it("waits while a sealed epoch is mined, with neither button", async () => {
    const w = await mountWith([{ id: "k469", amount: 16 }], {}, sealed(false));
    expect(w.text()).toContain(
      "Expired. Being mined into pool.example for its holders"
    );
    expect(w.find('[data-testid="epoch-convert-469"]').exists()).toBe(false);
    expect(w.find('[data-testid="epoch-claim-469"]').exists()).toBe(false);
  });

  it("converts 1:1 once the mine has released the epoch with no ehash", async () => {
    const idx = sealed(true, { released: true, rolls_forward: true });
    const w = await mountWith([{ id: "k469", amount: 16 }], {}, idx);
    expect(w.text()).toContain(
      "Expired. The mine released it with no ehash: swap 1:1 to the current epoch"
    );
    expect(w.find('[data-testid="epoch-convert-469"]').exists()).toBe(true);
    expect(w.find('[data-testid="epoch-claim-469"]').exists()).toBe(false);
  });

  it("lets holders claim a released epoch's ehash before converting", async () => {
    // Released with 96 ehash at 2 TiH each: 16 TiH claims 8 ehash in full.
    const full = sealed(true, {
      released: true,
      short: true,
      claimable_tih: 192,
      tih_per: { hash_u_1: 2 },
    });
    let w = await mountWith([{ id: "k469", amount: 16 }], {}, full);
    expect(w.text()).toContain(
      "Expired. The mine released it: claim 8 ehash from pool.example"
    );
    expect(w.find('[data-testid="epoch-claim-469"]').exists()).toBe(true);
    // Refresh too: claims the ehash and swaps it back at the mine.
    expect(w.find('[data-testid="epoch-convert-469"]').exists()).toBe(true);
    wrapper?.unmount();
    const part = sealed(true, {
      released: true,
      short: true,
      claimable_tih: 10,
      tih_per: { hash_u_1: 2 },
      ehash: { hash_u_1: 5 },
    });
    w = await mountWith([{ id: "k469", amount: 16 }], {}, part);
    expect(w.text()).toContain(
      "Expired. The mine released it: claim 5 ehash from pool.example, "
    );
    expect(w.text()).toContain("back in the current epoch");
  });

  it("converts once a short pot's ehash is used up", async () => {
    const idx = sealed(true, {
      short: true,
      rolling: true,
      claimable_tih: 0,
      tih_per: { hash_u_1: 1 },
      ehash: {},
    });
    const w = await mountWith([{ id: "k469", amount: 16 }], {}, idx);
    expect(w.text()).toContain(
      "Expired. pool.example's ehash for it is used up: swap to the current epoch"
    );
    expect(w.find('[data-testid="epoch-convert-469"]').exists()).toBe(true);
    expect(w.find('[data-testid="epoch-claim-469"]').exists()).toBe(false);
  });

  it("says a short pot's claim is full value, and what comes back", async () => {
    // 2 TiH per ehash, 96 ehash held: 16 TiH claims 8 ehash in full.
    const full = sealed(true, {
      short: true,
      claimable_tih: 192,
      tih_per: { hash_u_1: 2 },
    });
    let w = await mountWith([{ id: "k469", amount: 16 }], {}, full);
    expect(w.text()).toContain(
      "Expired. Mined into pool.example: claim 8 ehash"
    );
    expect(w.find('[data-testid="epoch-claim-469"]').exists()).toBe(true);
    wrapper?.unmount();
    // Only 10 TiH of ehash left: 5 ehash, 6 TiH back.
    const part = sealed(true, {
      short: true,
      claimable_tih: 10,
      tih_per: { hash_u_1: 2 },
      ehash: { hash_u_1: 5 },
    });
    w = await mountWith([{ id: "k469", amount: 16 }], {}, part);
    expect(w.text()).toMatch(/claim 5 ehash, .* back in the current epoch/);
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
  it("puts an expired epoch's buttons on their own line under it", async () => {
    const w = await mountWith([{ id: "k469", amount: 16 }]);
    const actions = w.find('[data-testid="epoch-actions-469"]');
    expect(actions.exists()).toBe(true);
    const btn = actions.find('[data-testid="epoch-convert-469"]');
    expect(btn.text()).toBe("Swap to current epoch");
    // Not inside the row itself (tapping the row picks epochs).
    const row = w.find('[data-testid="epoch-row-expired"]');
    expect(row.find('[data-testid="epoch-convert-469"]').exists()).toBe(false);
  });

  it("leaves the expired epochs choice to the card's settings page", async () => {
    const w = await mountWith([{ id: "k469", amount: 16 }], { embedded: true });
    expect(w.find('[data-testid="epoch-expired-mode"]').exists()).toBe(false);
    expect(w.text()).not.toContain("Expired epochs");
  });

  it("follows this mine's own choice", async () => {
    const settings = useSettingsStore();
    settings.hashuExpiredMode = "ehash";
    settings.setExpiredMode(MINT, "later");
    const w = await mountWith([{ id: "k469", amount: 16 }], {}, sealed(true));
    // Decide later here: both buttons, though the old app-wide choice is ehash
    expect(w.find('[data-testid="epoch-claim-469"]').exists()).toBe(true);
    expect(w.find('[data-testid="epoch-convert-469"]').exists()).toBe(true);
    settings.setExpiredMode(MINT, "ehash");
    await settle();
    expect(w.find('[data-testid="epoch-claim-469"]').exists()).toBe(false);
    settings.hashuExpiredModes = {};
  });

  it("hides the automatic choice's button unless its run failed", async () => {
    useSettingsStore().hashuExpiredMode = "ehash";
    const w = await mountWith([{ id: "k469", amount: 16 }], {}, sealed(true));
    expect(w.find('[data-testid="epoch-claim-469"]').exists()).toBe(false);
    // Refresh stays: it is the other choice.
    expect(w.find('[data-testid="epoch-convert-469"]').exists()).toBe(true);
    useEpochsStore().autoClaimFailed = [`${MINT}#469`];
    await settle();
    expect(w.find('[data-testid="epoch-claim-469"]').text()).toBe(
      "Claim ehash"
    );
    // Rolling forward instead: this pot rolls through its ehash, so
    // neither button.
    useEpochsStore().autoClaimFailed = [];
    useSettingsStore().hashuExpiredMode = "roll";
    await settle();
    expect(w.find('[data-testid="epoch-actions-469"]').exists()).toBe(false);
  });

  it("keeps Refresh while claiming ehash, hides it while rolling", async () => {
    useSettingsStore().hashuExpiredMode = "ehash";
    const w = await mountWith([{ id: "k469", amount: 16 }]);
    expect(w.find('[data-testid="epoch-convert-469"]').exists()).toBe(true);
    useSettingsStore().hashuExpiredMode = "roll";
    await settle();
    expect(w.find('[data-testid="epoch-convert-469"]').exists()).toBe(false);
  });

  it("holds both buttons while one of them is working", async () => {
    const w = await mountWith([{ id: "k469", amount: 16 }]);
    expect(w.vm.busy).toBe(false);
    w.vm.converting = 469;
    await settle();
    expect(w.vm.busy).toBe(true);
  });
  it("says the wallet is claiming or swapping on its own", async () => {
    useSettingsStore().hashuExpiredMode = "ehash";
    let w = await mountWith([{ id: "k469", amount: 16 }], {}, sealed(true));
    expect(w.text()).toContain(
      "Expired. Mined into pool.example: claiming about 24 ehash automatically"
    );
    // A failed run goes back to the plain ask, with its button.
    useEpochsStore().autoClaimFailed = [`${MINT}#469`];
    await settle();
    expect(w.text()).toContain("claim about 24 ehash");
    useEpochsStore().autoClaimFailed = [];
    wrapper?.unmount();
    const full = sealed(true, {
      released: true,
      short: true,
      claimable_tih: 192,
      tih_per: { hash_u_1: 2 },
    });
    w = await mountWith([{ id: "k469", amount: 16 }], {}, full);
    expect(w.text()).toContain(
      "Expired. The mine released it: claiming 8 ehash from pool.example automatically"
    );
    wrapper?.unmount();
    const part = sealed(true, {
      short: true,
      claimable_tih: 10,
      tih_per: { hash_u_1: 2 },
      ehash: { hash_u_1: 5 },
    });
    w = await mountWith([{ id: "k469", amount: 16 }], {}, part);
    expect(w.text()).toMatch(
      /claiming 5 ehash automatically, .* back in the current epoch/
    );
    wrapper?.unmount();
    useSettingsStore().hashuExpiredMode = "roll";
    w = await mountWith([{ id: "k469", amount: 16 }]);
    expect(w.text()).toContain(
      "Expired. Swapping 1:1 to the current epoch automatically"
    );
    // A pot with ehash rolls forward through it.
    wrapper?.unmount();
    w = await mountWith([{ id: "k469", amount: 16 }], {}, sealed(true));
    expect(w.text()).toContain(
      "Expired. Mined into pool.example: swapping to the current epoch automatically, through its ehash"
    );
  });
});
