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
import { usePriceStore } from "src/stores/price";
import { useSettingsStore } from "src/stores/settings";

const MINT = "https://mine.example";
let Comp: any;
let wrapper: VueWrapper<any> | null = null;

/** Mounts the input with v-model wired back into its props. */
async function mountInput(props: any = {}) {
  wrapper = await mountApp(Comp, {
    props: {
      modelValue: null,
      "onUpdate:modelValue": (v: any) => wrapper!.setProps({ modelValue: v }),
      "onUpdate:hashuBuffer": (v: any) => wrapper!.setProps({ hashuBuffer: v }),
      ...props,
    },
  });
  await settle();
  return wrapper;
}
async function type(...keys: string[]) {
  for (const key of keys) {
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key, cancelable: true })
    );
    await settle(1);
  }
}
const lastValue = () => wrapper!.emitted("update:modelValue")?.at(-1)?.[0];

beforeAll(async () => {
  await bootApp();
  Comp = (await import("../AmountInputComponent.vue")).default;
});
beforeEach(() => {
  localStorage.clear();
  const mints = useMintsStore();
  mints.mints = [
    {
      url: MINT,
      keys: [],
      keysets: [
        { id: "a", unit: "sat", active: true },
        { id: "b", unit: "usd", active: true },
        { id: "c", unit: "tih", active: true },
      ],
    },
  ] as any;
  mints.activeMintUrl = MINT;
  mints.activeUnit = "sat";
  const price = usePriceStore();
  price.bitcoinPrice = 100_000;
  price.bitcoinPrices = { USD: 100_000 } as any;
  useSettingsStore().bitcoinPriceCurrency = "USD" as any;
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = "";
});

