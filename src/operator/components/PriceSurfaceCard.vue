<template>
  <div
    v-if="status && 'price_surface' in status"
    class="op-card q-pa-md q-mt-md"
    data-testid="price-surface"
  >
    <div class="row items-center no-wrap q-mb-sm q-gutter-x-sm">
      <div class="text-subtitle2 col">Cost by finish time</div>
      <q-btn-toggle
        v-if="canNet"
        v-model="mode"
        dense
        unelevated
        no-caps
        size="sm"
        toggle-color="primary"
        :options="[
          { label: 'Full', value: 'gross' },
          { label: 'Less hashprice', value: 'net' },
        ]"
        data-testid="surf-mode"
      />
    </div>
    <div class="text-caption op-muted" data-testid="surf-cap">
      <template v-if="p">
        From the listing at {{ fmtTime(p.at_ms) }} ·
        {{
          canNet
            ? `hashprice ${Math.round(
                p.hashprice_msat_per_pih as number
              ).toLocaleString()} msat/PiH`
            : "no live hashprice"
        }}
        <div v-if="net">
          Less what leftover rental time mines at that hashprice.
        </div>
      </template>
      <template v-else>
        {{
          status?.has_key
            ? "No fresh MRR listing."
            : "Connect an MRR key to see it."
        }}
      </template>
    </div>
    <div v-if="p" class="surf-scroll q-mt-sm">
      <table class="surf-grid" data-testid="surf-grid">
        <thead>
          <tr>
            <th>PiH</th>
            <th v-for="h in p.hours" :key="h">{{ surfHours(h) }}</th>
            <th v-if="sells">Sells</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, i) in grid" :key="i">
            <th class="text-right">{{ p.sizes_pih[i].toLocaleString() }}</th>
            <td
              v-for="(c, j) in row"
              :key="j"
              :class="cellClass(c)"
              :style="cellStyle(c)"
              :title="c.title"
            >
              {{ c.text }}
            </td>
            <td v-if="sells" class="surf-sells">{{ sells[i] }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="p" class="text-caption op-muted q-mt-sm">
      Sats per PiH ordered, before markup, to finish one more order in time:
      rent plus your rigs' hashes at hashprice. Outlined = cheapest for that
      size.
      <template v-if="sells">
        Sells = what that size sells for: hashprice if your rigs finish it in
        time, else its cheapest rental.
      </template>
      <template v-if="p.finish_within_hours">
        Faded = past Finish within ({{ surfHours(p.finish_within_hours) }}).
      </template>
      <span class="text-positive">Green</span> = your rigs, at
      {{ sells ? "that price" : "hashprice" }} · – = over your limits<template
        v-if="p.connect_s > 0"
      >
        · × = rentals need {{ Math.round(p.connect_s / 60) }} min to
        connect</template
      >.
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { fmtTime } from "../format";
import {
  surfaceGrid,
  surfaceSells,
  surfHours,
  type ArStatus,
  type SurfaceShown,
} from "../autorent";

export default defineComponent({
  name: "PriceSurfaceCard",
  props: {
    /** The mine's /api/autorent status, as the renting card last read it. */
    status: { type: Object as PropType<ArStatus | null>, default: null },
  },
  data() {
    return { mode: "gross" as "gross" | "net" };
  },
  computed: {
    p() {
      return this.status?.price_surface || null;
    },
    canNet(): boolean {
      return !!this.p?.hashprice_msat_per_pih;
    },
    net(): boolean {
      return this.canNet && this.mode === "net";
    },
    grid(): SurfaceShown[][] {
      return this.p ? surfaceGrid(this.p, this.net) : [];
    },
    sells(): string[] | null {
      return this.p ? surfaceSells(this.p) : null;
    },
  },
  methods: {
    fmtTime,
    surfHours,
    cellClass(c: SurfaceShown) {
      const past = c.past ? " surf-past" : "";
      if (c.kind === "own")
        return (c.best ? "surf-own surf-best" : "surf-own") + past;
      if (c.tint == null) return "surf-na" + past;
      return (
        [c.tint > 0.55 ? "surf-dark" : "", c.best ? "surf-best" : ""]
          .filter(Boolean)
          .join(" ") + past
      );
    },
    cellStyle(c: SurfaceShown) {
      if (c.tint == null) return {};
      const pct = Math.round(12 + c.tint * 78);
      return {
        background: `color-mix(in srgb, var(--q-primary) ${pct}%, transparent)`,
      };
    },
  },
});
</script>

<style scoped>
.surf-scroll {
  overflow-x: auto;
}
.surf-grid {
  border-collapse: separate;
  border-spacing: 2px;
  font-variant-numeric: tabular-nums;
}
.surf-grid th {
  font-size: 11px;
  font-weight: 500;
  opacity: 0.6;
  padding: 2px 4px;
  white-space: nowrap;
}
.surf-grid td {
  min-width: 30px;
  padding: 5px 3px;
  text-align: center;
  font-size: 12px;
  border-radius: 4px;
}
.surf-grid td.surf-dark {
  color: #111;
}
.surf-grid td.surf-own {
  color: var(--q-positive);
  background: color-mix(in srgb, var(--q-positive) 14%, transparent);
}
@media (max-width: 480px) {
  .surf-grid {
    border-spacing: 1px;
  }
  .surf-grid th {
    padding: 2px 1px;
    font-size: 10px;
  }
  .surf-grid td {
    min-width: 0;
    padding: 4px 1px;
    font-size: 11px;
  }
}
.surf-grid td.surf-past {
  opacity: 0.4;
}
.surf-grid td.surf-sells {
  font-weight: 700;
}
.surf-grid td.surf-best {
  font-weight: 700;
  /* white then black ring: shows on light and dark cells alike */
  box-shadow: inset 0 0 0 2px #fff, inset 0 0 0 4px #000;
}
.surf-grid td.surf-na {
  opacity: 0.5;
}
</style>
