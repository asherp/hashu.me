<template>
  <div v-if="has">
    <div class="op-section-title">Supply</div>
    <div class="op-card op-chart q-pa-md" data-testid="supply">
      <ul class="op-chart-legend text-caption q-mt-none q-mb-sm">
        <li><span class="op-chart-sw op-sup-redeem" />Redeeming</li>
        <li><span class="op-chart-sw op-sup-held" />Held</li>
        <li><span class="op-chart-sw op-sup-avail" />Available</li>
        <li><span class="op-chart-sw op-sup-ink" />Supply</li>
      </ul>
      <div v-if="chart" class="op-chart op-sup">
        <svg
          :viewBox="`0 0 ${W} ${H}`"
          preserveAspectRatio="none"
          role="img"
          aria-label="Hourly supply: redeeming, held and available under total supply"
          data-testid="supply-chart"
          @pointermove="pickSupply"
          @pointerdown="pickSupply"
        >
          <path
            v-for="(b, i) in chart.bands"
            :key="i"
            :d="b.d"
            :class="`op-sup-${b.band}`"
            :style="b.faded ? 'opacity: 0.55' : ''"
          />
          <path :d="chart.line" class="op-sup-line" />
          <line
            :x1="chart.nowX"
            :x2="chart.nowX"
            y1="0"
            :y2="H"
            class="op-track-target"
          />
        </svg>
        <div class="op-chart-labels">
          <span style="top: 0">{{ fmtThs(chart.topThs / 1.1) }}</span>
        </div>
        <div class="row justify-between text-caption op-muted">
          <span>{{ fmtTime(chart.x0) }}</span>
          <span>{{ fmtTime(chart.x1) }}</span>
        </div>
      </div>
      <div v-if="seg" class="text-caption q-mt-xs" data-testid="supply-readout">
        <div class="op-muted">{{ segHead }}</div>
        <div>
          <template v-if="seg.kind !== 'epoch'"
            >Redeeming {{ amt(seg.redeem) }} ·
          </template>
          Held {{ amt(seg.held) }} · Available {{ amt(seg.avail) }} · Supply
          {{ amt(seg.supply) }}
        </div>
      </div>

      <div class="text-subtitle2 q-mt-md">Hashes over time</div>
      <ul class="op-chart-legend text-caption q-mt-xs q-mb-sm">
        <li><span class="op-chart-sw op-sup-ink" />Mined</li>
        <li><span class="op-chart-sw op-sup-soldsw" />Sold</li>
        <li><span class="op-chart-sw op-sup-good" />Delivered</li>
      </ul>
      <div v-if="totals" class="op-chart op-sup">
        <svg
          :viewBox="`0 0 ${W} ${H}`"
          preserveAspectRatio="none"
          role="img"
          aria-label="Running totals of hashes mined, sold and delivered"
          data-testid="totals-chart"
          @pointermove="pickTotals"
          @pointerdown="pickTotals"
        >
          <path :d="paths.mined" class="op-sup-line" />
          <path :d="paths.sold" class="op-sup-line op-sup-sold" />
          <path :d="paths.delivered" class="op-sup-line op-sup-delivered" />
        </svg>
        <div class="op-chart-labels">
          <span style="top: 0">{{ fmtHashes(totals.max) }}</span>
        </div>
        <div class="row justify-between text-caption op-muted">
          <span>{{ fmtTime(totals.t0) }}</span>
          <span>now</span>
        </div>
        <div class="text-caption q-mt-xs" data-testid="totals-readout">
          <div class="op-muted">{{ fmtTime(totalsT) }}</div>
          Mined {{ fmtHashes(totalAt(totals.mined, totalsT)) }} · Sold
          {{ fmtHashes(totalAt(totals.sold, totalsT)) }} · Delivered
          {{ fmtHashes(totalAt(totals.delivered, totalsT)) }}
        </div>
      </div>
      <div v-else class="text-caption op-muted">
        Running totals start after the first hourly snapshot.
      </div>
      <div class="text-caption op-muted q-mt-sm">
        Hourly snapshots after each top-up, then live now; bands as TH/s over
        the hours they cover. Right of now: current stock (faded), then future
        epochs. Mined is all your rigs' work. Only you see this.
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { call, type OperatorMint } from "../api";
import { fmtHashes, fmtThs, fmtTime } from "../format";
import {
  segAt,
  supplyChart,
  supplySegments,
  supplyTotals,
  thsOf,
  totalAt,
  totalsPath,
  type SupplyChart,
  type SupplySeg,
  type Totals,
} from "../supply";

