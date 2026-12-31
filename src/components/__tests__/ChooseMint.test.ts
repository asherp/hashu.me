// Mounts the mine picker with real stores: which mines it offers (payment
// method filter, excluded mine), picking one (active mine or v-model), and
// the balance lines it shows.
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { VueWrapper } from "@vue/test-utils";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { useMintsStore } from "src/stores/mints";
import { useProofsStore } from "src/stores/proofs";
import { useUiStore } from "src/stores/ui";
import { PaymentMethod } from "src/stores/walletTypes";

const A = "https://a.example";
const B = "https://b.example";
const C = "https://c.example";

const mintRec = (url: string, units: string[], methods: any[] = []) => ({
  url,
  keys: [],
  keysets: units.map((unit) => ({
    id: `${url}-${unit}`,
    unit,
    active: true,
  })),
  info: {
    name: url.slice(8, 9).toUpperCase(),
    nuts: { 4: { methods }, 5: { methods } },
  },
});

let Choose: any;
let wrapper: VueWrapper<any> | null = null;

async function mountChoose(
  props: Record<string, any> = {},
  slots: Record<string, string> = {}
) {
  wrapper = await mountApp(Choose, {
    props,
    slots,
    global: { stubs: { BottomSheet: { template: "<div><slot /></div>" } } },
  });
  await settle();
  return wrapper.vm as any;
}

beforeAll(async () => {
  await bootApp();
  Choose = (await import("../ChooseMint.vue")).default;
});

beforeEach(() => {
  const ms = useMintsStore();
  ms.mints = [
    mintRec(A, ["sat", "msat"], [{ method: "bolt11", unit: "sat" }]),
    mintRec(B, ["sat"], [{ method: "onchain", unit: "sat" }]),
    { ...mintRec(C, ["usd"]), errored: true },
  ] as any;
  ms.activeMintUrl = A;
  ms.activeUnit = "sat";
  useProofsStore().proofs = [
    { id: `${A}-sat`, amount: 5, secret: "1", C: "c", reserved: false },
    { id: `${A}-msat`, amount: 1500, secret: "2", C: "c", reserved: false },
    { id: `${B}-sat`, amount: 9, secret: "3", C: "c", reserved: false },
  ] as any;
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

describe("ChooseMint", () => {
  it("shows actions beside the mine without opening the picker", async () => {
    const vm = await mountChoose(
      {},
      { actions: '<button data-testid="act">x</button>' }
    );
    const w = wrapper!;
    expect(w.find('[data-testid="choose-mint-actions"]').exists()).toBe(true);
    expect(w.find(".mint-name-label").classes()).toContain("ellipsis");
    await w.find('[data-testid="act"]').trigger("click");
    expect(vm.showMintSheet).toBe(false);
    await w.find('[data-testid="choose-mint"]').trigger("click");
    expect(vm.showMintSheet).toBe(true);
  });

  it("shows a subtitle in place of the balance without opening the picker", async () => {
    const vm = await mountChoose(
      { balanceText: "3 TiH for sale" },
      { subtitle: '<span data-testid="sub">terms</span>' }
    );
    const w = wrapper!;
    expect(w.find('[data-testid="choose-mint-subtitle"]').exists()).toBe(true);
    expect(w.text()).not.toContain("3 TiH for sale");
    await w.find('[data-testid="sub"]').trigger("click");
    expect(vm.showMintSheet).toBe(false);
  });

  it("has no actions box without the slot", async () => {
    await mountChoose();
    expect(wrapper!.find('[data-testid="choose-mint-actions"]').exists()).toBe(
      false
    );
  });

  it("starts on the active mine and switches it when another is picked", async () => {
    const vm = await mountChoose();
    expect(vm.chosenMint.url).toBe(A);
    expect(vm.chooseMintOptions()).toHaveLength(3);
    expect(vm.selectedMintBalance).toBe(5);
    const lines = vm.balanceTexts(vm.chosenMint);
    expect(lines.length).toBeGreaterThan(0);
    useUiStore().hideBalance = true;
    vm.balanceTexts(vm.chosenMint);
    useUiStore().hideBalance = false;

    vm.selectMint(vm.chooseMintOptions()[1]);
    await settle();
    expect(useMintsStore().activeMintUrl).toBe(B);
    expect(vm.showMintSheet).toBe(false);

    useMintsStore().activeMintUrl = A;
    await settle();
    expect(vm.chosenMint.url).toBe(A);
    useMintsStore().activeUnit = "usd";
    await settle();
    expect(vm.selectedMintBalance).toBe(0);
  });

  it("filters by payment method and leaves out an excluded mine", async () => {
    const vm = await mountChoose({
      filterPaymentMethod: PaymentMethod.Onchain,
    });
    expect(vm.chooseMintOptions().map((o: any) => o.url)).toEqual([B]);
    expect(vm.chosenMint.url).toBe(B);
    await wrapper!.setProps({
      filterPaymentMethod: [PaymentMethod.Bolt11, PaymentMethod.Onchain],
      filterMintOperation: "melt",
    });
    expect(vm.filterPaymentMethods).toHaveLength(2);
    await wrapper!.setProps({ filterPaymentMethod: null, excludeMint: A });
    await settle();
    expect(vm.chooseMintOptions().map((o: any) => o.url)).toEqual([B, C]);
    expect(vm.chosenMint.url).not.toBe(A);
    vm.selectMint({ url: A });
    expect(vm.chosenMint.url).not.toBe(A);
  });

  it("works as a v-model picker without touching the active mine", async () => {
    const vm = await mountChoose({ modelValue: B, dryRun: true });
    expect(vm.chosenMint.url).toBe(B);
    vm.selectMint(vm.chooseMintOptions()[2]);
    await settle();
    expect(wrapper!.emitted("update:modelValue")!.at(-1)).toEqual([C]);
    expect(useMintsStore().activeMintUrl).toBe(A);
    await wrapper!.setProps({ modelValue: "https://gone.example" });
    expect(vm.chosenMint.url).toBe(A);
  });

  it("offers only mines when asked for that kind", async () => {
    const M = "https://mine.example";
    const H = "https://hashpool.example";
    const ms = useMintsStore();
    ms.mints = [
      mintRec(A, ["sat"], [{ method: "bolt11", unit: "sat" }]),
      mintRec(H, ["sat", "hash_1"], [{ method: "ehash", unit: "hash_1" }]),
      mintRec(M, ["tih"], [{ method: "bolt11", unit: "tih" }]),
    ] as any;
    const vm = await mountChoose({ kind: "mines" });
    expect(vm.chooseMintOptions().map((o: any) => o.url)).toEqual([M]);
    expect(vm.chosenMint.url).toBe(M);
    await wrapper!.setProps({ kind: "mints" });
    expect(vm.chooseMintOptions().map((o: any) => o.url)).toEqual([A, H]);
    await wrapper!.setProps({ kind: null });
    expect(vm.chooseMintOptions()).toHaveLength(3);
  });

  it("shows nothing chosen without mines", async () => {
    useMintsStore().mints = [] as any;
    const vm = await mountChoose({ showBalances: false });
    expect(vm.chosenMint).toBe(null);
    expect(vm.selectedMintBalance).toBe(0);
    vm.applyChosenMint(null);
    expect(vm.filterPaymentMethods).toEqual([]);
  });
});
