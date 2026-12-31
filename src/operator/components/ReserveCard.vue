<template>
  <div v-if="d?.available">
    <div class="op-section-title">Ehash reserve</div>
    <div class="op-card q-pa-md" data-testid="reserve">
      <div class="row items-center justify-between">
        <div class="text-body2 op-muted col">
          Everything the mine owes stays covered by its planned supply plus
          ehash it holds for holders.
        </div>
        <q-badge
          :color="!d.on ? 'grey-7' : d.selling_held ? 'warning' : 'positive'"
          :label="!d.on ? 'off' : d.selling_held ? 'holding sales' : 'on'"
          class="q-ml-sm"
          data-testid="reserve-pill"
        />
      </div>
      <template v-if="d.ready">
        <div v-if="geo" class="op-chart q-mt-sm" data-testid="reserve-chart">
          <svg
            :viewBox="`0 0 ${W} ${H}`"
            preserveAspectRatio="none"
            role="img"
            aria-label="Owed against reserve and planned supply"
          >
            <path :d="geo.reserve" class="op-rsv-res" />
            <path :d="geo.supply" class="op-rsv-sup" />
            <path v-if="geo.gap" :d="geo.gap" class="op-rsv-gap" />
            <path :d="geo.owed" class="op-rsv-owed" />
          </svg>
          <div class="op-chart-labels">
            <span style="top: 0">{{ fmtHashes(geo.yTop) }}</span>
          </div>
          <ul class="op-chart-legend text-caption">
            <li><span class="op-chart-sw op-rsv-res" />Reserve</li>
            <li><span class="op-chart-sw op-rsv-sup" />Planned supply</li>
            <li><span class="op-chart-sw op-rsv-owed-sw" />Owed</li>
            <li v-if="geo.gap"><span class="op-chart-sw op-rsv-gap" />Gap</li>
          </ul>
        </div>
        <q-list class="q-mt-sm">
          <q-item
            v-for="row in rows"
            :key="row[0]"
            dense
            class="q-px-none"
            data-testid="reserve-row"
          >
            <q-item-section class="op-muted">{{ row[0] }}</q-item-section>
            <q-item-section side class="text-right">
              <q-item-label
                :class="
                  row[0] === 'Gap' && d.gap_tih > 0 ? 'text-weight-bold' : ''
                "
                >{{ row[1] }}</q-item-label
              >
              <q-item-label v-if="row[2]" caption>{{ row[2] }}</q-item-label>
            </q-item-section>
          </q-item>
        </q-list>
        <q-list
          v-if="(d.holdings || []).length"
          separator
          class="q-mt-sm"
          data-testid="reserve-holdings"
        >
          <q-item v-for="h in d.holdings" :key="h.unit" class="q-px-none">
            <q-item-section>
              <q-item-label class="op-mono">{{ h.unit }}</q-item-label>
              <q-item-label caption
                >{{ host(h.mint) }} ·
                {{ STAGE_LABEL[h.stage] || "stage unknown" }}</q-item-label
              >
            </q-item-section>
            <q-item-section side class="text-right">
              <q-item-label>{{ h.ehash.toLocaleString() }} ehash</q-item-label>
              <q-item-label caption>{{
                h.tih_per_ehash == null
                  ? "–"
                  : fmtHashes(h.ehash * h.tih_per_ehash)
              }}</q-item-label>
            </q-item-section>
          </q-item>
        </q-list>
      </template>
      <div v-else class="text-body2 q-mt-sm">Not counted yet.</div>
      <div
        v-if="!d.pool_on"
        class="text-body2 text-weight-medium q-mt-sm"
        data-testid="reserve-needs-pool"
      >
        Turn on Expired epochs first: the reserve is mined there.
      </div>
      <div class="row q-gutter-sm q-mt-sm">
        <q-btn
          v-if="!d.on"
          unelevated
          no-caps
          color="primary"
          label="Turn on"
          :disable="!d.pool_on || !!busy"
          :loading="busy === 'on'"
          @click="setOn(true)"
          data-testid="reserve-on"
        />
        <q-btn
          v-else
          outline
          no-caps
          label="Turn off"
          :disable="!!busy"
          :loading="busy === 'on'"
          @click="setOn(false)"
          data-testid="reserve-off"
        />
        <q-btn
          flat
          no-caps
          :label="d.public ? 'Stop publishing' : 'Publish'"
          :disable="!!busy"
          :loading="busy === 'public'"
          @click="setPublic(!d.public)"
          data-testid="reserve-public"
        />
      </div>
      <div class="text-caption op-muted q-mt-sm">
        While there is a gap nothing new sells and spare hashrate mines it into
        the reserve. The reserve is the holders': it moves into each epoch's pot
        when the epoch ends.
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { call, type OperatorMint } from "../api";
import { fmtHashes } from "../format";
import {
  horizonLabel,
  reserveGeometry,
  STAGE_LABEL,
  type ReserveGeometry,
} from "../reserve";

