<template>
  <div class="hashu-amount-slider" :data-testid="testid">
    <q-slider
      v-model="position"
      :disable="disable"
      :min="0"
      :max="STEPS"
      :step="1"
      color="primary"
      track-size="6px"
      thumb-size="22px"
      :aria-label="ariaText"
    />
    <div class="row justify-between items-center text-caption slider-ends">
      <span class="text-grey-6" :data-testid="`${testid}-min`">{{
        minLabel
      }}</span>
      <q-btn
        outline
        rounded
        dense
        no-caps
        size="sm"
        color="primary"
        class="max-btn"
        :disable="disable"
        :label="maxLabel"
        :aria-label="`Use ${maxLabel}`"
        :data-testid="`${testid}-max`"
        @click="$emit('update:modelValue', max)"
      />
    </div>
  </div>
</template>
<script lang="ts">
import { defineComponent } from "vue";
import { useSettingsStore } from "src/stores/settings";
import { useUiStore } from "src/stores/ui";
import {
  tihPerDisplayUnit,
  formatTih,
  isDisplayUnit,
  UNIT_TIH,
  type DisplayUnit,
} from "src/js/hashu";

const STEPS = 1000;

/**
 * hashu.me: drag a purchase amount (whole TiH) from the mint's minimum to
 * the most it can sell now. Log scale, so small amounts stay easy to pick
 * when the stock is large; dragging snaps to three significant figures in
 * the display unit, and the ends are exact.
 */
export function tihAtPosition(
  pos: number,
  min: number,
  max: number,
  unitTih = 1
): number {
  if (pos <= 0) return min;
  if (pos >= STEPS) return max;
  const t = min * (max / min) ** (pos / STEPS);
  const snapped = Math.round(Number((t / unitTih).toPrecision(3)) * unitTih);
  return Math.min(max, Math.max(min, snapped || Math.round(t)));
}

/**
 * hashu.me: the amount nearest `tih` that a voucher holds in at most two
 * proofs (a power of two, or one and a half times one), within min..max.
 * Fewer proofs make a shorter token, QR and words.
 */
export function fewProofTih(tih: number, min: number, max: number): number {
  const t = Math.max(1, tih);
  const k = 2 ** Math.floor(Math.log2(t));
  const steps = [k / 2, k, k * 1.5, k * 2].filter(
    (a) => Number.isInteger(a) && a >= min && a <= max
  );
  if (!steps.length) return Math.min(max, Math.max(min, Math.round(t)));
  return steps.reduce((best, a) =>
    Math.abs(a - t) < Math.abs(best - t) ? a : best
  );
}

export function positionOfTih(tih: number, min: number, max: number): number {
  if (!(max > min)) return 0;
  const t = Math.min(max, Math.max(min, Number(tih) || min));
  return Math.round((STEPS * Math.log(t / min)) / Math.log(max / min));
}

export default defineComponent({
  name: "HashuAmountSlider",
  props: {
    /** Amount in TiH. */
    modelValue: { type: Number, default: 0 },
    min: { type: Number, required: true },
    max: { type: Number, required: true },
    /** Shown but not draggable (e.g. a balance under the minimum). */
    disable: { type: Boolean, default: false },
    testid: { type: String, default: "buy-amount-slider" },
    /** Show "****" for the max (when max is the hidden wallet balance). */
    maskMax: { type: Boolean, default: false },
    /** Snap to amounts that need at most two proofs (ends stay exact). */
    fewProofs: { type: Boolean, default: false },
    /** The keyset's unit; amounts are in it (TiH, sat, cents...). */
    keysetUnit: { type: String, default: UNIT_TIH },
  },
  emits: ["update:modelValue"],
  data() {
    return { STEPS };
  },
  computed: {
    unit(): DisplayUnit {
      const u = useSettingsStore().hashuUnit;
      return isDisplayUnit(u) ? u : "TiH";
    },
    position: {
      get(): number {
        return positionOfTih(this.modelValue, this.min, this.max);
      },
      set(pos: number) {
        let tih = tihAtPosition(
          pos,
          this.min,
          this.max,
          this.keysetUnit === UNIT_TIH ? tihPerDisplayUnit(this.unit) : 1
        );
        if (this.fewProofs && pos > 0 && pos < STEPS)
          tih = fewProofTih(tih, this.min, this.max);
        this.$emit("update:modelValue", tih);
      },
    },
    minLabel(): string {
      return this.fmt(this.min);
    },
    maxLabel(): string {
      if (this.maskMax) return "**** (max)";
      return `${this.fmt(this.max)} (max)`;
    },
    ariaText(): string {
      return this.fmt(this.modelValue || 0);
    },
  },
  methods: {
    fmt(amount: number): string {
      if (this.keysetUnit === UNIT_TIH)
        return formatTih(amount, navigator.language, this.unit);
      return useUiStore().formatCurrency(amount, this.keysetUnit, true);
    },
  },
});
</script>
<style scoped>
.hashu-amount-slider {
  width: 100%;
}
.slider-ends {
  margin-top: -4px;
}
.max-btn {
  padding: 0 10px;
}
</style>
