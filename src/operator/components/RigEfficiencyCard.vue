<template>
  <div v-if="state !== 'missing'" data-testid="rig-efficiency">
    <div class="op-section-title">Energy</div>
    <div class="op-card q-pa-md">
      <div class="op-energy-now q-mb-md">
        <div data-testid="eff-now">
          <div class="op-tile-label">Efficiency now</div>
          <div class="op-energy-value">{{ fmtJ(current.j_per_th) }}</div>
        </div>
        <div data-testid="eff-watts">
          <div class="op-tile-label">Power now</div>
          <div class="op-energy-value">{{ fmtW(current.watts) }}</div>
        </div>
      </div>
      <div class="text-caption op-muted q-mb-md" data-testid="eff-status">
        {{ status }}
      </div>

      <q-list bordered separator class="rounded-borders">
        <q-item v-if="!rows.length">
          <q-item-section class="op-muted" data-testid="eff-none">
            No rigs seen yet. Add a worker by name below.
          </q-item-section>
        </q-item>
        <q-item v-for="r in rows" :key="r.worker" data-testid="eff-rig">
          <q-item-section>
            <q-item-label class="op-mono op-eff-worker">{{
              r.worker
            }}</q-item-label>
            <q-item-label caption>
              {{
                r.hashrate_hs == null
                  ? "Not mining now"
                  : fmtRate(r.hashrate_hs)
              }}<template v-if="rigWatts(r) != null">
                · {{ fmtW(rigWatts(r)) }}</template
              >
            </q-item-label>
          </q-item-section>
          <q-item-section side>
            <q-input
              v-model="draft[r.worker]"
              outlined
              dense
              type="number"
              step="0.1"
              :min="min"
              :max="max"
              :placeholder="rigPlaceholder(r)"
              suffix="J/TH"
              class="op-eff-input"
              :aria-label="`J/TH for ${r.worker}`"
              :data-testid="`eff-input-${r.worker}`"
            />
          </q-item-section>
        </q-item>
      </q-list>
      <div class="row justify-end q-mt-sm">
        <q-btn
          unelevated
          no-caps
          color="primary"
          label="Save"
          :disable="!changed"
          :loading="busy === 'save'"
          data-testid="eff-save"
          @click="save"
        />
      </div>

      <div class="text-subtitle2 q-mt-md">Other worker</div>
      <div class="row q-col-gutter-sm items-start">
        <div class="col">
          <q-input
            v-model="addWorker"
            outlined
            dense
            label="Worker name"
            spellcheck="false"
            autocomplete="off"
            data-testid="eff-add-worker"
          />
        </div>
        <div class="col-auto">
          <q-input
            v-model="addJ"
            outlined
            dense
            type="number"
            step="0.1"
            :min="min"
            :max="max"
            label="J/TH"
            class="op-eff-input"
            data-testid="eff-add-j"
            @keyup.enter="add"
          />
        </div>
        <div class="col-auto">
          <q-btn
            unelevated
            no-caps
            color="primary"
            label="Add"
            :disable="!addWorker.trim() || addJ === ''"
            :loading="busy === 'add'"
            data-testid="eff-add"
            @click="add"
          />
        </div>
      </div>
      <div class="text-caption op-muted q-mt-md">
        The mine measures hashrate, not power. State each rig's efficiency and
        the mine publishes its own, weighted by hashrate, so wallets can show
        hashes as energy. A rig can state its own in its password:
        <span class="op-mono">jth=17.5</span> (J/TH) or
        <span class="op-mono">w=3250</span> (watts); a number typed here wins. A
        blank rig stating none has no efficiency: nothing is assumed, and the
        mine reports none until every rig filling its orders has one.
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { ApiError, call, type OperatorMint } from "../api";
import { fmtJ, fmtRate, fmtW } from "../format";

/** A rig as `GET /api/rig-efficiency` lists it. */
export type EffRig = {
  worker: string;
  j_per_th: number | null;
  /** What the rig states for itself (`jth=`, or `w=` over its rate); `j_per_th` wins. */
  rig_j_per_th?: number | null;
  /** Watts the rig states for itself (`w=`). */
  rig_watts?: number | null;
  hashrate_hs: number | null;
};

/** The mine's current efficiency (`/v1/hashu/efficiency`). */
export type EffNow = {
  j_per_th: number | null;
  watts: number | null;
  rigs?: number;
  rigs_stated?: number;
};

const EMPTY: EffNow = { j_per_th: null, watts: null };