/** How often the charts are read again (rows are hourly). */
export const SUPPLY_POLL_MS = 60_000;

export default defineComponent({
  name: "SupplyCard",
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
  },
  data() {
    return {
      data: null as any,
      now: Date.now(),
      /** Time picked on each chart; null follows now. */
      supplyT: null as number | null,
      totalsPick: null as number | null,
      timer: 0 as any,
      W: 600,
      H: 200,
    };
  },
  computed: {
    has(): boolean {
      return !!(this.data && ((this.data.rows || []).length || this.data.live));
    },
    segs(): SupplySeg[] {
      return supplySegments(this.data, this.now);
    },
    chart(): SupplyChart | null {
      return supplyChart(this.segs, this.now, this.W, this.H);
    },
    seg(): SupplySeg | null {
      return segAt(this.segs, this.supplyT);
    },
    segHead(): string {
      const s = this.seg!;
      if (s.kind === "epoch")
        return `Epoch ${s.epoch}, from ${fmtTime(s.start)}, ${Math.round(
          s.hours
        )} h on sale`;
      if (s.kind === "stock")
        return `Now: current stock, until ${fmtTime(s.end)}`;
      return `${fmtTime(s.start)}, covering ${Math.round(s.hours * 10) / 10} h`;
    },
    totals(): Totals | null {
      return supplyTotals(this.data, this.now);
    },
    paths(): Record<string, string> {
      const t = this.totals!;
      return {
        mined: totalsPath(t.mined, t, this.W, this.H),
        sold: totalsPath(t.sold, t, this.W, this.H),
        delivered: totalsPath(t.delivered, t, this.W, this.H),
      };
    },
    totalsT(): number {
      return this.totalsPick ?? this.totals!.t1;
    },
  },
  mounted() {
    this.load();
    this.timer = setInterval(() => this.load(), SUPPLY_POLL_MS);
  },
  beforeUnmount() {
    clearInterval(this.timer);
  },
  methods: {
    fmtHashes,
    fmtThs,
    fmtTime,
    totalAt,
    async load() {
      try {
        this.data = await call(this.mint, "/api/supply");
        this.now = Date.now();
      } catch {
        // An older mine, or no supply history: no card.
      }
    },
    /** "1.2 PiH (3 TH/s)": TiH and its rate over the segment. */
    amt(tih: number): string {
      return `${fmtHashes(tih)} (${fmtThs(thsOf(tih, this.seg!.hours))})`;
    },
    /** The time under the pointer on a chart spanning `x0`..`x1`. */
    timeAt(ev: PointerEvent, x0: number, x1: number): number {
      const box = (ev.currentTarget as Element).getBoundingClientRect();
      const frac = box.width ? (ev.clientX - box.left) / box.width : 1;
      return x0 + Math.min(1, Math.max(0, frac)) * (x1 - x0);
    },
    pickSupply(ev: PointerEvent) {
      const c = this.chart!;
      this.supplyT = this.timeAt(ev, c.x0, c.x1);
    },
    pickTotals(ev: PointerEvent) {
      const t = this.totals!;
      this.totalsPick = this.timeAt(ev, t.t0, t.t1);
    },
  },
});
</script>

<style lang="scss">
.op-sup {
  svg {
    height: 200px;
    touch-action: pan-y;
  }
}
.op-sup-redeem {
  fill: #e8850c;
  background: #e8850c;
}
.op-sup-held {
  fill: rgba(232, 133, 12, 0.42);
  background: rgba(232, 133, 12, 0.42);
}
.op-sup-avail {
  fill: rgba(47, 138, 87, 0.45);
  background: rgba(47, 138, 87, 0.45);
}
.op-sup-ink {
  height: 2px !important;
  background: currentColor;
}
.op-sup-soldsw {
  height: 2px !important;
  background: #e8850c;
}
.op-sup-good {
  height: 2px !important;
  background: #2f8a57;
}
.op-sup-line {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  vector-effect: non-scaling-stroke;
}
.op-sup-sold {
  stroke: #e8850c;
}
.op-sup-delivered {
  stroke: #2f8a57;
}
</style>