/** How often the card reads the reserve again (it is counted every 10 min). */
export const RESERVE_POLL_MS = 60_000;

export default defineComponent({
  name: "ReserveCard",
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
  },
  data() {
    return {
      d: null as any,
      busy: "",
      timer: 0 as any,
      W: 600,
      H: 160,
      STAGE_LABEL,
    };
  },
  computed: {
    geo(): ReserveGeometry | null {
      return reserveGeometry(this.d?.history);
    },
    rows(): [string, string, string?][] {
      const d = this.d;
      const out: [string, string, string?][] = [
        [
          "Owed",
          fmtHashes(d.owed_tih),
          d.queued_expired_tih
            ? `${fmtHashes(d.queued_expired_tih)} of it expired epochs waiting`
            : undefined,
        ],
        [
          "Planned supply",
          fmtHashes(d.planned_supply_tih),
          d.horizon_hours != null
            ? `${horizonLabel(d.horizon_hours)} plan (forecast)`
            : "Forecast",
        ],
        ["Short of plan", fmtHashes(d.shortfall_tih)],
        ["Reserve", fmtHashes(d.reserve_tih), "Ehash at reserve pools"],
        [
          "Gap",
          d.gap_tih > 0 ? fmtHashes(d.gap_tih) : "None: solvent",
          d.gap_tih > 0 && d.on ? "Sales held; mining the gap" : undefined,
        ],
        [
          "Public",
          d.public ? "Published" : "Only you",
          d.public ? `${this.mint.mintUrl}/v1/hashu/reserve` : undefined,
        ],
      ];
      if (d.mined_tih) out.push(["Mined into it", fmtHashes(d.mined_tih)]);
      for (const [e, x] of Object.entries(d.seeded || {}))
        out.push([`Epoch ${e} pot`, fmtHashes(Number(x))]);
      return out;
    },
  },
  mounted() {
    this.load();
    this.timer = setInterval(() => this.load(), RESERVE_POLL_MS);
  },
  beforeUnmount() {
    clearInterval(this.timer);
  },
  methods: {
    fmtHashes,
    host(url: string): string {
      return String(url || "")
        .replace(/^[a-z]+:\/\//i, "")
        .replace(/\/.*$/, "");
    },
    async load() {
      try {
        this.d = await call(this.mint, "/api/reserve");
      } catch {
        // An older mine, or epochs off: no card.
      }
    },
    async post(body: any, busy: string) {
      this.busy = busy;
      try {
        this.d = await call(this.mint, "/api/reserve", { body });
      } catch (e: any) {
        this.$q.notify({
          type: "negative",
          message: e?.message || String(e),
          position: "top",
        });
      } finally {
        this.busy = "";
      }
    },
    confirm(title: string, message: string, ok: string, then: () => void) {
      this.$q
        .dialog({
          title,
          message,
          cancel: { flat: true, noCaps: true },
          ok: { label: ok, flat: true, noCaps: true },
        })
        .onOk(then);
    },
    setOn(on: boolean) {
      if (!on) return this.post({ on }, "on");
      this.confirm(
        "Turn on the ehash reserve?",
        "While the mine owes more than its planned supply and reserve cover, it stops selling and mines the difference into the expired-epoch pool first.",
        "Turn on",
        () => this.post({ on }, "on")
      );
    },
    setPublic(pub: boolean) {
      if (!pub) return this.post({ public: pub }, "public");
      this.confirm(
        "Publish the reserve?",
        "Anyone can then read what the mine owes, your planned supply and the reserve at /v1/hashu/reserve.",
        "Publish",
        () => this.post({ public: pub }, "public")
      );
    },
  },
});
</script>

<style lang="scss">
.op-chart {
  .op-rsv-res {
    fill: #1baf7a;
    background: #1baf7a;
    opacity: 0.45;
  }
  .op-rsv-sup {
    fill: #2a78d6;
    background: #2a78d6;
    opacity: 0.22;
  }
  .op-rsv-gap {
    fill: #c10015;
    background: #c10015;
    opacity: 0.3;
  }
  .op-rsv-owed {
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    vector-effect: non-scaling-stroke;
  }
  .op-rsv-owed-sw {
    height: 2px;
    background: currentColor;
  }
}
</style>
