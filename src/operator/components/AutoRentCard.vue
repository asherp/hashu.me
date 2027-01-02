<template>
  <div v-if="d" class="op-card q-pa-md q-mt-md" data-testid="autorent">
    <div class="row items-center no-wrap q-mb-sm">
      <div class="text-subtitle2 col">Automatic renting</div>
      <q-badge outline color="grey-7" :label="pill" data-testid="ar-pill" />
    </div>
    <div class="text-body2 op-muted q-mb-sm">
      Rents rigs for the base and for waiting redemptions. Each rental waits for
      your OK unless Auto purchase is on.
    </div>

    <div class="ar-kv text-body2 q-mb-sm">
      <template v-for="row in rows" :key="row[0]">
        <div class="op-muted">{{ row[0] }}</div>
        <div class="text-right" :class="row[2] ? 'text-negative' : ''">
          {{ row[1] }}
        </div>
      </template>
    </div>

    <div class="row q-col-gutter-sm items-end">
      <div class="col-6 col-sm-3">
        <q-input
          v-model.number="form.max_sats_per_day"
          outlined
          dense
          type="number"
          min="0"
          label="Budget, sats a day"
          @update:model-value="dirty = true"
          data-testid="ar-budget"
        />
      </div>
      <div class="col-6 col-sm-3">
        <q-input
          v-model.number="form.lanes"
          outlined
          dense
          type="number"
          min="0"
          max="10"
          label="Base rigs"
          @update:model-value="dirty = true"
        />
      </div>
      <div class="col-6 col-sm-3">
        <q-input
          v-model.number="form.max_sats_per_rental"
          outlined
          dense
          type="number"
          min="0"
          label="Most per rental, sats"
          @update:model-value="dirty = true"
        />
      </div>
    </div>
    <div class="q-mt-sm">
      <div class="text-caption">
        Finish within <b>{{ fmtFinish(form.finish_within_hours) }}</b>
      </div>
      <q-slider
        v-model="finishPos"
        :min="finishPosOf(minFinish)"
        :max="FINISH_STEPS"
        :step="1"
        aria-label="Finish within"
        data-testid="ar-finish"
      />
      <div class="row justify-between text-caption op-muted">
        <span>{{ fmtFinish(minFinish) }}</span
        ><span>24 h</span>
      </div>
    </div>
    <div class="text-caption op-muted q-mt-xs" data-testid="ar-finish-note">
      Base rigs (if any) take half the budget, best value first, so small
      orders sell at hashprice. The rest rents the cheapest rigs that finish each redemption
      within that time. Plans count a rental as mining once rented.
    </div>
    <q-btn
      outline
      no-caps
      class="q-mt-sm"
      label="Save"
      :loading="busy === 'limits'"
      @click="saveLimits"
      data-testid="ar-save"
    />

    <div class="row q-col-gutter-sm items-end q-mt-sm">
      <div class="col-12 col-sm-6">
        <q-input
          v-model="pool.url"
          outlined
          dense
          label="Pool"
          placeholder="stratum+tcp://host:port"
          spellcheck="false"
          @update:model-value="dirty = true"
        />
      </div>
      <div class="col-6 col-sm-3">
        <q-input
          v-model="pool.user"
          outlined
          dense
          label="Worker prefix"
          spellcheck="false"
          @update:model-value="dirty = true"
        />
      </div>
      <div class="col-6 col-sm-3">
        <q-input
          v-model="pool.pass"
          outlined
          dense
          :type="shownPass == null ? 'password' : 'text'"
          autocomplete="off"
          label="Password"
          stack-label
          :placeholder="
            d?.pool?.pass_auto
              ? 'set by the mine'
              : d?.pool?.pass_set
              ? 'saved'
              : ''
          "
          @update:model-value="dirty = true"
          data-testid="ar-pass"
        >
          <template #append>
            <q-icon
              name="content_copy"
              class="cursor-pointer q-mr-xs"
              @click="copyPass"
              data-testid="ar-copy"
            />
            <q-icon
              :name="shownPass == null ? 'visibility' : 'visibility_off'"
              class="cursor-pointer"
              @click="togglePass"
              data-testid="ar-show"
            />
          </template>
        </q-input>
      </div>
    </div>
    <div class="text-caption op-muted q-mt-xs">
      Filled in from the mine. Save only to change them.
    </div>
    <q-btn
      outline
      no-caps
      class="q-mt-sm"
      label="Save pool"
      :loading="busy === 'pool'"
      @click="savePool"
      data-testid="ar-pool"
    />
    <q-btn
      v-if="d?.pool?.pass_set && d?.pool?.pass_auto === false"
      flat
      no-caps
      class="q-mt-sm q-ml-sm"
      label="Use the mine's password"
      :loading="busy === 'reset'"
      @click="resetPass"
      data-testid="ar-reset-pass"
    />

    <q-toggle
      class="q-mt-sm"
      :model-value="!!d?.settings?.auto"
      label="Auto purchase"
      :disable="!d || !!busy"
      @update:model-value="setAuto"
      data-testid="ar-auto"
    />

    <div class="text-caption text-weight-bold op-muted q-mt-md q-mb-xs">
      To rent
    </div>
    <q-list separator>
      <q-item
        v-for="x in proposals"
        :key="x.worker || x.kind + x.lane"
        class="q-px-none"
      >
        <q-item-section>
          <q-item-label>{{ arFor(x) }}</q-item-label>
          <template v-if="x.outcome === 'propose'">
            <q-item-label caption
              >{{ fmtThs(x.ths) }} · {{ x.hours }} h ·
              <span class="text-mono">{{ x.worker }}</span></q-item-label
            >
            <q-item-label caption
              >{{ fmtSats(x.cost_sats) }} ·
              {{ Math.round(x.msat_per_pih) }} msat/PiH<template
                v-if="x.above_sale_price"
                >, above sale price</template
              ></q-item-label
            >
          </template>
          <q-item-label v-else caption class="text-negative"
            >{{ fmtThs(x.wanted_ths) }} wanted · {{ arStop(x) }}</q-item-label
          >
        </q-item-section>
        <q-item-section v-if="x.outcome === 'propose'" side>
          <span v-if="renting.has(x.worker)" class="op-muted">renting…</span>
          <q-btn
            v-else
            no-caps
            :unelevated="armed === x.worker"
            :outline="armed !== x.worker"
            color="primary"
            :label="
              armed === x.worker ? `Rent for ${fmtSats(x.cost_sats)}?` : 'Rent'
            "
            :disable="!!busy && busy !== x.worker"
            :loading="busy === x.worker"
            @click="rent(x.worker)"
            data-testid="ar-rent"
          />
        </q-item-section>
      </q-item>
      <q-item v-if="!proposals.length" class="q-px-none op-muted"
        >Nothing to rent.</q-item
      >
    </q-list>

    <div class="text-caption text-weight-bold op-muted q-mt-md q-mb-xs">
      Rentals
    </div>
    <q-list separator>
      <q-item
        v-for="x in d?.rentals || []"
        :key="x.id"
        class="q-px-none"
        :class="x.ended ? 'op-muted' : ''"
      >
        <q-item-section>
          <q-item-label
            >{{ fmtThs(x.ths) }} · {{ x.hours }} h<template v-if="x.avg_ths">
              · avg {{ fmtThs(x.avg_ths) }}</template
            ></q-item-label
          >
          <q-item-label caption>
            <template v-if="x.worker"
              ><span class="text-mono">{{ x.worker }}</span> ·
              {{ arFor(x.purpose) }}</template
            >
            <template v-else>{{ x.rig_name || `rental ${x.id}` }}</template
            >{{ arPlaced(x) }}
          </q-item-label>
          <q-item-label
            v-if="arLink(x)"
            caption
            :class="arLink(x)!.bad ? 'text-negative' : ''"
            data-testid="ar-link"
            >{{ arLink(x)!.text }}</q-item-label
          >
          <q-item-label v-if="x.start_ms" caption
            >{{ fmtTime(x.start_ms) }} ·
            {{ x.ended ? "ended" : `until ${fmtTime(x.end_ms)}` }}</q-item-label
          >
        </q-item-section>
        <q-item-section side>{{
          x.cost_sats != null ? fmtSats(x.cost_sats) : "–"
        }}</q-item-section>
      </q-item>
      <q-item v-if="!(d?.rentals || []).length" class="q-px-none op-muted">{{
        d?.has_key ? "None yet." : "Connect an MRR key to see rentals."
      }}</q-item>
    </q-list>

    <template v-if="refused.length">
      <div class="text-caption text-weight-bold op-muted q-mt-md q-mb-xs">
        Refused
      </div>
      <q-list separator>
        <q-item
          v-for="(x, i) in refused"
          :key="i"
          class="q-px-none"
          data-testid="ar-refused"
        >
          <q-item-section>
            <q-item-label>{{ arFor(x) }} · {{ fmtThs(x.ths) }}</q-item-label>
            <q-item-label caption
              >{{ fmtTime(x.at_ms) }} ·
              <span class="text-mono">{{ x.worker }}</span></q-item-label
            >
            <q-item-label caption class="text-negative">{{
              x.error
            }}</q-item-label>
          </q-item-section>
        </q-item>
      </q-list>
    </template>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { copyToClipboard } from "quasar";
