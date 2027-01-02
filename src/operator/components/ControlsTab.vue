<template>
  <div>
    <div class="op-section-title">Price</div>
    <div class="op-card q-pa-md">
      <div class="op-tiles q-mb-md">
        <div class="op-tile op-card">
          <div class="op-tile-label">Selling at</div>
          <div class="op-tile-value">
            {{
              price.sats_per_th_day != null
                ? `${fmtSats(price.sats_per_th_day)}/THd`
                : "–"
            }}
          </div>
          <div class="op-tile-sub">
            {{
              price.msat_per_pih != null
                ? `${price.msat_per_pih.toLocaleString()} msat per PiH`
                : ""
            }}
          </div>
        </div>
        <div v-if="price.usdt_per_pih != null" class="op-tile op-card">
          <div class="op-tile-label">Tether / USDC</div>
          <div class="op-tile-value">{{ price.usdt_per_pih }} per PiH</div>
        </div>
      </div>
      <div v-if="hasPriceSource" class="q-mb-md">
        <q-btn-toggle
          v-model="source"
          no-caps
          unelevated
          toggle-color="primary"
          :options="sourceOptions"
          data-testid="price-source"
        />
        <div class="text-body2 op-muted q-mt-sm" data-testid="price-note">
          {{ priceNote }}
        </div>
      </div>
      <div class="row q-col-gutter-md items-end">
        <div v-if="hasPriceSource" class="col-12 col-sm-6">
          <q-input
            v-model.number="fixed"
            outlined
            dense
            type="number"
            step="any"
            min="0"
            :suffix="fixedUnit.label"
            :label="source === 'fixed' ? 'Fixed price' : 'Fallback price'"
            :hint="
              source === 'fixed'
                ? 'Every rail sells at this price, no markup'
                : source === 'rental' || source === 'planned'
                ? 'Used while no rental cost or market price is known'
                : 'Used while the market has no fresh price'
            "
            data-testid="fixed-input"
          />
        </div>
        <div v-if="source !== 'fixed'" class="col-12 col-sm-6">
          <q-input
            v-model.number="markup"
            outlined
            dense
            type="number"
            step="0.1"
            min="-90"
            max="1000"
            suffix="%"
            :label="
              source === 'rental' || source === 'planned'
                ? 'Markup over rental cost'
                : 'Markup over the market price'
            "
            hint="−90% to +1000%"
            data-testid="markup-input"
          />
        </div>
      </div>
      <q-btn
        unelevated
        no-caps
        color="primary"
        class="q-mt-md"
        label="Save"
        :disable="!dirty"
        :loading="busy === 'save'"
        @click="save"
        data-testid="controls-save"
      />
    </div>

    <template v-if="'next_epoch' in controls">
      <div class="op-section-title">Hashprice</div>
      <div class="op-card q-pa-md" data-testid="next-epoch">
        <q-list>
          <q-item
            v-for="row in nextEpochRows"
            :key="row[0]"
            dense
            class="q-px-none"
            data-testid="next-epoch-row"
          >
            <q-item-section class="op-muted">{{ row[0] }}</q-item-section>
            <q-item-section side class="text-right">
              <q-item-label>{{ row[1] }}</q-item-label>
            </q-item-section>
          </q-item>
        </q-list>
        <div class="text-caption op-muted q-mt-sm">
          Next epoch: estimate from this epoch's block pace, fees unchanged. No
          price uses it.
        </div>
      </div>
    </template>

    <PriceSurfaceCard :status="arStatus" customer :controls="controls" />

    <SatMintsCard v-if="mint.kind === 'operator'" :mint="mint" />
    <EhashMintsCard v-if="mint.kind === 'operator'" :mint="mint" />
    <ExpiredPoolCard v-if="mint.kind === 'operator'" :mint="mint" />
    <ReserveCard v-if="mint.kind === 'operator'" :mint="mint" />
    <TermsCard v-if="mint.kind === 'operator'" :mint="mint" />
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { call, type OperatorMint } from "../api";
import type { MintSnapshot } from "../store";
import { fmtSats, chosenUnit } from "../format";
import SatMintsCard from "./SatMintsCard.vue";
import EhashMintsCard from "./EhashMintsCard.vue";
import ExpiredPoolCard from "./ExpiredPoolCard.vue";
import ReserveCard from "./ReserveCard.vue";
import TermsCard from "./TermsCard.vue";
import PriceSurfaceCard from "./PriceSurfaceCard.vue";
import type { ArStatus } from "../autorent";
import { TIH_PER_PIH, displayUnitLabel, tihPerDisplayUnit } from "src/js/hashu";

/** The unit the fixed price is typed in: the chosen hash unit (PiH for
 * TiH, the mine's own price unit), in msat at or below a PiH. */
function priceUnit(): { label: string; msatPerPih: number } {
  let u = chosenUnit();
  if (u === "TiH") u = "PiH";
  const tih = tihPerDisplayUnit(u);
  // msat at or below a PiH (PiH, ehash): a sat buys more than one.
  const msat = tih <= TIH_PER_PIH;
  // msat per PiH for one of the typed amount.
  const msatPerPih = ((msat ? 1 : 1000) * TIH_PER_PIH) / tih;
  return {
    label: `${msat ? "msat" : "sats"}/${displayUnitLabel(u)}`,
    msatPerPih,
  };
}

function round(v: number): number {
  return Number(v.toPrecision(6));
}

