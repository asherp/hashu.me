// Mounts MeltQuoteInformation with Lightning and on-chain payments to check
// what it shows (amount, fees, state, paid time, preimage, txid) and its
// copy buttons.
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

const chain = vi.hoisted(() => ({ fetchTxMetadata: vi.fn() }));
vi.mock("src/js/onchain", async (orig) => ({
  ...(await orig<any>()),
  fetchTxMetadata: chain.fetchTxMetadata,
}));
const clip = vi.hoisted(() => ({ copy: vi.fn(async () => undefined) }));
vi.mock("quasar", async (orig) => ({
  ...(await orig<any>()),
  copyToClipboard: clip.copy,
}));

const MINT = "https://mint.example";
const TXID = "ab".repeat(32);

let Info: any;
let wrapper: VueWrapper<any> | null = null;

async function mountInfo(props: Record<string, any>) {
  wrapper = await mountApp(Info, { props });
  await settle();
  return wrapper.vm as any;
}

beforeAll(async () => {
  await bootApp();
  Info = (await import("../MeltQuoteInformation.vue")).default;
});

beforeEach(() => {
  const ms = useMintsStore();
  ms.activeMintUrl = MINT;
  ms.activeUnit = "sat";
  ms.mints = [
    {
      url: MINT,
      keys: [],
      keysets: [],
      info: {
        nuts: {
          5: {
            methods: [
              {
                method: "onchain",
                unit: "sat",
                options: { confirmations: 3 },
              },
            ],
          },
        },
      },
    },
  ] as any;
  chain.fetchTxMetadata.mockReset();
  clip.copy.mockClear();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.useRealTimers();
});

describe("MeltQuoteInformation Lightning", () => {
  it("shows a paid quote with fees, time and preimage", async () => {
    const vm = await mountInfo({
      meltQuote: {
        quote: "mq",
        amount: 100,
        fee_reserve: 4,
        fee_paid: 2,
        state: "PAID",
        paid_at: 1_700_000_000,
        payment_preimage: "00ff",
        unit: "sat",
      },
    });
    expect(vm.hasQuote).toBe(true);
    expect(vm.quoteUnit).toBe("sat");
    expect(vm.unitDisplay).toBe("SAT");
    expect(vm.amountDisplay).toContain("100");
    expect(vm.hasFeeReserve).toBe(true);
    expect(vm.feeReserveDisplay).toContain("4");
    expect(vm.feePaidActual).toBe(2);
    expect(vm.feePaidDisplay).toContain("2");
    expect(vm.hasFeePaid).toBe(true);
    expect(vm.stateDisplay).toBe("Paid");
    expect(vm.isPaidState).toBe(true);
    expect(vm.paidAtTimestamp).toBe(1_700_000_000_000);
    expect(vm.paidAtDisplay).toBeTruthy();
    expect(vm.mintDisplay).toContain("mint.example");
    expect(vm.hasPreimage).toBe(true);
    expect(vm.hasTxid).toBe(false);
    expect(chain.fetchTxMetadata).not.toHaveBeenCalled();
    expect(wrapper!.text()).toContain("Paid");

    const write = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: write },
      configurable: true,
    });
    await vm.copyPreimage();
    expect(write).toHaveBeenCalledWith("00ff");
    write.mockRejectedValueOnce(new Error("denied"));
    await vm.copyPreimage();
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });
    vm.copyText = vi.fn();
    await vm.copyPreimage();
  });

  it("works out the fee from the history amount", async () => {
    const vm = await mountInfo({
      meltQuote: { quote: "mq", amount: 100, fee_paid: "9" },
      invoice: { amount: -103, status: "pending", paidDate: "1700000000" },
    });
    expect(vm.feePaidActual).toBe(3);
    expect(vm.stateDisplay).toBe("Pending");
    expect(vm.isPaidState).toBe(false);
    expect(vm.paidAtTimestamp).toBe(1_700_000_000_000);
    await wrapper!.setProps({
      invoice: null,
      historyPaidAt: new Date(5000),
    });
    expect(vm.feePaidValue).toBe(9);
    expect(vm.paidAtTimestamp).toBe(5000);
  });

  it("falls back to the mint quote, the active unit and no details", async () => {
    const vm = await mountInfo({ mintQuote: { amount: 7, unit: "usd" } });
    expect(vm.hasQuote).toBe(false);
    expect(vm.quoteUnit).toBe("usd");
    expect(vm.amountDisplay).toBeTruthy();
    expect(vm.hasFeeReserve).toBe(false);
    expect(vm.feePaidActual).toBe(null);
    expect(vm.feePaidDisplay).toBe("");
    expect(vm.hasFeePaid).toBe(false);
    expect(vm.stateDisplay).toBe("");
    expect(vm.paidAtTimestamp).toBe(null);
    expect(vm.paidAtDisplay).toBe("");
    await wrapper!.setProps({ mintQuote: null });
    expect(vm.quoteUnit).toBe("sat");
    expect(vm.amountDisplay).toBe("");
    useMintsStore().activeUnit = "" as any;
    expect(vm.quoteUnit).toBe("sat");
    await wrapper!.setProps({ invoice: { amount: -12 } });
    expect(vm.amountDisplay).toContain("12");
    useMintsStore().activeMintUrl = "";
    expect(vm.mintDisplay).toBe("");
  });

  it("reads the paid time from any of the mint's fields", async () => {
    const vm = await mountInfo({ meltQuote: { quote: "mq", paid: true } });
    expect(vm.paidAtTimestamp).toBe(null);
    const at = (paid: any, key = "paid_timestamp") =>
      wrapper!.setProps({ meltQuote: { quote: "mq", [key]: paid } });
    await at(1_700_000_000_123);
    expect(vm.paidAtTimestamp).toBe(1_700_000_000_123);
    await at("2024-01-02T03:04:05Z", "paid_time");
    expect(vm.paidAtTimestamp).toBe(Date.parse("2024-01-02T03:04:05Z"));
    await at("not a date");
    expect(vm.paidAtTimestamp).toBe(null);
    await at("");
    expect(vm.paidAtTimestamp).toBe(null);
    await at(-5);
    expect(vm.paidAtTimestamp).toBe(null);
    await at({});
    expect(vm.paidAtTimestamp).toBe(null);
    expect(vm.normalizeToTimestamp(null)).toBe(null);
    expect(vm.normalizeToTimestamp({} as any)).toBe(null);
    expect(vm.normalizeToTimestamp("1700000000")).toBe(1_700_000_000_000);
  });
});

