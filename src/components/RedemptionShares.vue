<template>
  <div
    v-if="record && record.status !== 'unavailable'"
    class="redeem-details text-body2"
    data-testid="redemption-shares"
  >
    <div class="row no-wrap items-center">
      <div class="text-grey-5 col">
        {{ $t("RedemptionShares.title") }}
      </div>
      <div class="text-weight-medium" data-testid="redemption-shares-count">
        {{ countText }}
      </div>
    </div>
    <div v-if="(record.badCount ?? 0) > 0" class="row no-wrap">
      <div class="text-grey-5 q-mr-md">
        {{ $t("RedemptionShares.below_target") }}
      </div>
      <div
        class="col text-right ellipsis"
        data-testid="redemption-shares-below-target"
      >
        {{ record.badCount!.toLocaleString() }}
      </div>
    </div>
    <div v-if="bestDiff" class="row no-wrap items-start">
      <div class="text-grey-5 q-mr-md">
        {{ $t("RedemptionShares.best") }}
      </div>
      <div class="col text-right" data-testid="redemption-shares-best">
        {{ bestWork }}
        <div
          class="text-caption text-grey-6"
          data-testid="redemption-shares-best-caption"
        >
          {{ bestCaption }}
        </div>
      </div>
    </div>
    <!-- Audit: passed or failed; tap for what was checked. -->
    <div
      v-if="auditText"
      class="row no-wrap items-center cursor-pointer"
      role="button"
      tabindex="0"
      :aria-expanded="auditOpen"
      data-testid="redemption-shares-audit"
      @click="auditOpen = !auditOpen"
      @keydown.enter.prevent="auditOpen = !auditOpen"
    >
      <div class="text-grey-5 col">{{ $t("RedemptionShares.audit") }}</div>
      <div
        class="text-weight-medium"
        :class="statusClass"
        data-testid="redemption-shares-audit-result"
      >
        {{ auditText }}
      </div>
      <q-icon
        v-if="statusText"
        :name="auditOpen ? 'expand_less' : 'expand_more'"
        size="18px"
        class="q-ml-xs text-grey-5"
      />
    </div>
    <div
      v-if="auditOpen && statusText"
      class="row no-wrap items-start q-mt-xs"
      :class="statusClass"
      data-testid="redemption-shares-status"
    >
      <q-icon :name="statusIcon" size="18px" class="q-mr-xs q-mt-xs" />
      <div class="col">{{ statusText }}</div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapActions, mapState } from "pinia";
import {
  useRedemptionSharesStore,
  type ShareRecord,
} from "src/stores/redemptionShares";
import { difficultyOf, difficultyTih, workTih } from "src/js/share-proofs";
import {
  DEFAULT_DISPLAY_UNIT,
  formatTihApprox,
  isDisplayUnit,
} from "src/js/hashu";
import { useSettingsStore } from "src/stores/settings";
import { HASHES_PER_TIH } from "src/js/hashu";
import { formatDuration } from "src/js/hashu-redeem";

/** Least time between two syncs started by progress updates. */
export const SYNC_EVERY_MS = 5000;

const SI = ["", "k", "M", "G", "T", "P", "E"];

/** "12.3 G" style difficulty. */
export function formatDifficulty(d: number): string {
  if (!Number.isFinite(d) || d <= 0) return "";
  let i = 0;
  while (d >= 1000 && i < SI.length - 1) {
    d /= 1000;
    i++;
  }
  const s = d >= 100 ? d.toFixed(0) : d >= 10 ? d.toFixed(1) : d.toFixed(2);
  return SI[i] ? `${s} ${SI[i]}` : s;
}

