import { describe, it, expect } from "vitest";
import {
  tihAtPosition,
  positionOfTih,
  fewProofTih,
} from "src/components/HashuAmountSlider.vue";

const bits = (n: number) => n.toString(2).replace(/0/g, "").length;

describe("HashuAmountSlider mapping", () => {
  const min = 1024;
  const max = 284781;

  it("ends are exact", () => {
    expect(tihAtPosition(0, min, max)).toBe(min);
    expect(tihAtPosition(1000, min, max)).toBe(max);
  });

  it("is monotonic and stays in range, in whole TiH", () => {
    let last = 0;
    for (let p = 0; p <= 1000; p += 7) {
      const t = tihAtPosition(p, min, max, 1024);
      expect(Number.isInteger(t)).toBe(true);
      expect(t).toBeGreaterThanOrEqual(min);
      expect(t).toBeLessThanOrEqual(max);
      expect(t).toBeGreaterThanOrEqual(last);
      last = t;
    }
  });

  it("snaps to three significant figures in the display unit", () => {
    const t = tihAtPosition(500, min, max, 1024);
    const pih = t / 1024;
    // Within half a TiH of a three-figure PiH value (amounts are whole TiH).
    expect(Math.abs(Number(pih.toPrecision(3)) * 1024 - t)).toBeLessThanOrEqual(
      0.5
    );
  });

  it("round-trips position for a typed amount", () => {
    expect(positionOfTih(min, min, max)).toBe(0);
    expect(positionOfTih(max, min, max)).toBe(1000);
    expect(positionOfTih(10 * max, min, max)).toBe(1000);
    const p = positionOfTih(32768, min, max);
    expect(Math.abs(tihAtPosition(p, min, max) - 32768) / 32768).toBeLessThan(
      0.02
    );
  });

  it("sits at the start when the range is empty (balance under the minimum)", () => {
    expect(positionOfTih(500, 1024, 500)).toBe(0);
    expect(positionOfTih(1024, 1024, 1024)).toBe(0);
  });
});

describe("HashuAmountSlider max button", () => {
  it("sets the amount to the max when tapped", async () => {
    const { mountApp } = await import("app/test/vitest/helpers/mountApp");
    const Slider = (await import("src/components/HashuAmountSlider.vue"))
      .default;
    const w = await mountApp(Slider, {
      props: { modelValue: 1024, min: 1024, max: 5509, testid: "s" },
    });
    const btn = w.find('[data-testid="s-max"]');
    expect(btn.text()).toContain("(max)");
    await btn.trigger("click");
    expect(w.emitted("update:modelValue")?.at(-1)).toEqual([5509]);
    w.unmount();
  });

  it("is off when the slider is", async () => {
    const { mountApp } = await import("app/test/vitest/helpers/mountApp");
    const Slider = (await import("src/components/HashuAmountSlider.vue"))
      .default;
    const w = await mountApp(Slider, {
      props: {
        modelValue: 500,
        min: 1024,
        max: 500,
        disable: true,
        testid: "s",
      },
    });
    await w.find('[data-testid="s-max"]').trigger("click");
    expect(w.emitted("update:modelValue")).toBeUndefined();
    w.unmount();
  });
});

describe("few-proof steps", () => {
  it("snaps to the nearest amount of at most two proofs", () => {
    expect(fewProofTih(1907, 1, 5000)).toBe(2048);
    expect(fewProofTih(1700, 1, 5000)).toBe(1536);
    expect(fewProofTih(3000, 1, 5000)).toBe(3072);
    expect(fewProofTih(1, 1, 5000)).toBe(1);
    // Within the range, even when the nearest step is outside it.
    expect(fewProofTih(1907, 1, 1900)).toBe(1536);
    expect(fewProofTih(700, 600, 650)).toBe(650);
  });

  it("every step in between needs at most two proofs", async () => {
    const { mountApp } = await import("app/test/vitest/helpers/mountApp");
    const Slider = (await import("src/components/HashuAmountSlider.vue"))
      .default;
    const w = await mountApp(Slider, {
      props: { modelValue: 1, min: 1, max: 3070, fewProofs: true },
    });
    const vm = w.vm as any;
    for (let p = 1; p < 1000; p += 37) {
      vm.position = p;
      const t = w.emitted("update:modelValue")!.at(-1)![0] as number;
      expect(bits(t)).toBeLessThanOrEqual(2);
      expect(t).toBeLessThanOrEqual(3070);
    }
    vm.position = 1000;
    expect(w.emitted("update:modelValue")!.at(-1)).toEqual([3070]);
    w.unmount();
  });
});

describe("other units", () => {
  it("labels the ends in the keyset's unit", async () => {
    const { mountApp } = await import("app/test/vitest/helpers/mountApp");
    const Slider = (await import("src/components/HashuAmountSlider.vue"))
      .default;
    const w = await mountApp(Slider, {
      props: {
        modelValue: 1,
        min: 1,
        max: 1000,
        keysetUnit: "sat",
        fewProofs: true,
        testid: "s",
      },
    });
    expect(w.find('[data-testid="s-max"]').text()).toMatch(/1,?000/);
    (w.vm as any).position = 500;
    const t = w.emitted("update:modelValue")!.at(-1)![0] as number;
    expect(bits(t)).toBeLessThanOrEqual(2);
    w.unmount();
  });
});
