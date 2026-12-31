<template>
  <!-- hashu.me: open redemptions with live progress and share bars, on
       the Redemptions list and (dense) inside a mine's or pool's card. A
       tap opens the Redeem to pool sheet. -->
  <q-list
    v-if="entries.length"
    class="text-left"
    data-testid="active-redemptions"
  >
    <q-item-label
      v-if="header"
      header
      :class="dense ? 'q-px-sm q-pb-none' : 'q-px-md q-pb-xs'"
    >
      {{ header }}
    </q-item-label>
    <q-item
      v-for="r in entries"
      :key="r.quote"
      clickable
      v-ripple
      :class="dense ? 'q-px-sm q-py-sm' : 'q-px-md q-py-md'"
      data-testid="redemption-active"
      @click="open(r)"
    >
      <q-item-section
        v-if="!dense"
        avatar
        class="q-pr-md"
        style="min-width: 40px"
      >
        <q-avatar size="32px">
          <PickaxeIcon class="redemption-icon" />
        </q-avatar>
      </q-item-section>
      <q-item-section>
        <q-item-label class="row items-center justify-between no-wrap">
          <div class="col ellipsis text-weight-medium">
            {{ workerOf(r) || poolLabel(poolOf(r)) }}
          </div>
          <div class="text-weight-bold text-grey-6 q-ml-sm">
            {{ formatCurrency(r.amountTih, "tih") }}
          </div>
        </q-item-label>
        <q-item-label caption class="ellipsis text-grey-6">
          {{ caption(r) }}
        </q-item-label>
        <ShareTransferBar
          v-if="progress[r.quote]"
          class="q-mt-sm"
          :amount-tih="progress[r.quote].amount_tih"
          :filled-tih="progress[r.quote].filled_tih"
          :paused="!!pausedBy(r)"
          :height="14"
          :progress-url="liveUrl(r)"
          :mine-j-per-th="mineJPerTh(r)"
          :delivered-j-per-th="deliveredJPerTh(progress[r.quote])"
        />
        <q-item-label
          caption
          class="q-mt-xs text-grey-6"
          data-testid="redemption-progress"
        >
          <q-badge
            v-if="pausedBy(r)"
            outline
            color="warning"
            class="q-mr-xs"
            data-testid="redemption-paused"
            :label="$t(`RedemptionsTable.paused_${pausedBy(r)}`)"
          />
          <q-badge
            v-else-if="waitingForRig(r) && !startsIn(r)"
            outline
            color="warning"
            class="q-mr-xs"
            data-testid="redemption-rig-wait"
            :label="$t('RedemptionsTable.rig_wait')"
          />
          {{ progressText(r) }}
        </q-item-label>
      </q-item-section>
      <q-item-section side>
        <q-icon name="chevron_right" color="grey-6" />
      </q-item-section>
    </q-item>
  </q-list>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { mapActions, mapWritableState } from "pinia";
import axios from "axios";
import { formatDistanceToNow, parseISO } from "date-fns";
import { Pickaxe as PickaxeIcon } from "lucide-vue-next";
import { useWalletStore } from "src/stores/wallet";
import ShareTransferBar from "src/components/ShareTransferBar.vue";
import { useUiStore } from "src/stores/ui";
import { usePriceStore } from "src/stores/price";
import { isEnergyDisplayUnit } from "src/js/hashu";
import { deliveredJPerTh, deliveredParts } from "src/js/energy";
import { useSettingsStore } from "src/stores/settings";
import { rememberBackup, rememberPoolTih } from "src/stores/walletHashrate";
import {
  redemptionId,
  redemptionUrl,
  poolLabel,
  servingBackup,
  secondsLeft,
  formatDuration,
  formatStartIn,
  type RedemptionEntry,
  type RedemptionProgress,
} from "src/js/hashu-redeem";

const POLL_MS = 10000;