describe("MeltQuoteInformation on-chain", () => {
  it("loads the transaction's confirmations and copies the txid", async () => {
    chain.fetchTxMetadata.mockResolvedValue({
      url: "https://mempool.space/tx/" + TXID,
      confirmed: false,
      confirmations: 1,
      confirmationThreshold: 3,
    });
    const vm = await mountInfo({
      meltQuote: {
        quote: "oq",
        amount: 5000,
        request: "bc1qdest",
        outpoint: `${TXID}:0`,
        unit: "sat",
      },
      mintUrl: MINT,
    });
    expect(vm.txidValue).toBe(TXID);
    expect(vm.shortTxid(TXID)).toBe("abababab...abababab");
    expect(chain.fetchTxMetadata).toHaveBeenCalledWith(TXID, 3, "bc1qdest");
    expect(vm.onchainStatusDisplay).toBe("Pending (1/3)");
    expect(vm.onchainTxUrl).toContain(TXID);
    expect(vm.isMutinynet).toBe(false);
    expect(vm.networkDisplay).toBe("");

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await vm.copyTxid();
    expect(clip.copy).toHaveBeenCalledWith(TXID);
    expect(vm.txidCopied).toBe(true);
    await vm.copyTxid();
    vi.advanceTimersByTime(2000);
    expect(vm.txidCopied).toBe(false);
    clip.copy.mockRejectedValueOnce(new Error("denied"));
    await vm.copyTxid();
    vi.useRealTimers();

    // A refresh fetches again; a failure is logged.
    chain.fetchTxMetadata.mockRejectedValueOnce(new Error("offline"));
    await wrapper!.setProps({ refreshTrigger: 1 });
    await settle();
    expect(vm.onchainMetadata).toBe(null);
    expect(vm.loadingOnchainMetadata).toBe(false);
    expect(vm.onchainStatusDisplay).toBe("");
  });

  it("links mutinynet payments to the mutinynet explorer", async () => {
    chain.fetchTxMetadata.mockResolvedValue(null);
    const vm = await mountInfo({
      meltQuote: { quote: "oq", amount: 1, outpoint: `${TXID}:1` },
      invoice: { network: "mutinynet", amount: -1 },
      mintUrl: "https://unknown.example",
    });
    expect(chain.fetchTxMetadata).toHaveBeenCalledWith(TXID, 1, "tb1");
    expect(vm.isMutinynet).toBe(true);
    expect(vm.networkDisplay).toBeTruthy();
    expect(vm.onchainTxUrl).toBe(`https://mutinynet.com/tx/${TXID}`);
    await wrapper!.setProps({ meltQuote: { quote: "oq", outpoint: "" } });
    expect(vm.hasTxid).toBe(false);
    await vm.copyTxid();
    expect(clip.copy).not.toHaveBeenCalled();
  });

  it("uses one confirmation and a mainnet hint without a request", async () => {
    chain.fetchTxMetadata.mockResolvedValue({
      url: "",
      confirmed: true,
      confirmations: 1,
      confirmationThreshold: 1,
    });
    const vm = await mountInfo({
      meltQuote: { quote: "oq", amount: 1, outpoint: TXID },
    });
    expect(chain.fetchTxMetadata).toHaveBeenCalledWith(TXID, 1, "bc1");
    expect(vm.onchainStatusDisplay).toBe("Confirmed (1/1)");
  });
});
