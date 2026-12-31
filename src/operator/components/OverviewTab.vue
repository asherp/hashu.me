<template>
  <div>
    <div class="op-tiles">
      <div
        v-for="t in tiles"
        :key="t.label"
        class="op-tile op-card"
        :data-testid="`tile-${t.key}`"
      >
        <div class="op-tile-label row items-center no-wrap q-gutter-x-xs">
          <HashuLogoIcon v-if="t.hashes" :size="13" />
          <span>{{ t.label }}</span>
        </div>
        <div class="op-tile-value">{{ t.value }}</div>
        <div v-if="t.sub" class="op-tile-sub">{{ t.sub }}</div>
      </div>
    </div>

    <div class="row items-center no-wrap">
      <div class="op-section-title col">Hashrate</div>
      <q-btn-toggle
        v-model="span"
        dense
        unelevated
        no-caps
        size="sm"
        toggle-color="primary"
        :options="spanOptions"
        data-testid="hashrate-span"
      />
    </div>
    <div class="op-card q-pa-md">
      <HashrateChart
        v-if="!long"
        :samples="series"
        :span-ms="30 * 60_000"
        :rentals="rentals"
      />
      <div
        v-else-if="histError"
        class="op-muted text-caption"
        data-testid="hashrate-history-error"
      >
        {{ histError }}
      </div>
      <HashrateChart
        v-else
        :samples="hist"
        :span-ms="long.span"
        :slot-ms="long.slot"
        :avg-ms="long.slot"
        :rentals="rentals"
      />
    </div>

    <div class="row items-center no-wrap">
      <div class="op-section-title col">Rigs</div>
      <q-btn
        flat
        dense
        no-caps
        color="primary"
        icon="add"
        label="Add worker"
        class="op-section-action"
        data-testid="add-worker"
        @click="addWorker = true"
      />
    </div>
    <q-list class="op-card" separator>
      <q-item v-if="!rigs.length">
        <q-item-section class="op-muted">
          No rigs in the last hour.
          <span v-if="stratum"
            >Point them at <span class="op-mono">{{ stratum }}</span
            >.</span
          >
        </q-item-section>
      </q-item>
      <q-item v-for="r in rigs" :key="r.name" data-testid="rig-row">
        <q-item-section avatar style="min-width: 28px">
          <span class="op-dot" :class="r.online ? 'op-dot-on' : 'op-dot-off'" />
        </q-item-section>
        <q-item-section>
          <q-item-label class="text-weight-medium">{{
            rentals[r.name]?.label || r.name
          }}</q-item-label>
          <q-item-label caption>
            {{
              r.online
                ? `Connected ${ago(r.since)}`
                : `Offline since ${ago(r.since)}`
            }}
            <template v-if="servingOf(r.name)">
              · mining for a redemption</template
            >
          </q-item-label>
        </q-item-section>
        <q-item-section side class="text-weight-medium">
          {{ r.online ? fmtRate(r.hs) : "–" }}
          <span
            v-if="rentals[r.name]"
            class="text-caption op-muted"
            data-testid="rig-rented"
            >of {{ fmtRate(rentals[r.name].ths * 1e12) }}</span
          >
        </q-item-section>
      </q-item>
    </q-list>
    <div class="text-caption op-muted q-mt-xs">
      Rate per rig over the last 5 min, from accepted shares.
    </div>

    <RigSecretCard
      v-if="mint.kind === 'operator'"
      :mint="mint"
      @secret="(v) => (rigSecret = v)"
    />

    <DefaultPoolCard v-if="mint.kind === 'operator'" :mint="mint" />

    <RigEfficiencyCard :mint="mint" @current="(c) => (energy = c)" />

    <RigRecordsCard :mint="mint" />

    <BackupsCard :backups="snap.op?.backups" :mint="mint" />

    <div class="op-section-title">Mine</div>
    <q-list class="op-card" dense separator>
      <q-item
        v-for="row in facts"
        :key="row.label"
        :clickable="!!row.copy"
        :data-testid="row.copy ? `copy-${row.key}` : undefined"
        @click="row.copy && copy(row.copy, row.label)"
      >
        <q-item-section class="op-muted col-auto q-pr-md">{{
          row.label
        }}</q-item-section>
        <q-item-section class="text-right items-end">
          <span :class="row.mono ? 'op-mono op-fact-mono' : ''">{{
            row.mono ? breakable(row.value) : row.value
          }}</span>
        </q-item-section>
        <q-item-section v-if="row.copy" side class="q-pl-sm">
          <q-icon
            name="content_copy"
            size="16px"
            :aria-label="`Copy ${row.label}`"
          />
        </q-item-section>
      </q-item>
    </q-list>
    <AddWorkerDialog
      v-model="addWorker"
      :rules="workerRules"
      :preset-secret="rigSecret"
    />
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import HashuLogoIcon from "components/icons/HashuLogoIcon.vue";
import HashrateChart from "./HashrateChart.vue";
import AddWorkerDialog, { type WorkerRules } from "./AddWorkerDialog.vue";
import RigEfficiencyCard, { type EffNow } from "./RigEfficiencyCard.vue";
import RigRecordsCard from "./RigRecordsCard.vue";
import BackupsCard from "./BackupsCard.vue";
import DefaultPoolCard from "./DefaultPoolCard.vue";
import RigSecretCard from "./RigSecretCard.vue";
import type { OperatorMint } from "../api";
import { call } from "../api";
import type { MintSnapshot } from "../store";
import { rigStatus } from "../alerts";
import {
  fmtAgo,
  fmtDuration,
  fmtHashes,
  fmtJ,
  fmtRate,
  fmtW,
  fmtSats,
  rigName,
} from "../format";
import { isOpen } from "../redemptions";
import { rentalsByRig } from "../hashrate";
import { copyToClipboard } from "quasar";

