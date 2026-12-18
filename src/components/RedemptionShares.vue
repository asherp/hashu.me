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
    <!-- Luckiest share; the chip says what it means and how often one
         turns up. -->
    <div v-if="bestDiff" class="row no-wrap items-center">
      <div class="text-grey-5 col">
        {{ $t("RedemptionShares.best") }}
      </div>
      <div data-testid="redemption-shares-best">{{ bestWork }}</div>
      <HelpChip :text="bestHelp" data-testid="redemption-shares-best-help" />
    </div>
    <!-- Audit: passed or failed; the chip says why. -->
    <div
      v-if="auditText"
      class="row no-wrap items-center"
      data-testid="redemption-shares-audit"
    >
      <div class="text-grey-5 col">{{ $t("RedemptionShares.audit") }}</div>
      <div
        class="text-weight-medium"
        :class="statusClass"
        data-testid="redemption-shares-audit-result"
      >
        {{ auditText }}
      </div>
      <HelpChip
        v-if="statusText"
        :text="statusText"
        data-testid="redemption-shares-status"
      />
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { mapActions, mapState } from "pinia";
import {
  useRedemptionSharesStore,
  type ShareRecord,
  type ShareRow,
} from "src/stores/redemptionShares";
import { difficultyOf, difficultyTih, workTih } from "src/js/share-proofs";
import {
  DEFAULT_DISPLAY_UNIT,
  formatTihApprox,
  isDisplayUnit,
} from "src/js/hashu";
import { useSettingsStore } from "src/stores/settings";
import { HASHES_PER_TIH } from "src/js/hashu";
import {
  formatDuration,
  formatHashrate,
  hashingMs,
  type PauseSpan,
} from "src/js/hashu-redeem";
import HelpChip from "src/components/HelpChip.vue";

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
  components: { HelpChip },
  mixins: [windowMixin],
  props: {
    /** The redemption's progress URL; shares are fetched next to it. */
    progressUrl: { type: String, required: true },
    /** Delivered TiH as the mine last reported; a rise triggers a sync. */
    deliveredTih: { type: Number, default: 0 },
    /** When the redemption opened and its pauses, Unix ms, as the mine
     * reports them; null on mines that don't. */
    openedMs: { type: Number as PropType<number | null>, default: null },
    pauses: { type: Array as PropType<PauseSpan[] | null>, default: null },
  },
  data() {
    return { lastSync: 0, bestRow: null as ShareRow | null };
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
    /** The redemption's average speed up to its luckiest share, H/s:
     * hashes delivered by then over its hashing time by then (pauses
     * left out). 0 when the mine didn't report what that takes. */
    bestRateHs(): number {
      const row = this.bestRow;
      if (this.openedMs == null || !this.pauses || !row) return 0;
      const at = row.credited_ms;
      const filled = row.filled_tih;
      if (at == null || filled == null || !(filled > 0)) return 0;
      const ms = hashingMs(this.openedMs, this.pauses, at);
      return ms > 0 ? (filled * HASHES_PER_TIH * 1000) / ms : 0;
    },
    /** What the luckiest share means and, from real shares, how often one
     * that lucky turns up at the redemption's speed then. */
    bestHelp(): string {
      const rate = this.bestRateHs;
      if (!(rate > 0)) return this.$t("RedemptionShares.best_help");
      const settings = useSettingsStore();
      const secs = (difficultyTih(this.bestDiff) * HASHES_PER_TIH) / rate;
      return this.$t("RedemptionShares.best_help_every", {
        rate: formatHashrate(
          rate,
          settings.hashuRateUnit,
          navigator.language,
          settings.hashuAutoScaleSpeed
        ),
        time: formatDuration(secs),
      });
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
    "record.bestHash": {
      handler() {
        this.loadBest();
      },
    },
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
    ...mapActions(useRedemptionSharesStore, ["load", "sync", "bestShare"]),
    /** Reads the luckiest share's row (its time and the total then). */
    async loadBest() {
      const want = this.record?.bestHash;
      if (!want) return;
      try {
        const row = (await this.bestShare(this.progressUrl)) ?? null;
        if (this.record?.bestHash === want) this.bestRow = row;
      } catch {
        // No storage: the chip says what the value means only.
      }
    },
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
