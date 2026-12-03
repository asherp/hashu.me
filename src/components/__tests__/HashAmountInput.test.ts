// The TiH amount field for redeeming and sending dated hashes: typed in the
// display unit, v-model in whole TiH.
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { h, ref } from "vue";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { useSettingsStore } from "src/stores/settings";

let HashAmountInput: any;

beforeAll(async () => {
  await bootApp();
  HashAmountInput = (await import("../HashAmountInput.vue")).default;
});

beforeEach(() => {
  const s = useSettingsStore();
  s.hashuDisplayUnit = "PiH" as any;
  s.hashuAutoScaleUnit = false;
});

async function mount(initial: number | null = null) {
  const model = ref<number | null>(initial);
  const Host = {
    setup() {
      return () =>
        h(
          HashAmountInput,
          {
            modelValue: model.value,
            "onUpdate:modelValue": (v: number | null) => (model.value = v),
            label: "Amount",
            "data-testid": "amt",
          },
          { append: () => h("span", { class: "appended" }, "ETA") }
        );
    },
  };
  const w = await mountApp(Host);
  await settle();
  const input = w.find("input");
  return { w, model, input };
}

describe("HashAmountInput", () => {
  it("types in the display unit and gives whole TiH", async () => {
    const { w, model, input } = await mount();
    expect(input.attributes("inputmode")).toBe("decimal");
    await input.setValue("1.5");
    await settle();
    expect(model.value).toBe(1536);
    expect((input.element as HTMLInputElement).value).toBe("1.5");
    await input.setValue("");
    await settle();
    expect(model.value).toBe(null);
    // Attributes and slots reach the q-input.
    expect(w.find('[data-testid="amt"]').exists()).toBe(true);
    expect(w.find(".appended").text()).toBe("ETA");
    w.unmount();
  });

  it("shows an amount set elsewhere (slider, default) in the display unit", async () => {
    const { w, model, input } = await mount(2048);
    expect((input.element as HTMLInputElement).value).toBe("2");
    model.value = 3072;
    await settle();
    expect((input.element as HTMLInputElement).value).toBe("3");
    w.unmount();
  });

  it("types whole TiH when the display unit is TiH", async () => {
    const { w, model, input } = await mount(5);
    expect((input.element as HTMLInputElement).value).toBe("0.005");
    // Switching unit while open re-shows the amount.
    useSettingsStore().hashuDisplayUnit = "TiH" as any;
    await settle();
    expect((input.element as HTMLInputElement).value).toBe("5");
    expect(input.attributes("inputmode")).toBe("numeric");
    await input.setValue("1.5");
    await settle();
    // Passed through as typed so the parent can refuse a fraction.
    expect(model.value).toBe(1.5);
    useSettingsStore().hashuDisplayUnit = "PiH" as any;
    await settle();
    model.value = 1024;
    await settle();
    expect((input.element as HTMLInputElement).value).toBe("1");
    w.unmount();
  });
});