describe("AmountInputComponent", () => {
  it("types whole sats from the keyboard, with backspace and enter", async () => {
    const w = await mountInput();
    await type("1", "2", "3");
    expect(lastValue()).toBe(123);
    expect(w.vm.secondaryDisplay).toContain("0.12");
    await type(".", "x"); // no decimals in sats; other keys ignored
    expect(lastValue()).toBe(123);
    await type("Backspace");
    expect(lastValue()).toBe(12);
    await type("Enter");
    expect(w.emitted("enter")).toHaveLength(1);
    await type("Backspace", "Delete");
    expect(lastValue()).toBe(0);
    // Keys typed in a text field are not amounts.
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    await type("9");
    expect(lastValue()).toBe(0);
    input.blur();
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "9", ctrlKey: true })
    );
    expect(lastValue()).toBe(0);
  });

  it("clamps to the minimum and maximum", async () => {
    const w = await mountInput({ minAmount: 10, maxAmount: 500 });
    await type("5");
    expect(lastValue()).toBe(10);
    await type("0", "0", "0");
    expect(lastValue()).toBe(500);
    await w.setProps({ modelValue: 1_000 });
    await settle();
    expect(lastValue()).toBe(500);
    await w.setProps({
      minAmount: null,
      maxAmount: null,
      modelValue: 2_000_000_000,
    });
    await settle();
    expect(lastValue()).toBe(999_999_999);
  });

  it("switches to fiat and types cents that become sats", async () => {
    const w = await mountInput({ modelValue: 1000 });
    expect(w.vm.showSwap).toBe(true);
    w.vm.toggleFiatMode();
    expect(w.emitted("fiat-mode-changed")![0]).toEqual([true]);
    expect(w.vm.fiatEditBuffer).toBe("1.00");
    await type("5");
    expect(w.vm.fiatEditBuffer).toBe("10.05");
    expect(lastValue()).toBe(10_050);
    expect(w.vm.primaryAmountDisplay).toContain("10.05");
    expect(w.vm.secondaryDisplay).toContain("10,050");
    await type("Backspace");
    expect(w.vm.fiatEditBuffer).toBe("1.00");
    expect(w.vm.derivedSatsFromFiatBuffer).toBe(1000);
    // External value changes sync the fiat buffer.
    await w.setProps({ modelValue: 2000 });
    await settle();
    expect(w.vm.fiatEditBuffer).toBe("2.00");
    w.vm.toggleFiatMode();
    expect(w.vm.amountEditBuffer).toBe("2000");
  });

  it("clamps fiat typing to the limits", async () => {
    const w = await mountInput({
      modelValue: 0,
      minAmount: 100,
      maxAmount: 5000,
    });
    w.vm.toggleFiatMode();
    await type("1"); // $0.01 = 10 sat < 100
    expect(lastValue()).toBe(100);
    await type("9", "9", "9", "9"); // way over
    expect(lastValue()).toBe(5000);
    w.vm.fiatEditBuffer = "";
    expect(w.vm.getFiatBufferNumber()).toBe(0);
    w.vm.fiatEditBuffer = "1,5";
    expect(w.vm.getFiatBufferNumber()).toBe(1.5);
    w.vm.fiatEditBuffer = "abc";
    expect(w.vm.getFiatBufferNumber()).toBe(0);
  });

  it("types cents in a fiat unit and decimals with a separator", async () => {
    useMintsStore().activeUnit = "usd";
    const w = await mountInput();
    expect(w.vm.amountEditBuffer).toBe("0.00");
    await type("1", "2", "5");
    expect(lastValue()).toBe(1.25);
    await type("Backspace");
    expect(lastValue()).toBe(0.12);
    await type(",");
    w.vm.toggleFiatMode(); // only for sats
    expect(w.vm.fiatMode).toBe(false);
    expect(w.vm.secondaryDisplay).toBe("");
  });

  it("shows hashes in TiH with the sats they cost", async () => {
    const mints = useMintsStore();
    mints.activeUnit = "tih";
    usePriceStore().hashuPrices = {
      [MINT]: { msatPerPih: 600_000, updated: Date.now() },
    } as any;
    const s = useSettingsStore();
    s.hashuDisplayUnit = "PiH" as any;
    s.hashuAutoScaleUnit = false;
    const w = await mountInput({ modelValue: 2048 });
    expect(w.vm.formattedAmountDisplay).toContain("TiH");
    expect(w.vm.secondaryDisplay).toContain("≈");
    expect(w.vm.secondaryDisplay).toContain("PiH");
    await w.setProps({ hashuBuy: true });
    expect(w.vm.tihSatsDisplay).not.toContain("≈");
    // Buying a future epoch the mine prices on its own: that price.
    const before = w.vm.tihSatsDisplay;
    usePriceStore().hashuEpochPrices = { [MINT]: { 487: 300_000 } };
    await w.setProps({ hashuEpoch: 487 });
    expect(w.vm.tihSatsDisplay).not.toBe(before);
    await w.setProps({ hashuEpoch: null });
    expect(w.vm.tihSatsDisplay).toBe(before);
    await type("1");
    expect(lastValue()).toBe(20481);
  });

  it("types hashes in the display unit and converts them to TiH", async () => {
    useMintsStore().activeUnit = "tih";
    const w = await mountInput({
      hashuBuffer: "",
      hashuFactor: 1024,
      hashuLabel: "PiH",
    });
    await type("1", ".", "2", "5", "9", "9");
    expect(w.vm.hashuBuffer).toBe("1.259");
    expect(lastValue()).toBe(Math.round(1.259 * 1024));
    expect(w.vm.formattedAmountDisplay).toMatch(/1.259 PiH/);
    await type("Backspace", "Backspace", "Backspace", "Backspace", "Backspace");
    expect(lastValue()).toBe(0);
  });

  it("types a fraction under one display unit", async () => {
    useMintsStore().activeUnit = "tih";
    const w = await mountInput({
      hashuBuffer: "",
      hashuFactor: 1024,
      hashuLabel: "PiH",
    });
    await type("0", ".", "5");
    expect(w.vm.hashuBuffer).toBe("0.5");
    expect(lastValue()).toBe(512);
  });

  it("stops listening when disabled and shrinks long amounts", async () => {
    const w = await mountInput();
    await w.setProps({ enabled: false });
    await type("7");
    expect(w.emitted("update:modelValue")).toBeUndefined();
    await w.setProps({ enabled: true });
    await type("7");
    expect(lastValue()).toBe(7);
    const el = w.vm.$refs.amountDisplayRef as HTMLElement;
    Object.defineProperty(el, "scrollWidth", {
      value: 400,
      configurable: true,
    });
    Object.defineProperty(el.parentElement!, "offsetWidth", {
      value: 200,
      configurable: true,
    });
    w.vm.adjustAmountFontSize();
    expect(el.style.fontSize).toMatch(/px$/);
  });
});
