<template>
  <q-input
    v-if="!options.length"
    v-bind="$attrs"
    :model-value="modelValue"
    @update:model-value="(v) => $emit('update:modelValue', String(v ?? ''))"
    @blur="$emit('commit', modelValue)"
  >
    <template v-if="$slots.label" #label><slot name="label" /></template>
  </q-input>
  <q-select
    v-else
    v-bind="$attrs"
    :model-value="modelValue"
    :options="shown"
    use-input
    hide-selected
    fill-input
    input-debounce="0"
    behavior="menu"
    @filter="filter"
    @input-value="(v) => $emit('update:modelValue', String(v ?? ''))"
    @popup-hide="opened = null"
    @blur="$emit('commit', modelValue)"
    @update:model-value="(v) => $emit('update:modelValue', String(v ?? ''))"
  >
    <template v-if="$slots.label" #label><slot name="label" /></template>
    <template #before-options>
      <q-item-label header class="q-py-sm" data-testid="worker-history-header">
        {{ $t("RedeemPoolDialog.inputs.worker.history") }}
      </q-item-label>
    </template>
    <template #option="scope">
      <q-item v-bind="scope.itemProps" data-testid="worker-history-option">
        <q-item-section>
          <q-item-label class="ellipsis">
            <span :class="parts(scope.opt).label ? 'text-grey-5' : ''">{{
              parts(scope.opt).account
            }}</span
            ><span v-if="parts(scope.opt).label" class="text-weight-medium"
              >.{{ parts(scope.opt).label }}</span
            >
          </q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-btn
            flat
            round
            dense
            size="sm"
            icon="close"
            color="grey-5"
            :aria-label="$t('RedeemPoolDialog.inputs.worker.remove')"
            data-testid="worker-history-remove"
            @click.stop.prevent="$emit('remove', scope.opt)"
          />
        </q-item-section>
      </q-item>
    </template>
  </q-select>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import {
  isBtcAddress,
  shortAddress,
  splitWorkerName,
} from "src/js/pool-accounts";

/**
 * A worker name field that suggests the names this wallet has used at
 * the pool before, and still takes any name typed in. Without past names
 * it is a plain text field.
 */
export default defineComponent({
  name: "WorkerNameField",
  inheritAttrs: false,
  props: {
    modelValue: { type: String, default: "" },
    /** Past worker names, as the field shows them, most recent first. */
    options: { type: Array as PropType<string[]>, default: () => [] },
  },
  /** remove: the user took a past name off the list (the X beside it).
   * commit: the user left the field with this name in it. */
  emits: ["update:modelValue", "remove", "commit"],
  data() {
    return {
      needle: "",
      /** What the field held when the list opened; null while closed. */
      opened: null as string | null,
    };
  },
  computed: {
    /** The past names that match what is typed; all of them until the
     * user types (opening the list to switch names). */
    shown(): string[] {
      const n = this.needle.trim().toLowerCase();
      const typed = n !== (this.opened ?? "").trim().toLowerCase();
      if (!n || !typed) return this.options;
      return this.options.filter((o) => o.toLowerCase().includes(n));
    },
  },
  methods: {
    /** A past name as the list shows it: a payout address shortened so
     * the label after it stays readable on a phone. */
    parts(name: string): { account: string; label: string } {
      const { address, label } = splitWorkerName(name);
      return {
        account: isBtcAddress(address) ? shortAddress(address) : address,
        label,
      };
    },
    filter(val: string, update: (fn: () => void) => void) {
      update(() => {
        if (this.opened === null) this.opened = val ?? "";
        this.needle = val ?? "";
      });
    },
  },
});
</script>