export default defineComponent({
  name: "RigEfficiencyCard",
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
  },
  emits: ["current"],
  data() {
    return {
      /** loading → ready; missing: the mine has no rig efficiency (older). */
      state: "loading" as "loading" | "ready" | "missing",
      rows: [] as EffRig[],
      current: { ...EMPTY } as EffNow,
      min: 0.1,
      max: 1000,
      /** What's typed per worker, as text. */
      draft: {} as Record<string, string | number>,
      addWorker: "",
      addJ: "" as string | number,
      busy: "",
      timer: 0 as number,
      /** Stated values the inputs were last filled from. */
      lastStated: {} as Record<string, number | null>,
    };
  },
  computed: {
    /** Workers whose typed J/TH differs from what's stated. */
    changes(): Record<string, number | null> {
      const out: Record<string, number | null> = {};
      for (const r of this.rows) {
        const v = this.parse(this.draft[r.worker]);
        if (v !== (r.j_per_th ?? null)) out[r.worker] = v;
      }
      return out;
    },
    changed(): boolean {
      return Object.keys(this.changes).length > 0;
    },
    status(): string {
      const c = this.current;
      if (c.j_per_th != null)
        return "Every rig filling orders has a stated efficiency.";
      if (!c.rigs) return "No rig is mining now, so the mine reports none.";
      return `${c.rigs_stated ?? 0} of ${
        c.rigs
      } rigs mining now have a stated efficiency. The mine reports none until all do.`;
    },
  },
  mounted() {
    this.load();
    this.timer = window.setInterval(this.load, 10_000);
  },
  beforeUnmount() {
    window.clearInterval(this.timer);
  },
  methods: {
    fmtRate,
    fmtJ,
    fmtW,
    /** Typed text → J/TH, null for blank, NaN when not a number. */
    parse(v: string | number | undefined): number | null {
      if (v === "" || v == null) return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : NaN;
    },
    /** The rig's own figure, greyed in its box: J/TH (from w= over its rate), or watts with no rate yet. */
    rigPlaceholder(r: EffRig): string {
      if (r.rig_j_per_th != null)
        return `${Number(r.rig_j_per_th.toPrecision(3))} (rig)`;
      if (r.rig_watts != null) return `${r.rig_watts} W (rig)`;
      return "none";
    },
    /** A rig's draw at its efficiency (typed, else the rig's own), from its measured rate. */
    rigWatts(r: EffRig): number | null {
      if (r.j_per_th == null && r.rig_watts != null && r.hashrate_hs != null)
        return r.rig_watts;
      const j = r.j_per_th ?? r.rig_j_per_th ?? null;
      if (j == null || r.hashrate_hs == null) return null;
      return (r.hashrate_hs / 1e12) * j;
    },
    show(v: any) {
      this.state = "ready";
      this.rows = Array.isArray(v?.rigs) ? v.rigs : [];
      this.current = { ...EMPTY, ...(v?.current || {}) };
      if (typeof v?.j_per_th_min === "number") this.min = v.j_per_th_min;
      if (typeof v?.j_per_th_max === "number") this.max = v.j_per_th_max;
      this.$emit("current", this.current);
    },
    /** Fill the inputs from what's stated, keeping anything being typed. */
    resetDraft(force = false) {
      const next: Record<string, string | number> = {};
      for (const r of this.rows) {
        const typed = this.draft[r.worker];
        const keep =
          !force &&
          typed !== undefined &&
          this.parse(typed) !== (this.lastStated[r.worker] ?? null);
        next[r.worker] = keep ? typed : r.j_per_th ?? "";
      }
      this.draft = next;
      this.lastStated = Object.fromEntries(
        this.rows.map((r) => [r.worker, r.j_per_th ?? null])
      );
    },
    async load() {
      if (this.busy || document.visibilityState !== "visible") return;
      try {
        this.show(await call(this.mint, "/api/rig-efficiency"));
        this.resetDraft();
      } catch (e) {
        // 404/405: a mine from before rig efficiency. Other errors: the
        // page-level poll reports them; keep what's shown.
        if (e instanceof ApiError && (e.status === 404 || e.status === 405)) {
          this.state = "missing";
          this.$emit("current", { ...EMPTY });
          window.clearInterval(this.timer);
        }
      }
    },
    async post(set: Record<string, number | null>, busy: string) {
      for (const [w, j] of Object.entries(set)) {
        if (j != null && Number.isNaN(j)) {
          this.fail(`J/TH for ${w} must be a number`);
          return false;
        }
      }
      this.busy = busy;
      try {
        this.show(
          await call(this.mint, "/api/rig-efficiency", { body: { set } })
        );
        this.resetDraft(true);
        this.$q.notify({ message: "Efficiency saved", position: "top" });
        return true;
      } catch (e: any) {
        this.fail(e?.message || String(e));
        return false;
      } finally {
        this.busy = "";
      }
    },
    fail(message: string) {
      this.$q.notify({ type: "negative", message, position: "top" });
    },
    save() {
      if (!this.changed || this.busy) return;
      return this.post(this.changes, "save");
    },
    async add() {
      const w = this.addWorker.trim();
      const j = this.parse(this.addJ);
      if (!w || j == null || this.busy) return;
      if (await this.post({ [w]: j }, "add")) {
        this.addWorker = "";
        this.addJ = "";
      }
    },
  },
});
</script>

<style lang="scss">
.op-energy-now {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}
.op-energy-value {
  font-size: 1.4rem;
  font-weight: 600;
}
.op-eff-input {
  width: 130px;
}
.operator-app .op-eff-worker {
  word-break: break-all;
}
</style>
