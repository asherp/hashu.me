<template>
  <div class="hashu-amount-slider" :data-testid="testid">
    <q-slider
      v-model="position"
      :disable="disable"
      :min="0"
      :max="fewProofs ? stops.length - 1 : STEPS"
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
  unitTih: number | ((tih: number) => number) = 1
): number {
  if (pos <= 0) return min;
  if (pos >= STEPS) return max;
  const t = min * (max / min) ** (pos / STEPS);
  if (typeof unitTih === "function") unitTih = unitTih(t);
  const snapped = Math.round(Number((t / unitTih).toPrecision(3)) * unitTih);
  return Math.min(max, Math.max(min, snapped || Math.round(t)));
}

/**
 * hashu.me: every amount from min to max that a voucher holds in at most
 * `proofs` proofs (keyset amounts are powers of two), plus both ends, in
 * order. Fewer proofs make a shorter token, QR and words.
 */
export function fewProofStops(min: number, max: number, proofs = 2): number[] {
  const stops = new Set<number>([min, max]);
  const add = (v: number, left: number, bit: number) => {
    if (v > max) return;
    if (v >= min) stops.add(v);
    if (!left) return;
    for (let k = bit; k >= 0; k--) add(v + 2 ** k, left - 1, k - 1);
  };
  if (max >= 1) add(0, proofs, Math.floor(Math.log2(max)));
  return [...stops].filter((v) => v >= min && v <= max).sort((x, y) => x - y);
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
    /** Stop only at amounts of at most two proofs (ends stay exact). */
    fewProofs: { type: Boolean, default: false },
    /** The keyset's unit; amounts are in it (TiH, sat, cents...). */
    keysetUnit: { type: String, default: UNIT_TIH },
    /** With auto scale, each amount (ends, stops) in the unit that fits
     * it, not the wallet balance. */
    fitEach: { type: Boolean, default: false },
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
    stops(): number[] {
      return this.fewProofs ? fewProofStops(this.min, this.max) : [];
    },
    position: {
      get(): number {
        if (this.fewProofs) {
          const i = this.stops.findIndex((v) => v >= this.modelValue);
          return i < 0 ? this.stops.length - 1 : i;
        }
        return positionOfTih(this.modelValue, this.min, this.max);
      },
      set(pos: number) {
        if (this.fewProofs) {
          this.$emit("update:modelValue", this.stops[pos] ?? this.max);
          return;
        }
        const tih = tihAtPosition(
          pos,
          this.min,
          this.max,
          this.keysetUnit !== UNIT_TIH
            ? 1
            : this.fitEach
            ? (t: number) => tihPerDisplayUnit(this.unitFor(t))
            : tihPerDisplayUnit(this.unit)
        );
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
    unitFor(tih: number): DisplayUnit {
      if (!this.fitEach) return this.unit;
      const u = useSettingsStore().hashuUnitFit(Math.round(tih));
      return isDisplayUnit(u) ? u : "TiH";
    },
    fmt(amount: number): string {
      if (this.keysetUnit === UNIT_TIH)
        return formatTih(amount, navigator.language, this.unitFor(amount));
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
