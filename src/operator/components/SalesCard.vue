<template>
  <div v-if="state !== 'missing'" data-testid="sales">
    <div class="op-tiles q-mb-sm">
      <div class="op-tile op-card" data-testid="sales-day">
        <div class="op-tile-label">Last 24 h</div>
        <div class="op-tile-value">{{ data ? totalTake(data.day) : "–" }}</div>
        <div class="op-tile-sub">
          {{ data ? plural(data.day.count, "sale") : "" }}
        </div>
      </div>
      <div class="op-tile op-card" data-testid="sales-hashprice">
        <div class="op-tile-label">Hashprice</div>
        <div class="op-tile-value">{{ hashprice(data?.day) || "–" }}</div>
        <div class="op-tile-sub">
          <template v-if="hashprice(data?.all)"
            >{{ hashprice(data?.all) }} all time</template
          ><template v-else>Last 24 h</template>
        </div>
      </div>
      <div class="op-tile op-card" data-testid="sales-rentals">
        <div class="op-tile-label">Rentals cost</div>
        <div class="op-tile-value">
          {{
            data?.rentals.sats_per_day != null
              ? `${fmtSats(Math.round(data.rentals.sats_per_day))}/day`
              : "–"
          }}
        </div>
        <div class="op-tile-sub">
          <template v-if="data && data.rentals.ths_unknown_cost > 0"
            >+ {{ fmtThs(data.rentals.ths_unknown_cost) }} cost
            unknown</template
          ><template v-else>Running rentals</template>
        </div>
      </div>
    </div>
    <div
      v-if="data && !data.sales.length"
      class="op-card q-pa-lg text-center op-muted"
    >
      No sales yet.
    </div>
    <q-list v-if="data && data.sales.length" class="op-card" separator>
      <q-item v-for="s in data.sales" :key="s.quote" data-testid="sale-row">
        <q-item-section>
          <q-item-label class="row items-center no-wrap justify-between">
            <span class="text-weight-medium"
              >{{ fmtHashes(s.tih)
              }}<span v-if="s.epoch != null" class="op-muted">
                · epoch {{ s.epoch }}</span
              ></span
            >
            <span class="text-weight-bold q-ml-sm">{{ tookIn(s) }}</span>
          </q-item-label>
          <q-item-label caption>
            {{ fmtTime(s.time_s * 1000) }} · {{ railLabel(s.rail) }}
            <template v-if="pricePerPih(s)"> · {{ pricePerPih(s) }}</template>
          </q-item-label>
        </q-item-section>
      </q-item>
    </q-list>
    <div class="text-caption op-muted q-mt-xs" data-testid="sales-note">
      <template v-if="data && data.count > data.sales.length"
        >Newest {{ data.sales.length }} of {{ data.count }}.
      </template>
      <template v-if="data?.first_s != null"
        >{{ totalTake(data.all) }} since
        {{ fmtTime(data.first_s * 1000) }}. </template
      >Blank where the mine doesn't know the amount.
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { ApiError, call, type OperatorMint } from "../api";
import { fmtHashes, fmtSats, fmtThs, fmtTime } from "../format";
import {
  hashprice,
  pricePerPih,
  railLabel,
  tookIn,
  totalTake,
  type Sales,
} from "../sales";

/** How often the list refreshes, ms. */
export const SALES_POLL_MS = 30_000;

export default defineComponent({
  name: "SalesCard",
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
  },
  data() {
    return {
      /** loading → ready; missing: a mine from before the sales list. */
      state: "loading" as "loading" | "ready" | "missing",
      data: null as Sales | null,
      timer: undefined as ReturnType<typeof setInterval> | undefined,
    };
  },
  mounted() {
    this.load();
    this.timer = setInterval(() => this.load(), SALES_POLL_MS);
  },
  beforeUnmount() {
    clearInterval(this.timer);
  },
  methods: {
    fmtHashes,
    fmtSats,
    fmtThs,
    fmtTime,
    hashprice,
    pricePerPih,
    railLabel,
    tookIn,
    totalTake,
    plural(n: number, word: string) {
      return `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
    },
    async load() {
      try {
        const v = await call(this.mint, "/api/sales");
        if (Array.isArray(v?.sales) && v.day && v.all && v.rentals) {
          this.data = v;
          this.state = "ready";
        }
      } catch (e) {
        // 404/405: a mine from before the sales list. Other errors: the
        // page-level poll reports them.
        if (e instanceof ApiError && (e.status === 404 || e.status === 405)) {
          this.state = "missing";
          clearInterval(this.timer);
        }
      }
    },
  },
});
</script>