import { call, type OperatorMint } from "../api";
import { fmtHashes, fmtSats, fmtThs, fmtTime } from "../format";
import {
  arBase,
  arFor,
  arForSale,
  arPill,
  arPlaced,
  arLink,
  arRunning,
  arPlacedCounts,
  arStop,
  finishAt,
  finishPosOf,
  fmtFinish,
  FINISH_STEPS,
  type ArStatus,
} from "../autorent";

/** How long a tapped Rent waits for the second tap. */
const ARM_MS = 6000;

export default defineComponent({
  name: "AutoRentCard",
  emits: ["status"],
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
  },
  data() {
    return {
      FINISH_STEPS,
      d: null as ArStatus | null,
      form: {
        lanes: 1,
        max_sats_per_rental: 0,
        max_sats_per_day: 0,
        finish_within_hours: 6,
      },
      pool: { url: "", user: "", pass: "" },
      /** The password as the mine sent it for Show; null while hidden. */
      shownPass: null as string | null,
      /** Typed but not saved: polls leave the fields alone. */
      dirty: false,
      /** Proposal whose Rent was tapped once. */
      armed: "",
      busy: "",
      timer: undefined as number | undefined,
      armTimer: undefined as number | undefined,
    };
  },
  computed: {
    /** Shortest finish target the mine takes (older mines: 18 min). */
    minFinish(): number {
      return this.d?.min_finish_within_hours || 0.3;
    },
    /** Finish within as a slider position (log scale, 1 min to 24 h). */
    finishPos: {
      get(): number {
        return finishPosOf(Number(this.form.finish_within_hours));
      },
      set(x: number) {
        this.form.finish_within_hours = Math.max(this.minFinish, finishAt(x));
        this.dirty = true;
      },
    },
    pill(): string {
      return this.d ? arPill(this.d) : "";
    },
    proposals(): any[] {
      return this.d?.proposals || [];
    },
    renting(): Set<string> {
      return new Set(this.d?.renting || []);
    },
    refused(): any[] {
      return (this.d?.log || []).filter((x) => x.outcome === "failed");
    },
    rows(): [string, string, boolean?][] {
      const d = this.d;
      if (!d) return [];
      const s = d.settings;
      const c = d.last_check;
      const rows: [string, string, boolean?][] = [
        ["Base", arBase(d)],
        ["Running", arRunning(d)],
        ...(arPlacedCounts(d)
          ? [["Placed", arPlacedCounts(d)] as [string, string]]
          : []),
        [
          "Spent, 24 h",
          `${(d.spent_24h_sats ?? 0).toLocaleString()} of ${fmtSats(
            s.max_sats_per_day
          )}`,
        ],
        [
          "Last check",
          c
            ? `${fmtHashes(c.backlog_tih)} waiting · needs ${fmtThs(
                c.need_ths
              )}, has ${fmtThs(c.have_ths)}`
            : "–",
        ],
      ];
      const forSale = arForSale(d);
      if (forSale) rows.splice(3, 0, ["For sale", forSale]);
      if (d.next_check_ms) rows.push(["Next check", fmtTime(d.next_check_ms)]);
      if (c?.budget_for_gap_sats)
        rows.push([
          "Redemptions",
          `Need a budget of about ${fmtSats(c.budget_for_gap_sats)} a day`,
          true,
        ]);
      if (!d.has_key) rows.push(["MRR key", "Connect one first"]);
      if (!d.pool?.ready)
        rows.push(["Pool", "Fill in the pool rentals mine into"]);
      if (d.paused_until_ms)
        rows.push([
          "Auto purchase",
          `Paused after a refusal until ${fmtTime(d.paused_until_ms)}`,
          true,
        ]);
      if (d.error) rows.push(["Error", d.error, true]);
      return rows;
    },
  },
  mounted() {
    this.load();
    this.timer = window.setInterval(this.load, 30_000);
  },
  beforeUnmount() {
    window.clearInterval(this.timer);
    window.clearTimeout(this.armTimer);
  },
  methods: {
    finishPosOf,
    fmtFinish,
    arFor,
    arPlaced,
    arLink,
    arStop,
    fmtSats,
    fmtThs,
    fmtTime,
    show(d: ArStatus) {
      this.d = d;
      this.$emit("status", d);
      if (this.dirty) return;
      const s = d.settings;
      this.form = {
        lanes: s.lanes,
        max_sats_per_rental: s.max_sats_per_rental,
        max_sats_per_day: s.max_sats_per_day,
        finish_within_hours: s.finish_within_hours,
      };
      this.pool = {
        url: d.pool?.url || "",
        user: d.pool?.user || "",
        // A shown password stays shown across polls.
        pass: this.shownPass ?? "",
      };
    },
    async load() {
      try {
        this.show(await call(this.mint, "/api/autorent"));
      } catch {
        // An older mine, or renting not set up: the card has nothing to show.
        this.d = null;
        this.$emit("status", null);
      }
    },
    async post(body: any, busy: string, done: string): Promise<boolean> {
      this.busy = busy;
      try {
        this.dirty = false;
        this.show(await call(this.mint, "/api/autorent", { body }));
        this.$q.notify({ message: done, position: "top" });
        return true;
      } catch (e: any) {
        this.$q.notify({
          type: "negative",
          message: e?.message || String(e),
          position: "top",
        });
        return false;
      } finally {
        this.busy = "";
      }
    },
    saveLimits() {
      const f = this.form;
      return this.post(
        {
          lanes: Number(f.lanes),
          max_sats_per_rental: Number(f.max_sats_per_rental),
          max_sats_per_day: Number(f.max_sats_per_day),
          finish_within_hours: Number(f.finish_within_hours),
        },
        "limits",
        "Saved"
      );
    },
    /** Show fetches the password from the mine; Hide clears it. */
    async togglePass() {
      if (this.shownPass != null) {
        this.shownPass = null;
        this.pool.pass = "";
        return;
      }
      try {
        const d = await call(this.mint, "/api/autorent?reveal=1");
        this.shownPass = d?.pool?.pass || "";
        this.pool.pass = this.shownPass as string;
      } catch (e: any) {
        this.$q.notify({
          type: "negative",
          message: e?.message || String(e),
          position: "top",
        });
      }
    },
    /** Copy the saved password (asks the mine for it). */
    async copyPass() {
      try {
        const d = await call(this.mint, "/api/autorent?reveal=1");
        await copyToClipboard(d?.pool?.pass || "");
        this.$q.notify({ message: "Password copied", position: "top" });
      } catch (e: any) {
        this.$q.notify({
          type: "negative",
          message: e?.message || String(e),
          position: "top",
        });
      }
    },
    /** A field left as the mine's value keeps following the mine. */
    async savePool() {
      const p = this.d?.pool || {};
      const own = (v: string, d?: string | null) =>
        v.trim() === (d || "") ? "" : v.trim();
      const pool: any = {
        url: own(this.pool.url, p.default_url),
        user: own(this.pool.user, p.default_user),
      };
      const pass = this.pool.pass;
      if (pass && !(p.pass_auto && pass === this.shownPass)) pool.pass = pass;
      const ok = await this.post({ pool }, "pool", "Pool saved");
      this.shownPass = null;
      this.pool.pass = "";
      return ok;
    },
    /** Drop the typed password: rentals use the one the mine made. */
    async resetPass() {
      const ok = await this.post(
        { pool: { pass: "" } },
        "reset",
        "Using the mine's password"
      );
      this.shownPass = null;
      this.pool.pass = "";
      return ok;
    },
    setAuto(on: boolean) {
      return this.post(
        { auto: on },
        "auto",
        on ? "Auto purchase on" : "Auto purchase off"
      );
    },
    /** First tap shows the cost on the button; a second within 6 s rents. */
    rent(worker: string) {
      if (this.armed !== worker) {
        this.armed = worker;
        window.clearTimeout(this.armTimer);
        this.armTimer = window.setTimeout(() => {
          if (this.armed === worker) this.armed = "";
        }, ARM_MS);
        return;
      }
      this.armed = "";
      return this.post({ rent: worker }, worker, "Rented");
    },
  },
});
</script>

<style scoped>
.ar-kv {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 4px 12px;
}
</style>
