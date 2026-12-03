<!--
  hashu.me: a q-input for a TiH amount, typed in the display unit (Units
  page, Auto scale included): "1.5" with PiH is 1,536 TiH. v-model stays
  whole TiH; with display unit TiH it is the number typed, as before.
  Other attributes and slots go to the q-input.
-->
<template>
  <q-input
    v-bind="$attrs"
    :model-value="text"
    type="number"
    :step="typing ? 'any' : '1'"
    :inputmode="typing ? 'decimal' : 'numeric'"
    @update:model-value="onInput"
  >
    <template v-for="(_, name) in $slots" #[name]="slotData">
      <slot :name="name" v-bind="slotData || {}" />
    </template>
  </q-input>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { useSettingsStore } from "src/stores/settings";
import { hashTypingBuffer, hashTypingUnit } from "src/js/hashu";

export default defineComponent({
  name: "HashAmountInput",
  inheritAttrs: false,
  props: {
    modelValue: {
      type: [Number, null] as PropType<number | null>,
      default: null,
    },
  },
  emits: ["update:modelValue"],
  data() {
    return { buffer: "" as string };
  },
  computed: {
    /** TiH per typed unit, or null when typing whole TiH. */
    typing(): { factor: number; label: string } | null {
      return hashTypingUnit(useSettingsStore().hashuUnit);
    },
    text(): string | number {
      if (this.typing) return this.buffer;
      return this.modelValue ?? "";
    },
  },
  watch: {
    modelValue: {
      immediate: true,
      handler() {
        this.sync();
      },
    },
    typing() {
      this.buffer = "";
      this.sync();
    },
  },
  methods: {
    sync() {
      if (!this.typing) return;
      this.buffer = hashTypingBuffer(
        this.modelValue,
        this.buffer,
        this.typing.factor
      );
    },
    onInput(value: string | number | null) {
      const s = value == null ? "" : String(value).trim();
      const n = Number(s);
      if (this.typing) this.buffer = s;
      if (s === "" || isNaN(n)) {
        this.$emit("update:modelValue", null);
      } else {
        this.$emit(
          "update:modelValue",
          this.typing ? Math.round(n * this.typing.factor) : n
        );
      }
    },
  },
});
</script>