export default defineComponent({
  name: "ActiveRedemptions",
  components: { PickaxeIcon, ShareTransferBar },
  mixins: [windowMixin],
  props: {
    /** Open redemptions to follow, newest first. */
    entries: {
      type: Array as PropType<RedemptionEntry[]>,
      required: true,
    },
    /** Section label above the rows, or none. */
    header: { type: String, default: "" },
    /** Inside a card: no pickaxe column, tighter padding. */
    dense: { type: Boolean, default: false },
    /** Leave out what the card around it already says: "mine" or
     * "pool". */
    omit: { type: String as PropType<"" | "mine" | "pool">, default: "" },
  },
  data() {
    return {
      progress: {} as Record<string, RedemptionProgress>,
      unavailable: {} as Record<string, boolean>,
      urls: {} as Record<string, string>,
      timer: null as ReturnType<typeof setInterval> | null,
    };
  },
  computed: {
    ...mapWritableState(useUiStore, [
      "showRedeemPoolDialog",
      "redeemPoolQuote",
    ]),
  },
  mounted() {
    this.poll();
    this.timer = setInterval(() => this.poll(), POLL_MS);
  },
  beforeUnmount() {
    if (this.timer) clearInterval(this.timer);
  },
  methods: {
    ...mapActions(useWalletStore, ["checkOutgoingInvoice"]),
    poolLabel,
    /** "pool · mine", less what the card already shows. */
    caption(r: RedemptionEntry): string {
      const pool = poolLabel(this.poolOf(r));
      const mine = this.mintHost(r.mint);
      if (this.omit === "mine") return pool;
      if (this.omit === "pool") return mine;
      return `${pool} · ${mine}`;
    },
    mintHost(url: string): string {
      try {
        return new URL(url).host;
      } catch {
        return url;
      }
    },
    /** The pool and worker the mint says it's using now (a backup while
     * the rigs are on one; they change if the redeemer changes pools),
     * else the original request's. */
    poolOf(r: RedemptionEntry): string {
      const p = this.progress[r.quote];
      return servingBackup(p)?.pool_url || p?.pool_url || r.poolUrl;
    },
    workerOf(r: RedemptionEntry): string {
      const p = this.progress[r.quote];
      return servingBackup(p)?.worker_name || p?.worker_name || r.workerName;
    },
    /** "redeemer" or "operator" while paused, else "". */
    pausedBy(r: RedemptionEntry): string {
      const by = this.progress[r.quote]?.paused_by;
      return by === "operator" || by === "redeemer" ? by : "";
    },
    /** Open with no rig on it: every rig is busy with earlier orders. */
    waitingForRig(r: RedemptionEntry): boolean {
      return this.progress[r.quote]?.waiting_for_rig === true;
    },
    /** "Starts in about 3 min" while it waits in line for a rig and the
     * mine says when one should free up; else "". */
    startsIn(r: RedemptionEntry): string {
      const p = this.progress[r.quote];
      if (!this.waitingForRig(r) || this.pausedBy(r) || p?.start_in_s == null) {
        return "";
      }
      return this.$t("RedemptionsTable.starts_in", {
        time: formatStartIn(p.start_in_s),
      }) as string;
    },
    progressText(r: RedemptionEntry): string {
      const started = this.$t("RedemptionsTable.started", {
        date: formatDistanceToNow(parseISO(r.date), { addSuffix: true }),
      });
      if (this.unavailable[r.quote]) {
        return `${this.$t("RedemptionsTable.no_progress")} · ${started}`;
      }
      const p = this.progress[r.quote];
      // Waiting in line: only when it starts (or the badge alone when
      // the mine doesn't say).
      if (this.waitingForRig(r) && !this.pausedBy(r)) return this.startsIn(r);
      if (!p || !(p.filled_tih > 0)) {
        return `${this.$t("RedemptionsTable.waiting")} · ${started}`;
      }
      // With energy units: see deliveredParts (src/js/energy.ts).
      const parts = deliveredParts(
        (tih) => this.formatCurrency(tih, "tih"),
        p.filled_tih,
        p.amount_tih,
        isEnergyDisplayUnit(useSettingsStore().hashuUnit),
        this.mineJPerTh(r),
        this.deliveredJPerTh(p)
      );
      let t = (
        parts.amount === null
          ? this.$t("RedemptionsTable.progress_only", { filled: parts.filled })
          : this.$t("RedemptionsTable.progress", parts)
      ) as string;
      const left = this.pausedBy(r) ? null : secondsLeft(p);
      if (left != null) {
        t +=
          " · " +
          this.$t("RedemptionsTable.left", { time: formatDuration(left) });
      }
      return t;
    },
    /** J/TH the redemption's mine states for its rigs now; null if none. */
    mineJPerTh(r: RedemptionEntry): number | null {
      return usePriceStore().hashuEfficiency[r.mint]?.jPerTh ?? null;
    },
    /** J/TH of the rigs that mined its delivered work; null if unstated. */
    deliveredJPerTh(p?: RedemptionProgress): number | null {
      return deliveredJPerTh(p?.delivered_efficiency);
    },
    /** Where to stream a running redemption's shares from ("" when
     * finished). */
    liveUrl(r: RedemptionEntry): string {
      const s = this.progress[r.quote]?.state;
      return s === "completed" || s === "settled"
        ? ""
        : this.urls[r.quote] || "";
    },
    async urlFor(r: RedemptionEntry): Promise<string> {
      if (!this.urls[r.quote]) {
        this.urls[r.quote] = redemptionUrl(
          r.mint,
          await redemptionId(r.request)
        );
      }
      return this.urls[r.quote];
    },
    async poll() {
      await Promise.all(this.entries.map((r) => this.pollOne(r)));
    },
    async pollOne(r: RedemptionEntry) {
      try {
        const { data } = await axios.get<RedemptionProgress>(
          await this.urlFor(r),
          { timeout: 5000 }
        );
        this.progress[r.quote] = data;
        this.unavailable[r.quote] = false;
        await rememberPoolTih(r.quote, r.poolTih, data);
        await rememberBackup(r.quote, r.backupUrl, data);
        if (data.state === "completed" || data.state === "settled") {
          // Delivery ended: collect the change now rather than waiting for
          // the background checker. It moves the row to Past once paid.
          try {
            await this.checkOutgoingInvoice(r.quote, false);
          } catch {
            // change is signed shortly after; next poll tries again
          }
        }
      } catch {
        if (!this.progress[r.quote]) this.unavailable[r.quote] = true;
      }
    },
    open(r: RedemptionEntry) {
      this.redeemPoolQuote = r.quote;
      this.showRedeemPoolDialog = true;
    },
  },
});
</script>

<style scoped>
.redemption-icon {
  width: 22px;
  height: 22px;
}
</style>
