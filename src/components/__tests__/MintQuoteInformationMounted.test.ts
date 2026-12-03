// Mounts MintQuoteInformation for Lightning and on-chain receive quotes,
// including Hashu (TiH) purchases priced in sats.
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
import { PaymentMethod } from "src/stores/walletTypes";

const chain = vi.hoisted(() => ({ fetchAddressTxMetadata: vi.fn() }));
vi.mock("src/js/onchain", async (orig) => ({
  ...(await orig<any>()),
  fetchAddressTxMetadata: chain.fetchAddressTxMetadata,
}));

const MINT = "https://mint.example";
// 20 µBTC = 2,000 sats.
const INVOICE =
  "lnbc20u1p3y0x3hpp5743k2g0fsqqxj7n8qzuhns5gmkk4djeejk3wkp64ppevgekvc0jsdqcve5kzar2v9nr5gpqd4hkuetesp5ez2g297jduwc20t6lmqlsg3man0vf2jfd8ar9fh8fhn2g8yttfkqxqy9gcqcqzys9qrsgqrzjqtx3k77yrrav9hye7zar2rtqlfkytl094dsp0ms5majzth6gt7ca6uhdkxl983uywgqqqqlgqqqvx5qqjqrzjqd98kxkpyw0l9tyy8r8q57k7zpy9zjmh6sez752wj6gcumqnj3yxzhdsmg6qq56utgqqqqqqqqqqqeqqjq7jd56882gtxhrjm03c93aacyfy306m4fq0tskf83c0nmet8zc2lxyyg3saz8x6vwcp26xnrlagf9semau3qm2glysp7sv95693fphvsp54l567";

let Info: any;
let wrapper: VueWrapper<any> | null = null;

async function mountInfo(props: Record<string, any>) {
  wrapper = await mountApp(Info, { props });
  await settle();
  return wrapper.vm as any;
}

beforeAll(async () => {
  await bootApp();
  Info = (await import("../MintQuoteInformation.vue")).default;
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
          4: {
            methods: [
              {
                method: "onchain",
                unit: "sat",
                options: { confirmations: 2 },
              },
            ],
          },
        },
      },
    },
  ] as any;
  chain.fetchAddressTxMetadata.mockReset();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

describe("MintQuoteInformation", () => {
  it("shows a paid Lightning purchase of hashes and its sats price", async () => {
    const vm = await mountInfo({
      mintQuote: {
        quote: "q",
        request: INVOICE,
        unit: "tih",
        amount: 2048,
        state: "PAID",
      },
      invoice: { paidDate: 1_700_000_000 },
      mintUrl: MINT,
    });
    expect(vm.hasQuote).toBe(true);
    expect(vm.isHashQuote).toBe(true);
    expect(vm.unitDisplay).toBeTruthy();
    expect(vm.invoiceMsat).toBe(2_000_000);
    expect(vm.invoiceAmountDisplay).toContain("2,000");
    expect(vm.hasValidAmount).toBe(true);
    expect(vm.amountDisplay).toBeTruthy();
    expect(vm.stateDisplay).toBe("Paid");
    expect(vm.isPaidState).toBe(true);
    expect(vm.methodDisplay).toBe("Bolt11");
    expect(vm.paidAtTimestamp).toBe(1_700_000_000_000);
    expect(vm.paidAtDisplay).toBeTruthy();
    expect(vm.mintDisplay).toContain("mint.example");
    expect(vm.networkDisplay).toBe("");
    expect(vm.onchainExplorerUrl).toBe(null);
    expect(chain.fetchAddressTxMetadata).not.toHaveBeenCalled();
    expect(wrapper!.text()).toContain("Paid");
  });

  it("reads timestamps given as numbers, strings and dates", async () => {
    const vm = await mountInfo({ mintQuote: { quote: "q", request: "x" } });
    expect(vm.invoiceMsat).toBe(null);
    expect(vm.normalizeToTimestamp(null)).toBe(null);
    expect(vm.normalizeToTimestamp(-1)).toBe(null);
    expect(vm.normalizeToTimestamp(1_700_000_000_000)).toBe(1_700_000_000_000);
    expect(vm.normalizeToTimestamp("1700000000")).toBe(1_700_000_000_000);
    expect(vm.normalizeToTimestamp("2024-01-02T00:00:00Z")).toBe(
      Date.parse("2024-01-02T00:00:00Z")
    );
    expect(vm.normalizeToTimestamp("nope")).toBe(null);
    expect(vm.normalizeToTimestamp(new Date(5) as any)).toBe(5);
    expect(vm.shortAddress("bc1q".padEnd(40, "x"))).toContain("...");
    expect(vm.shortTxid("ab".repeat(32))).toBe("abababab...abababab");
  });

  it("falls back to the history entry and the active unit", async () => {
    const vm = await mountInfo({
      invoice: { amount: -12, status: "pending" },
      method: PaymentMethod.Bolt12,
    });
    expect(vm.hasQuote).toBe(false);
    expect(vm.unit).toBe("sat");
    expect(vm.amountDisplay).toContain("12");
    expect(vm.stateDisplay).toBe("Pending");
    expect(vm.methodDisplay).toBe("Bolt12");
    await wrapper!.setProps({ invoice: null });
    expect(vm.hasValidAmount).toBe(false);
    expect(vm.amountDisplay).toBe("");
    expect(vm.stateDisplay).toBe("");
    expect(vm.paidAtDisplay).toBe("");
    useMintsStore().activeUnit = "" as any;
    useMintsStore().activeMintUrl = "";
    expect(vm.unit).toBe("sat");
    expect(vm.mintDisplay).toBe("");
  });

  it("follows an on-chain deposit's confirmations", async () => {
    chain.fetchAddressTxMetadata.mockResolvedValue({
      url: "https://mempool.space/tx/abc",
      txid: "ab".repeat(32),
      confirmed: false,
      confirmations: 1,
      confirmationThreshold: 2,
    });
    const vm = await mountInfo({
      mintQuote: { quote: "oq", request: "bc1qdeposit", unit: "sat" },
      invoice: { request: "bc1qdeposit", amount: 5000 },
      mintUrl: MINT,
      method: PaymentMethod.Onchain,
    });
    expect(chain.fetchAddressTxMetadata).toHaveBeenCalledWith("bc1qdeposit", 2);
    expect(vm.isOnchain).toBe(true);
    expect(vm.methodDisplay).toBe("On-chain");
    expect(vm.invoiceMsat).toBe(null);
    expect(vm.onchainStatusDisplay).toBe("Pending (1/2)");
    expect(vm.onchainExplorerUrl).toBe("https://mempool.space/tx/abc");

    chain.fetchAddressTxMetadata.mockRejectedValueOnce(new Error("offline"));
    await wrapper!.setProps({ refreshTrigger: 1 });
    await settle();
    expect(vm.onchainMetadata).toBe(null);
    expect(vm.onchainStatusDisplay).toBe("");
  });

  it("labels mutinynet deposits", async () => {
    chain.fetchAddressTxMetadata.mockResolvedValue(null);
    const vm = await mountInfo({
      invoice: { request: "tb1qdeposit", network: "mutinynet" },
      mintUrl: "https://unknown.example",
      method: PaymentMethod.OnchainSubpayment,
    });
    expect(vm.networkDisplay).toBeTruthy();
    expect(vm.onchainExplorerUrl).toContain("tb1qdeposit");
    expect(chain.fetchAddressTxMetadata).toHaveBeenCalledWith("tb1qdeposit", 1);
  });
});