export default defineComponent({
  name: "RedemptionShares",
  mixins: [windowMixin],
  props: {
    /** The redemption's progress URL; shares are fetched next to it. */
    progressUrl: { type: String, required: true },
    /** Delivered TiH as the mine last reported; a rise triggers a sync. */
    deliveredTih: { type: Number, default: 0 },
    /** Hashes per second the redemption is getting now; 0 when unknown
     * (paused, finished, or not reported). */
    rateHs: { type: Number, default: 0 },
  },
  data() {
    return { lastSync: 0, auditOpen: false };
  },
  computed: {
    ...mapState(useRedemptionSharesStore, ["records", "streams"]),
    live(): boolean {
      return this.streams[this.progressUrl] === "live";
    },
    record(): ShareRecord | undefined {
      return this.records[this.progressUrl];
    },
    countText(): string {
      const r = this.record!;
      const held = r.held.toLocaleString();
      return r.mineLeafCount > r.held
        ? this.$t("RedemptionShares.count_of", {
            held,
            total: r.mineLeafCount.toLocaleString(),
          })
        : held;
    },
    workText(): string {
      return `≈ ${(this as any).formatCurrency(
        workTih(BigInt(this.record!.workHashes)),
        "tih"
      )}`;
    },
    bestDiff(): number {
      const h = this.record?.bestHash;
      return h ? difficultyOf(BigInt("0x" + h)) : 0;
    },
    /** How often a share this hard turns up at the current speed: its
     * expected work over the hashrate. Without a speed, says what the
     * number means instead. */
    bestCaption(): string {
      if (this.rateHs > 0) {
        const secs =
          (difficultyTih(this.bestDiff) * HASHES_PER_TIH) / this.rateHs;
        return this.$t("RedemptionShares.best_every", {
          // Keep "3 min" on one line.
          time: formatDuration(secs).replace(/ /g, "\u00a0"),
        });
      }
      return this.$t("RedemptionShares.best_caption");
    },
    /** The hardest share as the work it takes on average to find one
     * that hard, in the wallet's hash unit; with auto scale on, scaled to
     * fit this amount (not the balance). */
    bestWork(): string {
      const settings = useSettingsStore();
      const unit = settings.hashuDisplayUnit;
      return `≈ ${formatTihApprox(
        difficultyTih(this.bestDiff),
        navigator.language,
        isDisplayUnit(unit) ? unit : DEFAULT_DISPLAY_UNIT,
        settings.hashuAutoScaleUnit
      )}`;
    },
    statusText(): string {
      const r = this.record!;
      switch (r.status) {
        case "verified":
          return this.$t("RedemptionShares.status.verified", {
            work: this.workText,
          });
        case "mismatch":
          return this.$t("RedemptionShares.status.mismatch");
        case "bad_share":
          return this.$t("RedemptionShares.status.bad_share", {
            seq: r.badSeq,
          });
        case "empty":
          return this.live ? "" : this.$t("RedemptionShares.status.empty");
        default:
          return this.live ? "" : this.$t("RedemptionShares.status.syncing");
      }
    },
    /** The audit's result: Passed, Failed, None yet or Checking. */
    auditText(): string {
      const s = this.record!.status;
      if (s === "verified") return this.$t("RedemptionShares.passed");
      if (s === "mismatch" || s === "bad_share")
        return this.$t("RedemptionShares.failed");
      if (s === "empty") return this.$t("RedemptionShares.none_yet");
      return this.$t("RedemptionShares.checking");
    },
    statusIcon(): string {
      const s = this.record!.status;
      return s === "verified"
        ? "verified"
        : s === "mismatch" || s === "bad_share"
        ? "error_outline"
        : "sync";
    },
    statusClass(): string {
      const s = this.record!.status;
      return s === "verified"
        ? "text-positive"
        : s === "mismatch" || s === "bad_share"
        ? "text-negative"
        : "text-grey-5";
    },
  },
  watch: {
    deliveredTih(now: number, before: number) {
      // While the mine streams shares, they're already here.
      if (
        now > before &&
        !this.live &&
        Date.now() - this.lastSync >= SYNC_EVERY_MS
      ) {
        this.refresh();
      }
    },
  },
  async mounted() {
    // Without IndexedDB (some private windows) there is nothing to keep:
    // the section stays hidden.
    try {
      await this.load(this.progressUrl);
    } catch {
      return;
    }
    this.refresh();
  },
  methods: {
    ...mapActions(useRedemptionSharesStore, ["load", "sync"]),
    async refresh() {
      this.lastSync = Date.now();
      try {
        await this.sync(this.progressUrl);
      } catch {
        // Storage failed; the next progress update tries again.
      }
    },
  },
});
</script>
