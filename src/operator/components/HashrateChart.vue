<template>
  <div class="op-chart">
    <svg
      v-if="path"
      :viewBox="`0 0 ${W} ${H}`"
      preserveAspectRatio="none"
      role="img"
      :aria-label="`Hashrate over the last ${spanLabel}`"
    >
      <line
        v-for="g in grid"
        :key="g.y"
        x1="0"
        :x2="W"
        :y1="g.y"
        :y2="g.y"
        class="op-chart-grid"
      />
      <template v-if="bands.length">
        <path
          v-for="b in bands"
          :key="b.name"
          :d="b.d"
          class="op-chart-band"
          :style="{ fill: b.color }"
        />
      </template>
      <path v-else :d="area" class="op-chart-area" />
      <path :d="path" class="op-chart-line" :class="{ total: bands.length }" />
    </svg>
    <div v-else class="op-chart-empty op-muted text-caption">
      Collecting hashrate…
    </div>
    <div v-if="path" class="op-chart-labels">
      <span
        v-for="g in grid"
        :key="g.y"
        :style="{ top: `${(g.y / H) * 100}%` }"
      >
        {{ g.label }}
      </span>
    </div>
    <div v-if="path" class="row justify-between text-caption op-muted q-mt-xs">
      <span>{{ spanLabel }} ago</span>
      <span>now</span>
    </div>
    <ul
      v-if="path && bands.length"
      class="op-chart-legend text-caption"
      aria-label="Rigs"
      data-testid="chart-legend"
    >
      <li v-for="b in bands.slice().reverse()" :key="b.name">
        <span class="op-chart-sw" :style="{ background: b.color }" />
        <span class="op-chart-nm">{{ rentals[b.name]?.label || b.name }}</span>
      </li>
    </ul>
  </div>
</template>

<script lang="ts">
import { defineComponent, markRaw, type PropType } from "vue";
import { fmtRate, rigName } from "../format";
import {
  rigWork,
  slotRates,
  type RigRental,
  type RigWorkSample,
} from "../hashrate";

type Sample = RigWorkSample;

/** Colour slots for rig bands, as on the web dashboard; later rigs share Other. */
const RIG_SLOTS = 7;

interface Band {
  name: string;
  color: string;
  vals: number[];
}