export default defineComponent({
  name: "ControlsTab",
  components: {
    SatMintsCard,
    EhashMintsCard,
    ExpiredPoolCard,
    ReserveCard,
    TermsCard,
    PriceSurfaceCard,
  },
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
    snap: { type: Object as PropType<MintSnapshot>, required: true },
  },
  emits: ["changed"],
  data() {
    const c = this.snap.op?.mint?.controls || {};
    const u = priceUnit();
    return {
      source: (c.price_source as string) || "market",
      fixed:
        c.fixed_msat_per_pih != null
          ? round(c.fixed_msat_per_pih / u.msatPerPih)
          : (null as number | null),
      markup: (c.markup_bps ?? 0) / 100,
      busy: "",
      arStatus: null as ArStatus | null,
      arTimer: 0,
    };
  },
  mounted() {
    this.loadAr();
    this.arTimer = window.setInterval(this.loadAr, 30_000);
  },
  unmounted() {
    window.clearInterval(this.arTimer);
  },
  computed: {
    controls(): any {
      return this.snap.op?.mint?.controls || {};
    },
    price(): any {
      return this.snap.op?.mint?.price || {};
    },
    hasPriceSource(): boolean {
      return this.controls.price_source != null;
    },
    fixedUnit() {
      return priceUnit();
    },
    sourceOptions(): any[] {
      return [
        {
          label: "Market",
          value: "market",
          disable: !this.controls.market,
        },
        { label: "Rental", value: "rental" },
        { label: "Planned", value: "planned" },
        { label: "Fixed", value: "fixed" },
      ];
    },
    /** The typed fixed price in msat per PiH, or null if empty. */
    fixedMsat(): number | null {
      const v = Number(this.fixed);
      return this.fixed == null || (this.fixed as any) === "" || !(v > 0)
        ? null
        : v * this.fixedUnit.msatPerPih;
    },
    priceNote(): string {
      const c = this.controls;
      const name =
        c.market === "mrr"
          ? "MiningRigRentals"
          : c.market === "esplora"
          ? "recent blocks"
          : null;
      const fmt = (msat: number | null | undefined) =>
        msat != null
          ? `${(msat / this.fixedUnit.msatPerPih).toLocaleString(undefined, {
              maximumSignificantDigits: 4,
            })} ${this.fixedUnit.label}`
          : null;
      const m = fmt(c.market_msat_per_pih);
      const rental = () => {
        const r = fmt(c.rental_msat_per_pih);
        return r
          ? `Your running MRR rentals cost ${r} with MRR's fee, before markup. Your own rigs don't count.`
          : `No running MRR rental with a known cost: following ${
              name ?? "the fallback price"
            }.`;
      };
      if (this.source === "rental") return rental();
      if (this.source === "planned") {
        const p = fmt(c.planned_msat_per_pih);
        return `Each purchase is priced at what Automatic renting would pay, MRR's fee included, to finish it if redeemed at once${
          p ? ` (${p} for 1,000 PiH now)` : ""
        }, before markup. When it would rent nothing: ${rental()}`;
      }
      if (!name) return "This mine has no market source (HASHU_PRICE=fixed).";
      return this.source === "fixed"
        ? `Selling at your fixed price. The market (${name}) is ${
            m ?? "unavailable"
          } right now.`
        : `Following ${name}${
            m ? ` at ${m} before markup` : ", which has no fresh price now"
          }. Quotes already issued keep their price.`;
    },
    /** Hashprice now and the next difficulty epoch's estimate. */
    nextEpochRows(): [string, string][] {
      const n = this.controls.next_epoch;
      if (!n) return [["Next epoch", "Waiting for blocks"]];
      const u = this.fixedUnit;
      const price = (m: number | null | undefined) =>
        m != null
          ? `${(m / u.msatPerPih).toLocaleString(undefined, {
              maximumSignificantDigits: 4,
            })} ${u.label}`
          : "–";
      const d = Math.max(0, n.starts_at - Date.now() / 1000) / 86400;
      const when =
        d >= 1 ? `in ${d.toFixed(1)} d` : `in ${Math.round(d * 24)} h`;
      const pct = n.difficulty_change * 100;
      return [
        ["Now", price(n.hashprice_now_msat_per_pih)],
        [`Epoch ${n.epoch} (${when})`, price(n.hashprice_msat_per_pih)],
        ["Difficulty", `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`],
      ];
    },
    dirty(): boolean {
      const c = this.controls;
      const fixedChanged =
        this.hasPriceSource &&
        (this.fixedMsat == null
          ? false
          : c.fixed_msat_per_pih == null ||
            Math.abs(this.fixedMsat - c.fixed_msat_per_pih) >
              1e-6 * c.fixed_msat_per_pih);
      return (
        Math.round(Number(this.markup) * 100) !== (c.markup_bps ?? 0) ||
        (this.hasPriceSource && this.source !== c.price_source) ||
        fixedChanged
      );
    },
  },
  methods: {
    async loadAr() {
      try {
        this.arStatus = await call(this.mint, "/api/autorent");
      } catch {
        // An older mine, or renting not set up: no price grid.
        this.arStatus = null;
      }
    },
    fmtSats,
    async send(body: any, what: string, done: string) {
      this.busy = what;
      try {
        await call(this.mint, "/api/controls", { body });
        this.$q.notify({ message: done, position: "top" });
        this.$emit("changed");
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
    save() {
      const body: any = {
        markup_bps: Math.round(Number(this.markup) * 100),
      };
      if (this.hasPriceSource) {
        if (this.source === "fixed" && this.fixedMsat == null) {
          this.$q.notify({
            type: "negative",
            message: "Enter a fixed price first",
            position: "top",
          });
          return;
        }
        body.price_source = this.source;
        if (this.fixedMsat != null) body.fixed_msat_per_pih = this.fixedMsat;
      }
      this.send(body, "save", "Saved");
    },
  },
});
</script>