/** One row of the Mint section; rows with `copy` copy on tap. */
interface Fact {
  label: string;
  key?: string;
  value: string;
  mono?: boolean;
  copy?: string;
}

/** 1 W of heat in BTU per hour. */
const BTU_PER_H_PER_W = 3.412142;

/** Samples the chart keeps: an hour at one a second. */
const KEEP_MS = 60 * 60_000;

/**
 * Spans past the live half hour, from the mine's saved history: one
 * sample per `step` (ms), drawn in `slot` (ms) slots.
 */
const H = 3_600_000;
export const LONG_SPANS: Record<
  string,
  { span: number; step: number; slot: number }
> = {
  "6h": { span: 6 * H, step: 60_000, slot: 300_000 },
  "24h": { span: 24 * H, step: 120_000, slot: 600_000 },
  "7d": { span: 168 * H, step: 600_000, slot: H },
  "30d": { span: 720 * H, step: 1_800_000, slot: 4 * H },
};

export default defineComponent({
  name: "OverviewTab",
  components: {
    HashuLogoIcon,
    HashrateChart,
    AddWorkerDialog,
    RigEfficiencyCard,
    RigRecordsCard,
    BackupsCard,
    DefaultPoolCard,
    RigSecretCard,
  },
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
    snap: { type: Object as PropType<MintSnapshot>, required: true },
  },
  data() {
    return {
      series: [] as any[],
      /** "30m" (live) or a key of LONG_SPANS. */
      span: "30m",
      hist: [] as any[],
      histAt: 0,
      histError: "",
      timer: 0 as number,
      busy: false,
      addWorker: false,
      /** A rig secret just set here, for Add worker; memory only. */
      rigSecret: "",
      /** The mine's current efficiency; null fields: not stated. */
      energy: null as EffNow | null,
    };
  },
  computed: {
    op(): any {
      return this.snap.op;
    },
    long() {
      return LONG_SPANS[this.span] || null;
    },
    spanOptions() {
      return [
        { label: "30 min", value: "30m" },
        { label: "6 h", value: "6h" },
        { label: "24 h", value: "24h" },
        { label: "7 d", value: "7d" },
        { label: "30 d", value: "30d" },
      ];
    },
    rigs() {
      return rigStatus(this.snap.hashrate);
    },
    /** MRR rentals by rig name, once each has its own worker. */
    rentals() {
      return rentalsByRig(this.op, rigName);
    },
    stratum(): string | undefined {
      return this.op?.proxy?.stratum?.url;
    },
    /** How a new rig names itself here (the mint's `proxy.workers`). */
    workerRules(): WorkerRules {
      const w = this.op?.proxy?.workers || {};
      return {
        kind: "operator",
        stratum: this.stratum,
        prefix: w.worker_prefix || null,
        secret: !!w.secret,
        secretLabel: "Operator rig secret",
        open: !!w.open,
      };
    },
    open(): any[] {
      return (this.op?.redemptions || []).filter(isOpen);
    },
    tiles(): any[] {
      const op = this.op;
      const cap = op?.capacity || {};
      const price = op?.mint?.price || {};
      const online = this.rigs.filter((r) => r.online).length;
      // Heat only from the operator's stated J/TH; nothing when unstated.
      const watts = this.energy?.watts;
      return [
        {
          key: "hashrate",
          label: "Hashrate now",
          value: fmtRate(op?.proxy?.hashrate_hs),
          sub: `${online} rig${online === 1 ? "" : "s"} online`,
        },
        {
          key: "sale",
          hashes: true,
          label: "For sale",
          value: op?.mint?.controls?.issuance_paused
            ? "Paused"
            : fmtHashes(cap.available_tih),
          sub: cap.live?.on
            ? `Live stock, ${cap.live.horizon_hours} h horizon`
            : cap.limit
            ? "Capped by capacity"
            : "No cap",
        },
        {
          key: "owed",
          hashes: true,
          label: "Owed",
          value: fmtHashes(op?.obligations?.total_tih_owed),
          sub: `${fmtHashes(
            op?.obligations?.tih_in_circulation
          )} in circulation`,
        },
        {
          key: "redemptions",
          label: "Open redemptions",
          value: `${this.open.length}`,
          sub: this.open.length
            ? `${fmtHashes(
                this.open.reduce(
                  (a: number, r: any) => a + (r.remaining_tih || 0),
                  0
                )
              )} left to deliver`
            : "None",
        },
        {
          key: "price",
          label: "Price",
          value:
            price.sats_per_th_day != null
              ? `${fmtSats(price.sats_per_th_day)}/THd`
              : "–",
          sub:
            price.msat_per_pih != null
              ? `${new Intl.NumberFormat().format(
                  price.msat_per_pih
                )} msat per PiH`
              : undefined,
        },
        {
          key: "heat",
          label: "Heat",
          value: fmtW(watts),
          sub:
            watts != null
              ? `${Math.round(
                  watts * BTU_PER_H_PER_W
                ).toLocaleString()} BTU/h at ${fmtJ(this.energy?.j_per_th)}`
              : "No J/TH stated for every rig",
        },
      ];
    },
    facts(): Fact[] {
      const op = this.op;
      if (!op) return [];
      const m = op.proxy?.metrics || {};
      const mintUrl = op.mint?.url || this.mint.mintUrl;
      return [
        {
          label: "Mine URL",
          key: "mint-url",
          value: mintUrl,
          mono: true,
          copy: mintUrl,
        },
        {
          label: "Stratum",
          key: "stratum",
          value: this.stratum || "–",
          mono: true,
          copy: this.stratum,
        },
        {
          label: "Payment rails",
          value: (op.mint?.rails || []).join(", ") || "–",
        },
        {
          label: "Shares accepted",
          value: `${(m.shares_accepted ?? 0).toLocaleString()} (${(
            m.shares_rejected ?? 0
          ).toLocaleString()} rejected)`,
        },
        {
          label: "Running for",
          value: fmtDuration((op.now_ms - op.started_ms) / 1000),
        },
        ...this.versionFact,
        { label: "Signed in as", value: this.mint.user || "operator" },
      ];
    },
    /** Which build of the mine answered (older mines don't say). */
    versionFact(): Fact[] {
      const b = this.op?.build;
      if (!b?.version) return [];
      const value = b.commit
        ? `${b.version} (${String(b.commit).slice(0, 7)})`
        : b.version;
      return [
        {
          label: "Version",
          key: "version",
          value,
          mono: true,
          copy: b.commit ? `${b.version} (${b.commit})` : b.version,
        },
      ];
    },
  },
  watch: {
    span() {
      this.hist = [];
      this.histAt = 0;
      this.histError = "";
      this.loadHistory();
    },
  },
  mounted() {
    this.tick();
    this.timer = window.setInterval(this.tick, 5_000);
  },
  beforeUnmount() {
    window.clearInterval(this.timer);
  },
  methods: {
    fmtRate,
    /** Copy a value (Mint URL, Stratum) and say so. */
    copy(text: string, label: string) {
      copyToClipboard(text)
        .then(() =>
          this.$q.notify({ message: `${label} copied`, timeout: 1500 })
        )
        .catch(() =>
          this.$q.notify({
            type: "negative",
            message: `Could not copy ${label}`,
          })
        );
    },
    /** Let a long URL wrap after its scheme and before its port, not mid-word. */
    breakable(v: string): string {
      return v.replace("://", "://\u200b").replace(/:(\d+)$/, "\u200b:$1");
    },
    ago(ms?: number) {
      return fmtAgo(ms);
    },
    servingOf(name: string): boolean {
      return this.open.some((r: any) =>
        (r.rigs || []).some((g: any) => rigName(g.rig) === name)
      );
    },
    /** The saved history for a long span: on picking it, then each minute. */
    async loadHistory() {
      const L = this.long;
      if (!L || Date.now() - this.histAt < 60_000) return;
      const span = this.span;
      this.histAt = Date.now();
      try {
        const h = await call(
          this.mint,
          `/api/hashrate/history?from=${Date.now() - L.span}&step=${
            L.step / 1000
          }`
        );
        if (span !== this.span) return;
        this.hist = h?.samples || [];
        this.histError = "";
      } catch (e: any) {
        if (span !== this.span) return;
        this.histError =
          e?.status === 404
            ? "Update this mine to see past 30 min."
            : `Could not load the history: ${e?.message || e}`;
      }
    },
    /** Append new samples to the chart's own series. */
    async tick() {
      this.loadHistory();
      if (this.busy || document.visibilityState !== "visible") return;
      this.busy = true;
      try {
        const last = this.series[this.series.length - 1];
        const since = last ? last.t_ms + 1 : Date.now() - 31 * 60_000;
        const h = await call(this.mint, `/api/hashrate?since=${since}`);
        const add = (h?.samples || []).filter(
          (s: any) => !last || s.t_ms > last.t_ms
        );
        const all = this.series.concat(add);
        const end = all.length ? all[all.length - 1].t_ms : 0;
        this.series = all.filter((s: any) => s.t_ms >= end - KEEP_MS);
      } catch {
        // The page-level poll reports errors.
      } finally {
        this.busy = false;
      }
    },
  },
});
</script>

<style lang="scss">
.op-dot {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 50%;
}
.op-dot-on {
  background: #43a047;
  box-shadow: 0 0 0 3px rgba(67, 160, 71, 0.2);
}
.op-dot-off {
  background: #9e9e9e;
}
.operator-app .op-fact-mono {
  word-break: normal;
  overflow-wrap: anywhere;
}
</style>
