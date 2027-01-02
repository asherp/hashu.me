<template>
  <div v-if="index" class="epoch-picker" data-testid="epoch-picker">
    <q-select
      v-if="options.length > 1"
      :model-value="selectValue"
      :options="options"
      option-value="key"
      emit-value
      map-options
      outlined
      dense
      options-dense
      :label="$t('Epochs.picker.label')"
      popup-content-class="epoch-picker-popup"
      data-testid="epoch-select"
      @update:model-value="onSelect"
    >
      <template #selected-item="scope">
        <!-- No amount here: the mint line above already shows what the
             selected epoch has for sale. -->
        <div class="column full-width q-py-xs">
          <div class="row no-wrap items-baseline">
            <span class="text-weight-medium ellipsis">{{
              scope.opt.label
            }}</span>
            <q-space />
            <span class="text-caption epoch-picker-sub q-ml-sm">{{
              scope.opt.range
            }}</span>
          </div>
        </div>
      </template>
      <template #option="scope">
        <q-item
          v-bind="scope.itemProps"
          :data-testid="`epoch-option-${scope.opt.key}`"
        >
          <q-item-section :class="{ 'text-grey-6': scope.opt.disable }">
            <q-item-label class="text-weight-medium">{{
              scope.opt.label
            }}</q-item-label>
            <q-item-label v-if="scope.opt.left" caption>{{
              scope.opt.left
            }}</q-item-label>
          </q-item-section>
          <q-item-section side top>
            <q-item-label caption>{{ scope.opt.range }}</q-item-label>
          </q-item-section>
        </q-item>
      </template>
    </q-select>
    <div
      v-if="note"
      class="text-caption text-grey-6 text-center q-mt-xs"
      data-testid="epoch-picker-note"
    >
      {{ note }}
    </div>
  </div>
</template>
<script lang="ts">
import { defineComponent } from "vue";
import { useEpochsStore } from "src/stores/epochs";
import { useSettingsStore } from "src/stores/settings";
import { usePriceStore } from "src/stores/price";
import { formatTih } from "src/js/hashu";
import {
  buyableEpochs,
  epochStartsAt,
  formatEpochDate,
  formatEpochWhen,
  type HashuEpochRow,
} from "src/js/hashu-epochs";

export default defineComponent({
  name: "EpochPicker",
  props: {
    modelValue: { type: Number, default: null },
    mintUrl: { type: String, required: true },
  },
  emits: ["update:modelValue"],
  computed: {
    index() {
      return useEpochsStore().index(this.mintUrl);
    },
    /**
     * Estimated start of the current epoch: the mint's row gives the start
     * of its sales window (about now), so count back from the tip instead.
     */
    currentStart(): number | undefined {
      const index = this.index;
      const row = index?.epochs.find((r) => r.epoch === index.epoch);
      if (!index || !row || !index.tip_height) return row?.starts_at;
      const blocks = Math.max(0, index.tip_height - row.start_height);
      return Math.floor(Date.now() / 1000) - blocks * 600;
    },
    selectValue(): string {
      return this.modelValue == null ? "now" : String(this.modelValue);
    },
    options(): {
      key: string;
      value: number | null;
      label: string;
      range: string;
      left: string;
      disable?: boolean;
    }[] {
      const index = this.index;
      if (!index) return [];
      const unit = useSettingsStore().hashuUnit;
      const fmtLeft = (tih: number | null | undefined) =>
        tih == null
          ? ""
          : this.$t("Epochs.picker.left", {
              free: formatTih(tih, navigator.language, unit),
            });
      // Estimated dates: an epoch ends when the next one starts, else after
      // its 2,016 blocks at ten minutes each.
      const range = (e: number, start: number | undefined, end?: number) => {
        const row = index.epochs.find((r) => r.epoch === e);
        const s = start ?? row?.starts_at;
        const t =
          end ??
          epochStartsAt(index, e + 1) ??
          (row ? row.starts_at + (row.end_height - row.start_height) * 600 : 0);
        return this.$t("Epochs.picker.range", {
          start: formatEpochDate(s),
          end: formatEpochDate(t),
        });
      };
      // In its last hours the current epoch stops selling, so no buyer
      // gets hashes with too little time to redeem them.
      const closed = !!index.sales_closed;
      const now = {
        key: "now",
        value: null,
        label: this.$t("Epochs.picker.now", { epoch: index.epoch }),
        range: range(index.epoch, this.currentStart, index.ends_at),
        left: closed
          ? this.$t("Epochs.picker.closed")
          : fmtLeft(usePriceStore().hashuStock[this.mintUrl]?.availableTih),
        disable: closed,
      };
      const future = buyableEpochs(index).map((e: HashuEpochRow) => ({
        key: String(e.epoch),
        value: e.epoch,
        label: this.$t("Epochs.epoch", { epoch: e.epoch }),
        range: range(e.epoch, e.starts_at),
        left: fmtLeft(e.free_tih ?? 0),
      }));
      return [now, ...future];
    },
    selectedDate(): string {
      const row = this.index?.epochs.find((e) => e.epoch === this.modelValue);
      return formatEpochDate(row?.starts_at);
    },
    /** Shown before paying: when the hashes picked can be redeemed. */
    note(): string {
      const index = this.index;
      if (!index) return "";
      if (this.modelValue !== null) {
        // Its end: the next epoch's start, else its 2,016 blocks later.
        const row = index.epochs.find((e) => e.epoch === this.modelValue);
        const end =
          epochStartsAt(index, this.modelValue + 1) ??
          (row
            ? row.starts_at + (row.end_height - row.start_height) * 600
            : undefined);
        return end
          ? this.$t("Epochs.picker.future_range", {
              date: this.selectedDate,
              end: formatEpochWhen(end),
            })
          : this.$t("Epochs.picker.future_note", { date: this.selectedDate });
      }
      if (index.sales_closed) {
        return this.$t("Epochs.picker.reopen", {
          date: formatEpochWhen(index.ends_at),
        });
      }
      return this.$t("Epochs.picker.redeem_by", {
        date: formatEpochWhen(index.ends_at),
      });
    },
    /** The first future epoch on sale, when the current one has closed. */
    fallbackEpoch(): number | null {
      const index = this.index;
      if (!index?.sales_closed) return null;
      return buyableEpochs(index)[0]?.epoch ?? null;
    },
  },
  methods: {
    onSelect(key: string) {
      const opt = this.options.find((o) => o.key === key);
      this.$emit("update:modelValue", opt ? opt.value : null);
    },
  },
  watch: {
    // The current epoch closed: buy the next one instead.
    fallbackEpoch: {
      immediate: true,
      handler(epoch: number | null) {
        if (epoch !== null && this.modelValue === null) {
          this.$emit("update:modelValue", epoch);
        }
      },
    },
    mintUrl: {
      immediate: true,
      handler(url: string, previous?: string) {
        // Another mint's epochs don't apply here. On first show the
        // parent's choice stands (e.g. the epoch picked on a mine's card).
        if (previous !== undefined) this.$emit("update:modelValue", null);
        if (url) useEpochsStore().refresh(url);
      },
    },
  },
});
</script>
<style scoped>
.epoch-picker-sub {
  opacity: 0.75;
  line-height: 1.1;
}
.epoch-picker :deep(.q-field__control),
.epoch-picker :deep(.q-field__control:before) {
  border-radius: 16px;
}
.epoch-picker :deep(.q-field__native) {
  min-height: 44px;
}
</style>
