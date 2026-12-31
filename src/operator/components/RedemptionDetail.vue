<template>
  <div class="op-card q-pa-md" data-testid="redemption-detail">
    <div class="row items-center no-wrap q-gutter-x-sm">
      <div class="col ellipsis text-weight-medium">
        {{ r.worker_name || "Redeemer" }}
        <span class="op-muted op-mono" style="font-size: 12px">
          → {{ host(r.pool_url) }}</span
        >
      </div>
      <q-badge
        :color="r.paused_by ? 'grey-7' : open ? 'primary' : 'positive'"
        :label="label"
      />
    </div>
    <div class="text-caption op-muted q-mt-xs" data-testid="detail-meta">
      {{ fmtHashes(r.filled_tih) }} of {{ fmtHashes(r.amount_tih) }} ({{
        ((r.progress || 0) * 100).toFixed(1)
      }}%) · {{ status }}
    </div>
    <div v-if="(r.pool_tih || []).length > 1" class="text-caption op-muted">
      By pool:
      {{
        r.pool_tih
          .map((p) => `${host(p.pool_url)} ${fmtHashes(p.tih)}`)
          .join(" · ")
      }}
    </div>
    <div class="op-chart q-mt-sm">
      <svg
        v-if="geo"
        :viewBox="`0 0 ${W} ${H}`"
        preserveAspectRatio="none"
        role="img"
        aria-label="Hashes delivered to this redemption"
      >
        <line
          x1="0"
          :x2="W"
          :y1="geo.targetY"
          :y2="geo.targetY"
          class="op-track-target"
        />
        <path :d="geo.area" class="op-chart-area" />
        <path :d="geo.line" class="op-chart-line" />
        <path
          v-if="geo.projection"
          :d="geo.projection"
          class="op-track-eta"
          data-testid="track-eta"
        />
      </svg>
      <div v-else class="op-chart-empty op-muted text-caption">
        {{ loaded ? "Waiting for shares…" : "Loading…" }}
      </div>
      <div v-if="geo" class="op-chart-labels">
        <span :style="{ top: `${(geo.targetY / H) * 100}%` }"
          >target {{ fmtHashes(r.amount_tih) }}</span
        >
      </div>
      <div v-if="geo" class="row justify-between text-caption op-muted">
        <span>opened {{ fmtTime(r.opened_ms || track?.opened_ms || 0) }}</span>
        <span>+{{ fmtDuration(geo.spanMs / 1000) }}</span>
      </div>
    </div>
    <div v-if="open" class="text-caption op-muted q-mt-xs">
      {{
        (r.rigs || []).length
          ? `Rigs on it: ${r.rigs
              .map(
                (g) =>
                  `${rigName(g.rig)} ${
                    g.hashrate_hs != null ? fmtRate(g.hashrate_hs) : ""
                  }`
              )
              .join(" · ")}`
          : "No rig on it now."
      }}
    </div>
    <div v-if="open" class="row q-gutter-sm q-mt-sm">
      <q-btn
        outline
        no-caps
        :label="r.paused_by ? 'Resume' : 'Pause'"
        :loading="busy === 'pause'"
        :disable="!!busy"
        @click="togglePause"
        data-testid="detail-pause"
      />
      <q-btn
        flat
        no-caps
        color="negative"
        label="Stop, return change"
        :disable="!!busy"
        @click="settle"
        data-testid="detail-settle"
      />
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { call, type OperatorMint } from "../api";
import { fmtDuration, fmtHashes, fmtRate, fmtTime, rigName } from "../format";
import {
  etaSeconds,
  isOpen,
  settleText,
  stateLabel,
  trackGeometry,
  type RedemptionTrack,
  type TrackGeometry,
} from "../redemptions";

/** How often the open redemption's track is read again. */
export const TRACK_POLL_MS = 15_000;

export default defineComponent({
  name: "RedemptionDetail",
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
    r: { type: Object as PropType<any>, required: true },
    nowMs: { type: Number, default: () => Date.now() },
  },
  emits: ["changed"],
  data() {
    return {
      W: 600,
      H: 160,
      track: null as RedemptionTrack | null,
      loaded: false,
      busy: "",
      timer: 0 as any,
    };
  },
  computed: {
    open(): boolean {
      return isOpen(this.r);
    },
    label(): string {
      return stateLabel(this.r);
    },
    rate(): number {
      return (this.r.rigs || []).reduce(
        (a: number, g: any) => a + (g.hashrate_hs || 0),
        0
      );
    },
    eta(): number | null {
      return this.open && !this.r.paused_by
        ? etaSeconds(this.r, this.rate)
        : null;
    },
    status(): string {
      const r = this.r;
      if (r.state === "completed") return "done";
      if (r.state === "settled")
        return `stopped: charged ${r.spent_tih} TiH, ${r.change_tih} TiH back`;
      if (r.paused_by) return "no hashrate until resumed";
      const parts = [];
      if (this.rate) parts.push(fmtRate(this.rate));
      parts.push(
        this.eta != null ? `ETA ${fmtDuration(this.eta)}` : "waiting for shares"
      );
      return parts.join(" · ");
    },
    geo(): TrackGeometry | null {
      return trackGeometry(this.track, this.nowMs, this.eta, this.W, this.H);
    },
  },
  watch: {
    "r.id"() {
      this.track = null;
      this.loaded = false;
      this.load();
    },
  },
  mounted() {
    this.load();
    this.timer = setInterval(() => {
      if (this.open) this.load();
    }, TRACK_POLL_MS);
  },
  beforeUnmount() {
    clearInterval(this.timer);
  },
  methods: {
    fmtDuration,
    fmtHashes,
    fmtRate,
    fmtTime,
    rigName,
    host(url: string): string {
      return String(url || "")
        .replace(/^[a-z+]+:\/\//i, "")
        .replace(/\/.*$/, "");
    },
    async load() {
      const id = this.r.id;
      try {
        const t = await call<RedemptionTrack>(
          this.mint,
          `/api/track?id=${encodeURIComponent(id)}`
        );
        if (id === this.r.id) this.track = t;
      } catch {
        // Gone from the meter (older than its memory): no chart.
      } finally {
        this.loaded = true;
      }
    },
    fail(e: any) {
      this.$q.notify({
        type: "negative",
        message: e?.message || String(e),
        position: "top",
      });
    },
    async act(path: string, busy: string) {
      this.busy = busy;
      try {
        await call(
          this.mint,
          `/redemptions/${encodeURIComponent(this.r.id)}/${path}`,
          { method: "POST" }
        );
        this.$emit("changed");
      } catch (e: any) {
        this.fail(e);
      } finally {
        this.busy = "";
      }
    },
    togglePause() {
      return this.act(this.r.paused_by ? "resume" : "pause", "pause");
    },
    settle() {
      this.$q
        .dialog({
          title: "Stop this redemption?",
          message: settleText(this.r),
          cancel: { flat: true, noCaps: true },
          ok: { label: "Stop", color: "negative", flat: true, noCaps: true },
        })
        .onOk(() => this.act("settle", "settle"));
    },
  },
});
</script>

<style lang="scss">
.op-chart {
  .op-track-target {
    stroke: currentColor;
    opacity: 0.45;
    stroke-dasharray: 5 4;
    vector-effect: non-scaling-stroke;
  }
  .op-track-eta {
    fill: none;
    stroke: var(--q-primary);
    opacity: 0.7;
    stroke-width: 1.5;
    stroke-dasharray: 4 4;
    vector-effect: non-scaling-stroke;
  }
}
</style>