export default defineComponent({
  name: "HashrateChart",
  props: {
    samples: { type: Array as PropType<Sample[]>, required: true },
    spanMs: { type: Number, default: 30 * 60_000 },
    /** Slot width and trailing average: 15 s / 1 min live, longer for
     * the saved history's long spans. */
    slotMs: { type: Number, default: 15_000 },
    avgMs: { type: Number, default: 60_000 },
    /** MRR rentals by rig name, to label their bands. */
    rentals: {
      type: Object as PropType<Record<string, RigRental>>,
      default: () => ({}),
    },
  },
  data() {
    // Rigs keep the colour they first got while the chart is open, so a
    // rig going away never repaints the others.
    return {
      W: 600,
      H: 160,
      slots: markRaw({}) as Record<string, number>,
    };
  },
  computed: {
    spanLabel(): string {
      const m = Math.round(this.spanMs / 60_000);
      if (m < 60) return `${m} min`;
      if (m < 2 * 24 * 60) return `${Math.round(m / 60)} h`;
      return `${Math.round(m / 1440)} days`;
    },
    points(): [number, number][] {
      const last = this.samples[this.samples.length - 1];
      if (!last) return [];
      // Fixed slots with a trailing average: drawn points never move
      // when new shares come in.
      return slotRates(
        this.samples,
        this.slotMs,
        this.avgMs,
        last.t_ms - this.spanMs
      );
    },
    /**
     * Each rig's rate on the same slots as the total, bottom-up in colour
     * order. Empty when the mint sends no per-rig work (older mints).
     */
    rigRates(): Band[] {
      const last = this.samples[this.samples.length - 1];
      if (!last || !this.points.length) return [];
      const from = last.t_ms - this.spanMs;
      const own: { name: string; k: number; vals: number[] }[] = [];
      let other: number[] | null = null;
      let otherN = 0;
      const work = rigWork(this.samples, rigName);
      for (const name of [...work.keys()].sort((a, b) => a.localeCompare(b))) {
        const r = slotRates(work.get(name)!, this.slotMs, this.avgMs, from);
        if (r.length !== this.points.length || !r.some(([, v]) => v > 0))
          continue;
        const vals = r.map(([, v]) => v);
        const k = this.slotOf(name);
        if (k >= 0) own.push({ name, k, vals });
        else {
          otherN++;
          other = other ? other.map((v, i) => v + vals[i]) : vals;
        }
      }
      const bands: Band[] = own
        .sort((a, b) => a.k - b.k)
        .map((x) => ({
          name: x.name,
          color: `var(--op-rig-${x.k + 1})`,
          vals: x.vals,
        }));
      if (other)
        bands.push({
          name: `Other (${otherN} rigs)`,
          color: "var(--op-rig-other)",
          vals: other,
        });
      return bands;
    },
    max(): number {
      const top = this.points.map(([, r], i) =>
        Math.max(
          r,
          this.rigRates.reduce((a, b) => a + (b.vals[i] || 0), 0)
        )
      );
      const m = Math.max(0, ...top);
      if (!m) return 1;
      const mag = 10 ** Math.floor(Math.log10(m));
      return Math.ceil((m * 1.1) / mag) * mag;
    },
    xy(): [number, number][] {
      const last = this.samples[this.samples.length - 1];
      if (!last || this.points.length < 2) return [];
      const t0 = last.t_ms - this.spanMs;
      return this.points.map(([t, r]) => [
        ((t - t0) / this.spanMs) * this.W,
        this.H - (r / this.max) * (this.H - 4),
      ]);
    },
    path(): string {
      return this.xy.length
        ? "M" +
            this.xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join("L")
        : "";
    },
    /** Stacked rig bands: each fills between the rigs below and itself. */
    bands(): { name: string; color: string; d: string }[] {
      const xs = this.xy.map(([x]) => x.toFixed(1));
      if (!xs.length) return [];
      const y = (v: number) =>
        (this.H - (v / this.max) * (this.H - 4)).toFixed(1);
      const below = xs.map(() => 0);
      return this.rigRates.map((b) => {
        const top = below.map((v, i) => v + (b.vals[i] || 0));
        let d = "M" + xs.map((x, i) => `${x},${y(top[i])}`).join("L");
        for (let i = xs.length - 1; i >= 0; i--)
          d += `L${xs[i]},${y(below[i])}`;
        top.forEach((v, i) => (below[i] = v));
        return { name: b.name, color: b.color, d: d + "Z" };
      });
    },
    area(): string {
      if (!this.xy.length) return "";
      const first = this.xy[0];
      const last = this.xy[this.xy.length - 1];
      return `${this.path}L${last[0].toFixed(1)},${this.H}L${first[0].toFixed(
        1
      )},${this.H}Z`;
    },
    grid(): { y: number; label: string }[] {
      return [1, 0.5].map((f) => ({
        y: this.H - f * (this.H - 4),
        label: fmtRate(this.max * f),
      }));
    },
  },
  methods: {
    slotOf(name: string): number {
      if (name in this.slots) return this.slots[name];
      const used = new Set(Object.values(this.slots));
      let k = -1;
      for (let i = 0; i < RIG_SLOTS; i++)
        if (!used.has(i)) {
          k = i;
          break;
        }
      // `slots` is raw (not reactive): assigning while computing must
      // not re-trigger the computed that asked.
      this.slots[name] = k;
      return k;
    },
  },
});
</script>

<style lang="scss">
/* Rig band colours, the same as the web operator dashboard. */
.operator-app,
.op-chart {
  --op-rig-1: #2a78d6;
  --op-rig-2: #eb6834;
  --op-rig-3: #1baf7a;
  --op-rig-4: #eda100;
  --op-rig-5: #e87ba4;
  --op-rig-6: #008300;
  --op-rig-7: #6250d6;
  --op-rig-other: #a8a59f;
}
body.body--dark .op-chart {
  --op-rig-1: #3987e5;
  --op-rig-2: #d95926;
  --op-rig-3: #199e70;
  --op-rig-4: #c98500;
  --op-rig-5: #d55181;
  --op-rig-6: #0ca30c;
  --op-rig-7: #9085e9;
  --op-rig-other: #6f6c66;
}
.op-chart {
  position: relative;
  svg {
    width: 100%;
    height: 160px;
    display: block;
  }
  .op-chart-line {
    fill: none;
    stroke: var(--q-primary);
    stroke-width: 2;
    vector-effect: non-scaling-stroke;
  }
  .op-chart-line.total {
    stroke: currentColor;
    stroke-width: 1.5;
  }
  .op-chart-band {
    stroke: none;
    opacity: 0.85;
  }
  .op-chart-legend {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 14px;
    margin: 8px 0 0;
    padding: 0;
    list-style: none;
    li {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
  }
  .op-chart-sw {
    width: 10px;
    height: 10px;
    border-radius: 3px;
    flex: none;
  }
  .op-chart-nm {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 22ch;
  }
  .op-chart-area {
    fill: var(--q-primary);
    opacity: 0.15;
  }
  .op-chart-grid {
    stroke: rgba(128, 128, 128, 0.3);
    stroke-dasharray: 3 4;
    vector-effect: non-scaling-stroke;
  }
  .op-chart-labels span {
    position: absolute;
    left: 4px;
    transform: translateY(2px);
    font-size: 11px;
    opacity: 0.65;
  }
  .op-chart-empty {
    height: 160px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
}
</style>
