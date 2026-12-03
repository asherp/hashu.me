// An on-chain BTC order for hashes: amount in sats and BTC, the address,
// confirmations, network, mine, expiry and status as it moves from
// waiting to paid to received, and copying with a short "copied" note.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { VueWrapper } from "@vue/test-utils";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";

const clip = vi.hoisted(() => ({ copy: vi.fn(async () => undefined) }));
vi.mock("quasar", async (orig) => ({
  ...(await orig<any>()),
  copyToClipboard: clip.copy,
}));

let Order: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  Order = (await import("../HashuOnchainOrder.vue")).default;
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.useRealTimers();
});

const ADDR = "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu";
async function mountOrder(invoice: Record<string, any>) {
  wrapper = await mountApp(Order, {
    props: {
      invoice: {
        amount: 1024,
        unit: "tih",
        mint: "https://mint.example",
        request: `bitcoin:${ADDR}?amount=0.00025`,
        status: "pending",
        ...invoice,
      },
    },
  });
  await settle();
  return wrapper.vm as any;
}

describe("HashuOnchainOrder", () => {
  it("shows an open order waiting for payment", async () => {
    const expiry = Math.floor(Date.now() / 1000) + 3600;
    const vm = await mountOrder({
      mintQuote: {
        amount_sats: 25000,
        confirmations: 2,
        network: "bitcoin",
        expiry,
      },
    });
    expect(vm.satsDisplay).toContain("25,000");
    expect(vm.btcAmount).toBe("0.00025");
    expect(vm.address).toBe(ADDR);
    expect(vm.confirmationsText).toBe("2 confirmations");
    expect(vm.networkDisplay).toBeTruthy();
    expect(vm.mintDisplay).toBe("mint.example");
    expect(vm.statusDisplay).toBe("Waiting for payment");
    expect(vm.expiryDisplay).toMatch(/\d/);
    expect(vm.quantityDisplay).toBeTruthy();
    expect(wrapper!.text()).toContain("25,000");
  });

  it("follows the order from expired to paid, issued and received", async () => {
    const vm = await mountOrder({
      mintQuote: {
        amount_btc: "0.001",
        address: "bc1qother",
        expiry: 1,
        state: "unpaid",
      },
      mint: "not a url",
    });
    expect(vm.btcAmount).toBe("0.001");
    expect(vm.address).toBe("bc1qother");
    expect(vm.confirmationsText).toBe("1 confirmation");
    expect(vm.statusDisplay).toBe("Expired, unpaid");
    expect(vm.mintDisplay).toBe("not a url");
    await wrapper!.setProps({
      invoice: { ...vm.invoice, mintQuote: { state: "PAID" } },
    });
    expect(vm.statusDisplay).toBe("Paid, issuing vouchers");
    expect(vm.expiryDisplay).toBe("the order expires");
    expect(vm.btcAmount).toBe("");
    await wrapper!.setProps({
      invoice: { ...vm.invoice, mintQuote: { state: "ISSUED" } },
    });
    expect(vm.statusDisplay).toBe("Issued");
    await wrapper!.setProps({ invoice: { ...vm.invoice, status: "paid" } });
    expect(vm.statusDisplay).toBe("Vouchers received");
  });

  it("copies the address and clears the note after a moment", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const vm = await mountOrder({ mintQuote: {} });
    await vm.copy("", "address");
    expect(clip.copy).not.toHaveBeenCalled();
    await vm.copy(ADDR, "address");
    expect(clip.copy).toHaveBeenCalledWith(ADDR);
    expect(vm.copied).toBe("address");
    await vm.copy("0.1", "amount");
    vi.advanceTimersByTime(3100);
    expect(vm.copied).toBe("");
    clip.copy.mockRejectedValueOnce(new Error("denied"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await vm.copy(ADDR, "address");
    expect(console.error).toHaveBeenCalled();
    vi.advanceTimersByTime(15_000); // the clock ticks
  });
});
