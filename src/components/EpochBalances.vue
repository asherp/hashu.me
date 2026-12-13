<template>
  <div
    v-if="show"
    class="epoch-balances"
    :class="embedded ? 'epoch-balances--embedded' : 'q-mt-md'"
    data-testid="epoch-balances"
  >
    <div v-for="row in rows" :key="`${row.status}:${row.epoch}`">
      <div
        class="epoch-row row items-center no-wrap q-px-md q-py-xs"
        :class="[
          `epoch-row--${row.status}`,
          {
            'epoch-row--selectable': selectable(row),
            'epoch-row--selected': isSelected(row),
          },
        ]"
        :data-testid="`epoch-row-${row.status}`"
        :data-epoch="row.epoch ?? 'perpetual'"
        :data-selected="isSelected(row) ? 'true' : undefined"
        :role="selectable(row) ? 'button' : undefined"
        :aria-pressed="selectable(row) ? isSelected(row) : undefined"
        :tabindex="selectable(row) ? 0 : undefined"
        @click="pick(row)"
        @keydown.enter="pick(row)"
      >
        <HashuLogoIcon
          v-if="row.status === 'current'"
          :size="18"
          class="q-mr-sm text-grey-6"
        />
        <q-icon
          v-else
          :name="icon(row.status)"
          size="xs"
          class="q-mr-sm"
          :color="row.status === 'expired' ? 'warning' : 'grey-6'"
        />
        <div class="col text-left">
          <div class="text-weight-medium row items-center epoch-head">
            <span class="epoch-title q-mr-sm">{{ title(row) }}</span>
            <!-- hashu.me: hashes held in this epoch, whole TiH as bits, highest first -->
            <span
              v-if="pixels(row).length"
              class="epoch-pixels"
              data-testid="epoch-pixels"
              :data-tih="row.amount"
            >
              <span
                v-for="(bit, i) in pixels(row)"
                :key="i"
                class="epoch-pixel"
                :class="{ 'epoch-pixel--on': bit }"
              />
              <q-tooltip>{{
                $t("Epochs.pixels", {
                  amount: amount(row.amount),
                  tih: Math.floor(row.amount).toLocaleString(),
                })
              }}</q-tooltip>
            </span>
          </div>
          <div class="text-caption text-grey-6">{{ subtitle(row) }}</div>
        </div>
        <div class="text-right q-ml-sm">
          <div class="text-weight-bold">{{ amount(row.amount) }}</div>
        </div>
      </div>
      <!-- An expired epoch's actions: real buttons, centered under it (as a
         Hashpool day's are). Hidden while auto-claim is on, unless its
         automatic run failed. -->
      <div
        v-if="showClaim(row) || showConvert(row)"
        class="row justify-center no-wrap q-gutter-x-sm q-mt-xs q-mb-xs"
        :data-testid="`epoch-actions-${row.epoch}`"
      >
        <q-btn
          v-if="showClaim(row)"
          outline
          rounded
          dense
          no-caps
          size="sm"
          color="primary"
          class="q-px-sm"
          :loading="claiming === row.epoch"
          :disable="busy"
          :label="$t('Epochs.claim.action')"
          :data-testid="`epoch-claim-${row.epoch}`"
          @click="claim(row)"
        />
        <q-btn
          v-if="showConvert(row)"
          outline
          rounded
          dense
          no-caps
          size="sm"
          color="primary"
          class="q-px-sm"
          :loading="converting === row.epoch"
          :disable="busy"
          :label="$t('Epochs.convert.action')"
          :data-testid="`epoch-convert-${row.epoch}`"
          @click="convert(row)"
        />
      </div>
    </div>
    <!-- What happens to expired epochs: app-wide (every mine), the same
         setting on every mine card -->
    <q-item
      v-if="embedded"
      dense
      class="q-px-md q-py-xs"
      data-testid="epoch-expired-mode"
    >
      <q-item-section class="text-left">
        <q-item-label>{{ $t("Epochs.mode.label") }}</q-item-label>
      </q-item-section>
      <q-item-section side>
        <q-select
          v-model="hashuExpiredMode"
          :options="modeOptions"
          emit-value
          map-options
          dense
          borderless
          options-dense
          color="primary"
          class="epoch-mode-select"
          data-testid="epoch-expired-mode-select"
        />
      </q-item-section>
    </q-item>
  </div>
