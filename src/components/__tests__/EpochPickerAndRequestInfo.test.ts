// Two small pieces of the buy and send screens: the epoch picker (now, or
// a future epoch with its dates and free hashes) and the line that says
// where a payment request will be sent.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { VueWrapper } from "@vue/test-utils";
import { PaymentRequestTransportType } from "@cashu/cashu-ts";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { useEpochsStore } from "src/stores/epochs";
import { usePriceStore } from "src/stores/price";

const MINT = "https://mint.example";
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

function seedIndex() {
  const now = Math.floor(Date.now() / 1000);
  const row = (epoch: number, extra: any = {}) => ({
    epoch,
    start_height: epoch * 2016,
    end_height: (epoch + 1) * 2016,
    starts_at: now + (epoch - 10) * 2016 * 600,
    keyset_id: `ks${epoch}`,
    current: epoch === 10,
    free_tih: 4096,
    ...extra,
  });
  const store = useEpochsStore();
  store.refresh = vi.fn(async () => undefined) as any;
  store.indexes = {
    [MINT]: {
      fetchedAt: Date.now(),
      index: {
        tip_height: 10 * 2016 + 100,
        epoch: 10,
        blocks_left: 1916,
        ends_at: now + 1916 * 600,
        epochs: [
          row(10),
          row(11),
          row(12, { free_tih: null }),
          row(13, { keyset_id: null }),
        ],
        keysets: {},
      },
    },
  } as any;
  usePriceStore().hashuStock = { [MINT]: { availableTih: 2048 } } as any;
  return store;
}

describe("EpochPicker", () => {
  it("offers now and the future epochs with free hashes", async () => {
    const store = seedIndex();
    const Picker = (await import("../EpochPicker.vue")).default;
    wrapper = await mountApp(Picker, {
      props: { modelValue: null, mintUrl: MINT },
    });
    await settle();
    const vm = wrapper.vm as any;
    expect(store.refresh).toHaveBeenCalledWith(MINT);
    expect(vm.options.map((o: any) => o.key)).toEqual(["now", "11"]);
    expect(vm.options[0].left).toBeTruthy();
    expect(vm.options[1].range).toBeTruthy();
    expect(vm.selectValue).toBe("now");
    expect(vm.currentStart).toBeLessThan(Date.now() / 1000);
    expect(wrapper.find('[data-testid="epoch-picker"]').exists()).toBe(true);

    vm.onSelect("11");
    vm.onSelect("unknown");
    const emitted = wrapper.emitted("update:modelValue")!;
    expect(emitted.slice(-2)).toEqual([[11], [null]]);
    await wrapper.setProps({ modelValue: 11 });
    expect(vm.selectValue).toBe("11");
    expect(vm.selectedDate).toBeTruthy();
    // Shown first: the parent's choice stands (no reset emitted).
    expect(emitted.filter((e) => e[0] === null)).toHaveLength(1);

    // Another mine with no index: nothing to pick, and the choice resets.
    await wrapper.setProps({ mintUrl: "https://other.example" });
    expect(wrapper.emitted("update:modelValue")!.at(-1)).toEqual([null]);
    expect(vm.options).toEqual([]);
    expect(vm.currentStart).toBeUndefined();
  });
});

