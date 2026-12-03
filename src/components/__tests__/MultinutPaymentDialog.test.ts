import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { reactive } from "vue";
import type { VueWrapper } from "@vue/test-utils";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { useMintsStore } from "src/stores/mints";
import { useProofsStore } from "src/stores/proofs";
import { useUiStore } from "src/stores/ui";

const wallet = vi.hoisted(() => ({ store: null as any }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet.store }));
const notes = vi.hoisted(() => ({
  notifyError: vi.fn(),
  notifySuccess: vi.fn(),
}));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));

const mint = (n: string, balance: number) => ({
  url: `https://${n}.example`,
  keys: [],
  keysets: [{ id: `ks-${n}`, unit: "sat", active: true }],
  info: {
    version: "Nutshell/0.17.0",
    nuts: { 15: { methods: [{ method: "bolt11", unit: "sat" }] } },
    ...(n === "a" ? { icon_url: "https://img/a.png" } : {}),
  },
  _balance: balance,
});

let Dialog: any;
let wrapper: VueWrapper<any> | null = null;

async function open(amount = 100, balances = [80, 40, 10]) {
  const mints = balances.map((b, i) => mint("abc"[i], b));
  useMintsStore().mints = mints as any;
  useMintsStore().activeUnit = "sat";
  useProofsStore().proofs = mints.map((m) => ({
    id: m.keysets[0].id,
    amount: m._balance,
    secret: m.url,
    C: "c",
    reserved: false,
  })) as any;
  wallet.store.payInvoiceData.meltQuote.response.amount = amount;
  wrapper = await mountApp(Dialog);
  wrapper.vm.openMultinutDialog();
  await settle();
  return wrapper;
}