</template>
<script lang="ts">
import { defineComponent } from "vue";
import { mapWritableState } from "pinia";
import { useEpochsStore } from "src/stores/epochs";
import { useUiStore } from "src/stores/ui";
import { useSettingsStore } from "src/stores/settings";
import { useMintsStore } from "src/stores/mints";
import { formatTih, UNIT_TIH } from "src/js/hashu";
import {
  tihPixels,
  formatEpochDate,
  epochCountdown,
  sealedEpoch,
  canClaim,
  canConvert,
  expectedShare,
  claimAmount,
  fullValue,
  hostOf,
  type EpochBalanceRow,
  type EpochStatus,
} from "src/js/hashu-epochs";
import { notifyApiError, notifySuccess } from "src/js/notify";
import HashuLogoIcon from "src/components/icons/HashuLogoIcon.vue";

export default defineComponent({
  name: "EpochBalances",
  components: { HashuLogoIcon },
  props: {
    mintUrl: { type: String, required: true },
    /** Inside a mint card: no frame, and shown even when every voucher
     * is in the current epoch (the card was opened to see this). */
    embedded: { type: Boolean, default: false },
  },
  data() {
    return {
      converting: null as number | null,
      claiming: null as number | null,
      timer: null as ReturnType<typeof setInterval> | null,
    };
  },
  computed: {
    ...mapWritableState(useSettingsStore, ["hashuExpiredMode"]),
    modeOptions(): { label: string; value: string }[] {
      return ["later", "ehash", "roll"].map((value) => ({
        value,
        label: this.$t(`Epochs.mode.option.${value}`),
      }));
    },
    busy(): boolean {
      return this.claiming !== null || this.converting !== null;
    },
    index() {
      return useEpochsStore().index(this.mintUrl);
    },
    /** Held epochs, plus future epochs on sale (to pick and buy). */
    rows(): EpochBalanceRow[] {
      return useEpochsStore().rows(this.mintUrl);
    },
    /** The future epoch picked on this mine, if any. */
    selectedEpoch(): number | null {
      return useEpochsStore().selectedRow(this.mintUrl)?.epoch ?? null;
    },
    show(): boolean {
      if (!this.index) return false;
      if (this.embedded) return true;
      // Nothing to explain when everything is in the current epoch.
      return this.rows.some((r) => r.status !== "current");
    },
  },
  watch: {
    mintUrl: {
      immediate: true,
      handler(url: string) {
        if (url) useEpochsStore().refresh(url);
      },
    },
  },
  mounted() {
    const store = useEpochsStore();
    store.resumePending();
    this.timer = setInterval(() => store.tick(), 60_000);
  },
  beforeUnmount() {
    if (this.timer) clearInterval(this.timer);
  },
  methods: {
    /** Future rows pick that epoch; the current row goes back to now. */
    selectable(row: EpochBalanceRow): boolean {
      return (
        row.epoch !== null &&
        (row.status === "future" ||
          (row.status === "current" && !!this.selectedEpoch))
      );
    },
    isSelected(row: EpochBalanceRow): boolean {
      return row.status === "future" && row.epoch === this.selectedEpoch;
    },
    /**
     * Tap a future epoch to work in it: the wallet's balance, Send and
     * Receive then use that epoch on this mine. Tap it again, or the
     * current epoch, to go back to now.
     */
    async pick(row: EpochBalanceRow) {
      if (!this.selectable(row)) return;
      const store = useEpochsStore();
      if (row.status !== "future" || this.isSelected(row)) {
        store.select(this.mintUrl, null);
        return;
      }
      const mints = useMintsStore();
      if (mints.activeMintUrl !== this.mintUrl) {
        await mints.activateMintUrl(this.mintUrl);
        if (mints.activeMintUrl !== this.mintUrl) return;
      }
      mints.activeUnit = UNIT_TIH;
      store.select(this.mintUrl, row.epoch);
    },
    /** Bits of the TiH held in a row's epoch; none while balances are
     * hidden. */
    pixels(row: EpochBalanceRow): number[] {
      return useUiStore().hideBalance ? [] : tihPixels(row.amount);
    },
    amount(tih: number): string {
      if (useUiStore().hideBalance) return "****";
      return formatTih(tih, navigator.language, useSettingsStore().hashuUnit);
    },
    icon(status: EpochStatus): string {
      return {
        current: "",
        future: "schedule",
        expired: "history",
        perpetual: "all_inclusive",
      }[status];
    },
    title(row: EpochBalanceRow): string {
      if (row.status === "perpetual") return this.$t("Epochs.perpetual");
      return this.$t("Epochs.epoch", { epoch: row.epoch });
    },
    subtitle(row: EpochBalanceRow): string {
      const date = formatEpochDate(row.at);
      switch (row.status) {
        case "current": {
          // Same countdown as future rows: date a day or more out,
          // then hours, then minutes.
          const when = this.startsIn(row);
          if (!when) return this.$t("Epochs.status.current", { date });
          return this.$t("Epochs.status.current_soon", { when });
        }
        case "future": {
          // Nothing held yet: on sale, picked to buy it.
          const key = row.amount > 0 ? "future" : "on_sale";
          const when = this.startsIn(row);
          if (!when) return this.$t(`Epochs.status.${key}`, { date });
          return this.$t(`Epochs.status.${key}_soon`, { when });
        }
        case "expired": {
          // Refreshed by the wallet on its own (Auto roll forward 1:1).
          if (this.convertible(row) && this.auto(row, "roll")) {
            return this.$t("Epochs.status.refreshing");
          }
          const sealed = this.sealedOf(row);
          if (!sealed) return this.$t("Epochs.status.expired");
          const pool = hostOf(sealed.pool.mint);
          // Refreshed through its ehash (Auto roll forward 1:1).
          if (this.claimable(row) && this.auto(row, "roll")) {
            return this.$t("Epochs.status.refreshing_ehash", { pool });
          }
          if (sealed.sealed.rolling) {
            return this.$t("Epochs.status.used_up", { pool });
          }
          if (sealed.sealed.rolls_forward) {
            return this.$t("Epochs.status.released");
          }
          if (!sealed.sealed.settled) {
            return this.$t("Epochs.status.mining", { pool });
          }
          // Claimed by the wallet on its own (Auto-claim ehash).
          const auto = this.auto(row, "ehash") ? "_auto" : "";
          const share = expectedShare(sealed.sealed, row.amount);
          const ehash = Object.values(share).reduce((a, b) => a + b, 0);
          if (!fullValue(sealed.sealed)) {
            return this.$t(`Epochs.status.claimable${auto}`, {
              pool,
              ehash: ehash.toLocaleString(),
            });
          }
          const rest = row.amount - claimAmount(sealed.sealed, row.amount);
          // Released by the mine: only part of it was mined.
          const kind = sealed.sealed.released ? "released_claim" : "claimable";
          if (rest <= 0) {
            return this.$t(`Epochs.status.${kind}_full${auto}`, {
              pool,
              ehash: ehash.toLocaleString(),
            });
          }
          return this.$t(`Epochs.status.${kind}_part${auto}`, {
            pool,
            ehash: ehash.toLocaleString(),
            rest: this.amount(rest),
          });
        }
        default:
          return this.$t("Epochs.status.perpetual");
      }
    },
    /** "in 5 hours" / "in 40 min" when a future epoch starts (or the
     * current one ends) within a day; "" when it is further off (the
     * caption shows its date). */
    startsIn(row: EpochBalanceRow): string {
      if (!row.at) return "";
      const now = useEpochsStore().clock / 1000;
      const c = epochCountdown(row.at, now);
      if (c.unit === "date") return "";
      if (c.unit === "minutes") {
        return this.$t("Epochs.when.minutes", { n: c.n });
      }
      return c.n === 1
        ? this.$t("Epochs.when.hour")
        : this.$t("Epochs.when.hours", { n: c.n });
    },
    sealedOf(row: EpochBalanceRow) {
      return sealedEpoch(this.index, row.epoch);
    },
    /** A sealed epoch with ehash to claim now. */
    claimable(row: EpochBalanceRow): boolean {
      const s = this.sealedOf(row)?.sealed;
      return !!s && canClaim(s);
    },
    /** An expired row that converts 1:1 (see canConvert). */
    convertible(row: EpochBalanceRow): boolean {
      return canConvert(this.sealedOf(row)?.sealed);
    },
    /** Refreshable to the current epoch: 1:1, or through its ehash
     * (claimed, then swapped back at this mine). */
    refreshable(row: EpochBalanceRow): boolean {
      return this.convertible(row) || this.claimable(row);
    },
    /** Did this epoch's automatic run fail? Its button shows again. */
    failed(row: EpochBalanceRow): boolean {
      return useEpochsStore().autoClaimFailedFor(this.mintUrl, row.epoch);
    },
    /** Is the wallet settling this row on its own in `mode` (not failed)? */
    auto(row: EpochBalanceRow, mode: "ehash" | "roll"): boolean {
      return this.hashuExpiredMode === mode && !this.failed(row);
    },
    /** Claim ehash: hidden while the wallet claims on its own. */
    showClaim(row: EpochBalanceRow): boolean {
      if (row.status !== "expired" || !this.claimable(row)) return false;
      return !this.auto(row, "ehash") && !this.auto(row, "roll");
    },
    /** Refresh to current epoch: hidden while the wallet rolls forward on
     * its own. */
    showConvert(row: EpochBalanceRow): boolean {
      if (row.status !== "expired" || !this.refreshable(row)) return false;
      return !this.auto(row, "roll");
    },
    async claim(row: EpochBalanceRow) {
      if (row.epoch === null) return;
      const store = useEpochsStore();
      const proofs = store.sealedProofs(this.mintUrl, row.epoch);
      if (!proofs.length) return;
      this.claiming = row.epoch;
      try {
        const got = await store.claim(this.mintUrl, proofs, row.epoch);
        const ehash = Object.values(got).reduce((a, b) => a + b, 0);
        notifySuccess(
          this.$t("Epochs.claim.done", {
            ehash: ehash.toLocaleString(),
            epoch: row.epoch,
          })
        );
      } catch (e) {
        notifyApiError(e, this.$t("Epochs.claim.failed"));
      } finally {
        this.claiming = null;
      }
    },
    /** Refresh to current epoch: 1:1, or claim ehash and swap it back. */
    async convert(row: EpochBalanceRow) {
      if (row.epoch === null) return;
      this.converting = row.epoch;
      try {
        const res = await useEpochsStore().refreshExpired(
          this.mintUrl,
          row.epoch
        );
        if (!res) return;
        // Say so when it landed past the current epoch (sold out).
        const next = res.current != null && res.to > res.current;
        notifySuccess(
          this.$t(next ? "Epochs.convert.done_next" : "Epochs.convert.done", {
            amount: this.amount(res.amount),
            epoch: res.to,
            current: res.current,
          })
        );
      } catch (e) {
        notifyApiError(e, this.$t("Epochs.convert.failed"));
      } finally {
        this.converting = null;
      }
    },
  },
});
</script>
<style scoped>
.epoch-balances {
  max-width: 420px;
  width: calc(100% - 32px);
  margin-left: auto;
  margin-right: auto;
  border-radius: 12px;
  border: 1px solid rgba(128, 128, 128, 0.25);
  padding: 6px 0;
}
.epoch-balances--embedded {
  max-width: none;
  width: 100%;
  border: none;
  border-top: 1px solid rgba(128, 128, 128, 0.2);
  border-radius: 0;
}
.epoch-title {
  white-space: nowrap;
}
.epoch-head {
  row-gap: 2px;
}
.epoch-pixels {
  display: inline-flex;
  gap: 2px;
  cursor: default;
}
.epoch-pixel {
  width: 5px;
  height: 5px;
  border-radius: 1px;
  border: 1px solid rgba(128, 128, 128, 0.55);
}
.epoch-pixel--on {
  background: var(--q-primary);
  border-color: var(--q-primary);
}
.epoch-mode-select {
  min-width: 140px;
}
.epoch-row--future {
  opacity: 0.8;
}
.epoch-row--selectable {
  cursor: pointer;
  border-radius: 8px;
}
.epoch-row--selected {
  opacity: 1;
  background: rgba(247, 147, 26, 0.12);
  box-shadow: inset 0 0 0 1px var(--q-primary);
}
</style>