describe("EpochPicker redeem window", () => {
  async function mountPicker(modelValue: number | null) {
    const Picker = (await import("../EpochPicker.vue")).default;
    wrapper = await mountApp(Picker, {
      props: { modelValue, mintUrl: MINT },
    });
    await settle();
    return wrapper.vm as any;
  }
  const note = () => wrapper!.find('[data-testid="epoch-picker-note"]').text();

  it("says when the current epoch's hashes must be redeemed by", async () => {
    seedIndex();
    const vm = await mountPicker(null);
    expect(note()).toMatch(/^Redeem before \S/);
    expect(
      wrapper!.find('[data-testid="epoch-picker-note"]').classes()
    ).toContain("text-center");
    expect(vm.fallbackEpoch).toBeNull();
    expect(wrapper!.emitted("update:modelValue")).toBeUndefined();
  });

  it("gives a future epoch's window", async () => {
    seedIndex();
    await mountPicker(11);
    expect(note()).toMatch(/^Redeem from about .+ to .+\.$/);
  });

  it("counts the last listed epoch's end from its blocks", async () => {
    seedIndex();
    await mountPicker(13);
    expect(note()).toMatch(/^Redeem from about .+ to .+\.$/);
  });

  it("falls back to the start date for an epoch it doesn't list", async () => {
    seedIndex();
    await mountPicker(99);
    expect(note()).toMatch(/^These vouchers can be spent/);
  });

  it("buys the next epoch once the current one stops selling", async () => {
    const store = seedIndex();
    store.indexes[MINT].index.sales_closed = true;
    const vm = await mountPicker(null);
    expect(vm.options[0].disable).toBe(true);
    expect(vm.options[0].left).toBe("Sales closed");
    expect(vm.fallbackEpoch).toBe(11);
    expect(wrapper!.emitted("update:modelValue")!.at(-1)).toEqual([11]);
    expect(note()).toMatch(/^Sales reopen about /);
  });

  it("with nothing else on sale, says when sales reopen", async () => {
    const store = seedIndex();
    const index = store.indexes[MINT].index;
    index.sales_closed = true;
    index.epochs = index.epochs.slice(0, 1);
    const vm = await mountPicker(null);
    expect(vm.options).toHaveLength(1);
    expect(vm.fallbackEpoch).toBeNull();
    expect(wrapper!.find('[data-testid="epoch-select"]').exists()).toBe(false);
    expect(note()).toMatch(/^Sales reopen about /);
  });
});

describe("PaymentRequestInfo", () => {
  async function mountInfo(transport: any[] | undefined) {
    const Info = (await import("../PaymentRequestInfo.vue")).default;
    wrapper = await mountApp(Info, {
      props: { request: transport ? ({ transport } as any) : undefined },
    });
    await settle();
    return wrapper.vm as any;
  }

  it("names the transport and its target", async () => {
    let vm = await mountInfo([
      {
        type: PaymentRequestTransportType.NOSTR,
        target: "nprofile1" + "q".repeat(60),
      },
    ]);
    expect(vm.transportLabel).toBe("Nostr");
    expect(vm.infoSubtitle).toContain("nprofile1qqqqqqqqqqq..");
    expect(vm.infoTitle).toContain("Nostr");
    wrapper!.unmount();

    vm = await mountInfo([
      {
        type: PaymentRequestTransportType.POST,
        target: "https://pay.example/x",
      },
    ]);
    expect(vm.transportLabel).toBe("HTTP");
    expect(vm.infoSubtitle).toContain("pay.example");
    wrapper!.unmount();

    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vm = await mountInfo([
      { type: PaymentRequestTransportType.POST, target: "not a url" },
    ]);
    expect(
      vm.getPaymentRequestTarget({
        transport: [{ type: "post", target: "::" }],
      })
    ).toBeTruthy();
    wrapper!.unmount();

    vm = await mountInfo([
      { type: PaymentRequestTransportType.NOSTR, target: "" },
    ]);
    expect(vm.getPaymentRequestTarget(vm.request)).toBe("");
    wrapper!.unmount();

    vm = await mountInfo([{ type: "carrier-pigeon", target: "x" }]);
    expect(vm.transportLabel).toBe("");
    expect(vm.getPaymentRequestTarget(vm.request)).toBe("");
    wrapper!.unmount();

    vm = await mountInfo(undefined);
    expect(vm.transportLabel).toBe("");
    expect(vm.infoTitle).toBeTruthy();
    expect(vm.infoSubtitle).toBeTruthy();
  });
});