beforeAll(async () => {
  await bootApp();
  Dialog = (await import("../MultinutPaymentDialog.vue")).default;
});
beforeEach(() => {
  localStorage.clear();
  // happy-dom has no vibration API; the real call rejects unhandled.
  useUiStore().vibrate = vi.fn() as any;
  Object.values(notes).forEach((f) => f.mockReset());
  wallet.store = reactive({
    payInvoiceData: {
      show: true,
      input: { request: "lnbc1" },
      meltQuote: { response: { amount: 100, fee_reserve: 0 } },
    },
    mintWallet: vi.fn(async (url: string) => ({ url })),
    meltQuote: vi.fn(async (_w: any, _r: string, amount: number) => ({
      amount,
      fee_reserve: 1,
    })),
    melt: vi.fn(async () => ({ change: [{ amount: 1 }] })),
  });
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("MultinutPaymentDialog", () => {
  it("selects every eligible mine and splits the amount by balance", async () => {
    const w = await open(100, [80, 40, 10]);
    expect(w.vm.selectedMints).toHaveLength(3);
    expect(w.vm.totalSelectedBalance).toBe(130);
    const parts = w.vm.getPartialAmounts();
    expect(Object.values(parts).reduce((a: number, b: any) => a + b, 0)).toBe(
      100
    );
    for (const m of w.vm.selectedMints) {
      expect(w.vm.getPartialAmount(m)).toBeLessThanOrEqual(m._balance);
    }
    expect(w.vm.totalDistributedAmount).toBe(100);
    expect(w.vm.canExecutePayment).toBe(true);
    expect(w.vm.getMintIconUrl(w.vm.selectedMints[0])).toBe(
      "https://img/a.png"
    );
    expect(w.vm.getMintIconUrl(w.vm.selectedMints[1])).toBeUndefined();
    expect(w.vm.getMintIconUrl({})).toBeUndefined();
    expect(w.vm.getShortUrl("https://a.example/x")).toContain("a.example");
    expect(document.body.textContent).toContain("a.example");
  });

  it("keeps each mine within its balance when proportions change", async () => {
    const w = await open(100, [80, 40, 10]);
    const [a, b, c] = w.vm.selectedMints;
    w.vm.updateMintProportion(a, 90); // more than A can pay: capped at 80%
    expect(w.vm.getMintProportion(a)).toBeLessThanOrEqual(80);
    const total = () =>
      [a, b, c].reduce((s: number, m: any) => s + w.vm.getMintProportion(m), 0);
    expect(total()).toBeCloseTo(100, 0);
    w.vm.updateMintProportion(a, 10);
    expect(total()).toBeCloseTo(100, 0);
    expect(w.vm.getMintProportion(b)).toBeLessThanOrEqual(40);
    // Others at 0%: spread evenly by capacity.
    w.vm.mintProportions = { [a.url]: 50, [b.url]: 0, [c.url]: 0 };
    w.vm.updateMintProportion(a, 60);
    expect(total()).toBeCloseTo(100, 0);
    // A single mine cannot be re-proportioned.
    w.vm.toggleMint(b);
    w.vm.toggleMint(c);
    expect(w.vm.selectedMints).toHaveLength(1);
    const before = { ...w.vm.mintProportions };
    w.vm.updateMintProportion(a, 10);
    expect(w.vm.mintProportions).toEqual(before);
    w.vm.toggleMint(a);
    expect(w.vm.mintProportions).toEqual({});
    expect(w.vm.canExecutePayment).toBe(false);
    w.vm.toggleMint(b);
    expect(useMintsStore().mints[1].multinutSelected).toBe(true);
  });

  it("redistributes when scaling would overfill a mine", async () => {
    const w = await open(100, [60, 50, 10]);
    const [a, b, c] = w.vm.selectedMints;
    w.vm.mintProportions = { [a.url]: 59, [b.url]: 10, [c.url]: 1 };
    w.vm.normalizeMintProportions();
    const sum = [a, b, c].reduce(
      (s: number, m: any) => s + w.vm.getMintProportion(m),
      0
    );
    expect(sum).toBeCloseTo(100, 1);
    expect(w.vm.getMintProportion(c)).toBeLessThanOrEqual(10.001);
    // Rounding is fixed on the largest share, spilling over when it is full.
    w.vm.mintProportions = { [a.url]: 33.3, [b.url]: 33.3, [c.url]: 33.3 };
    const parts = w.vm.getPartialAmounts();
    expect(Object.values(parts).reduce((x: number, y: any) => x + y, 0)).toBe(
      100
    );
  });

  it("pays from each mine and reports the amount paid", async () => {
    const w = await open(100, [80, 40, 10]);
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    await w.vm.executeMultinutPayment();
    expect(wallet.store.meltQuote).toHaveBeenCalledTimes(3);
    expect(wallet.store.melt).toHaveBeenCalledTimes(3);
    expect(Object.values(w.vm.mintStates)).toEqual([
      "success",
      "success",
      "success",
    ]);
    expect(notes.notifySuccess).toHaveBeenCalledWith(
      expect.stringContaining("via Lightning")
    );
    vi.advanceTimersByTime(2000);
    expect(wallet.store.payInvoiceData.show).toBe(false);
    expect(w.vm.mintStates).toEqual({});
  });

  it("marks the failing mine and resets after an error", async () => {
    const w = await open(100, [80, 40, 10]);
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    wallet.store.melt.mockRejectedValueOnce(new Error("route"));
    await expect(w.vm.executeMultinutPayment()).rejects.toThrow("route");
    expect(Object.values(w.vm.mintStates)).toContain("error");
    expect(w.vm.multiMeltButtonLoading).toBe(false);
    vi.advanceTimersByTime(3000);
    expect(w.vm.mintStates).toEqual({});
    wallet.store.meltQuote.mockRejectedValueOnce(new Error("quote"));
    await expect(w.vm.executeMultinutPayment()).rejects.toThrow("quote");
  });

  it("refuses to pay when the split doesn't add up, and skips empty shares", async () => {
    const w = await open(100, [80, 40, 10]);
    const [a, b, c] = w.vm.selectedMints;
    w.vm.mintProportions = { [a.url]: 50, [b.url]: 0, [c.url]: 0 };
    vi.spyOn(w.vm, "getPartialAmount").mockImplementation((m: any) =>
      m.url === a.url ? 50 : 0
    );
    await w.vm.executeMultinutPayment();
    expect(notes.notifyError).toHaveBeenCalledWith(
      "Amount calculation error: 50 vs 100"
    );
    expect(w.vm.selectedMints).toHaveLength(1);
  });

  it("names, colours and measures each payment state", async () => {
    const w = await open();
    const states = ["requesting", "paying", "success", "error", "other"];
    expect(states.map(w.vm.getStateText)).toEqual([
      "Requesting...",
      "Paying...",
      "Success",
      "Failed",
      "",
    ]);
    expect(states.map(w.vm.getStateColor)).toEqual([
      "warning",
      "primary",
      "positive",
      "negative",
      "grey",
    ]);
    expect(states.map(w.vm.getStateProgress)).toEqual([0.3, 0.7, 1, 0.1, 0]);
    w.vm.dismissExperimentalWarning();
    expect(useUiStore().multinutExperimentalWarningDismissed).toBe(true);
    w.vm.closeMultinutDialog();
    expect(w.emitted("return-to-pay-dialog")).toBeTruthy();
    expect(w.vm.showMultinutPaymentDialog).toBe(false);
  });

  it("reopens with the mines chosen last time", async () => {
    const w = await open();
    useMintsStore().mints[1].multinutSelected = true;
    w.vm.openMultinutDialog();
    expect(w.vm.selectedMints.map((m: any) => m.url)).toEqual([
      "https://b.example",
    ]);
  });
});
