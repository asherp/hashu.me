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

const notify = vi.hoisted(() => ({ apiError: vi.fn() }));
vi.mock("src/js/notify", async (importOriginal) => ({
  ...(await importOriginal<any>()),
  notifyApiError: notify.apiError,
}));

const MINT = "https://mine.example";
const NOW = Date.now() / 1000;

const index: HashuEpochIndex = {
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
      free_tih: 5000,
    },
  ],
  keysets: { k470: { epoch: 470, perpetual: false, active: true } },
} as any;

let Dialog: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  Dialog = (await import("../EpochSendDialog.vue")).default;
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
      url: MINT,
      keys: [],
      keysets: ["k470", "k471"].map((id) => ({
        id,
        unit: "tih",
        active: id === "k470",
      })),
    } as any,
  ];
  mints.activeMintUrl = MINT;
  const epochs = useEpochsStore();
  epochs.indexes = { [MINT]: { index, fetchedAt: Date.now() } };
  epochs.select(MINT, 471);
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  useEpochsStore().select(MINT, null);
  vi.unstubAllGlobals();
});

async function mountWith(proofs: any[]) {
  useProofsStore().proofs = proofs;
  wrapper = await mountApp(Dialog, {
    props: { modelValue: true },
    global: { stubs: { QDialog: { template: "<div><slot /></div>" } } },
  });
  await settle();
  wrapper.vm.reset();
  await settle();
  return wrapper.vm as any;
}

describe("EpochSendDialog", () => {
  it("sends the picked epoch's vouchers as a token in the send dialog", async () => {
    const vm = await mountWith([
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
    expect(vm.row.epoch).toBe(471);
    expect(vm.amount).toBe(20);
    expect(vm.typedUnit).toBe("TiH");
    expect(vm.formatDate(vm.row.at)).not.toBe("");
    vm.amount = 25;
    expect(vm.valid).toBe(false);
    vm.amount = 16;
    expect(vm.valid).toBe(true);
    expect(vm.lockKey).toBe("");
    expect(vm.lockHint).toContain("Unlocked");
    vm.lock = "not a key";
    expect(vm.lockInvalid).toBe(true);
    expect(vm.valid).toBe(false);
    vm.lock = null;
    expect(vm.lockInvalid).toBe(false);
    await vm.send();
    expect(epochs.sendFuture).toHaveBeenCalledWith(MINT, 471, 16, undefined);
    const send = useSendTokensStore();
    expect(send.sendData.tokensBase64).toBe("cashuBfuture");
    expect(send.sendData.historyToken).toEqual(history);
    expect(send.showSendTokens).toBe(true);
    expect(wrapper!.emitted("update:modelValue")!.at(-1)).toEqual([false]);
    expect(vm.sending).toBe(false);
  });

  it("locks a send to the receiver's npub or key", async () => {
    const vm = await mountWith([{ id: "k471", amount: 16 }]);
    const epochs = useEpochsStore();
    epochs.sendFuture = vi.fn(async () => ({
      token: "cashuBlocked",
      proofs: [{ id: "k471", amount: 16 }],
      historyToken: { amount: -16 },
    })) as any;
    expect(wrapper!.find('[data-testid="epoch-send-lock"]').exists()).toBe(
      true
    );
    const hex =
      "79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798";
    vm.lock =
      " npub10xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqpkge6d ";
    expect(vm.lockKey).toBe("02" + hex);
    expect(vm.lockInvalid).toBe(false);
    expect(vm.lockHint).toContain("final now");
    await vm.send();
    expect(epochs.sendFuture).toHaveBeenCalledWith(MINT, 471, 16, "02" + hex);
    vm.lock = "03" + hex;
    expect(vm.lockKey).toBe("03" + hex);
    vm.lock = "npub1broken";
    expect(vm.lockInvalid).toBe(true);
    // Reopening clears the lock.
    vm.reset();
    expect(vm.lock).toBe("");
  });

  it("reports a failed send, and says when nothing is held yet", async () => {
    const vm = await mountWith([{ id: "k471", amount: 16 }]);
    const epochs = useEpochsStore();
    epochs.sendFuture = vi.fn(async () => {
      throw new Error("mine down");
    }) as any;
    await vm.send();
    expect(notify.apiError).toHaveBeenCalledWith(
      expect.any(Error),
      "Could not send"
    );
    vm.amount = 0;
    await vm.send();
    expect(epochs.sendFuture).toHaveBeenCalledTimes(1);
    // Amounts hide with the balance.
    useUiStore().hideBalance = true;
    expect(vm.formatAmount(16)).toBe("****");
    useUiStore().hideBalance = false;

    // An epoch on sale that holds nothing: no amount, no confirm.
    useProofsStore().proofs = [];
    await settle();
    vm.reset();
    await settle();
    expect(vm.amount).toBeNull();
    expect(wrapper!.find('[data-testid="epoch-send-empty"]').exists()).toBe(
      true
    );
    expect(wrapper!.find('[data-testid="epoch-send-confirm"]').exists()).toBe(
      false
    );
  });
});
