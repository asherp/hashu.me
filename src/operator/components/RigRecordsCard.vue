<template>
  <div v-if="state !== 'missing'" data-testid="rig-records">
    <div class="op-section-title">Rig records</div>
    <div class="op-card q-pa-md">
      <div class="row q-col-gutter-sm items-start">
        <div class="col">
          <q-input
            v-model="draft"
            outlined
            dense
            type="number"
            step="1"
            :min="min"
            :max="max"
            label="Keep rig sessions"
            suffix="days"
            :placeholder="String(defaultDays)"
            data-testid="rigrec-days"
            @keyup.enter="save"
          />
        </div>
        <div class="col-auto">
          <q-btn
            unelevated
            no-caps
            color="primary"
            label="Save"
            :disable="!changed"
            :loading="busy"
            data-testid="rigrec-save"
            @click="save"
          />
        </div>
      </div>
      <div class="text-caption op-muted q-mt-md" data-testid="rigrec-note">
        Each rig's connect and disconnect times and the IP address it connected
        from are kept as an audit trail for disputes and operations, then
        deleted this many days after the session ends.
        <template v-if="keepDays === defaultDays"
          >This is the {{ defaultDays }}-day default the service terms
          state.</template
        ><template v-else
          >The service terms state {{ defaultDays }} days by default; tell your
          miners about the change.</template
        >
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { ApiError, call, type OperatorMint } from "../api";

/** `GET /api/rig-sessions`. */
export type RigSessions = {
  keep_days: number;
  default_days: number;
  min_days: number;
  max_days: number;
};

export default defineComponent({
  name: "RigRecordsCard",
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
  },
  data() {
    return {
      /** loading → ready; missing: a mine from before this setting. */
      state: "loading" as "loading" | "ready" | "missing",
      keepDays: 90,
      defaultDays: 90,
      min: 1,
      max: 3650,
      draft: "" as string | number,
      busy: false,
    };
  },
  computed: {
    /** The typed period, or NaN when it isn't a whole number. */
    typed(): number {
      if (this.draft === "" || this.draft == null) return NaN;
      const n = Number(this.draft);
      return Number.isInteger(n) ? n : NaN;
    },
    changed(): boolean {
      return this.draft !== "" && this.typed !== this.keepDays;
    },
  },
  mounted() {
    this.load();
  },
  methods: {
    show(v: Partial<RigSessions> | undefined) {
      this.state = "ready";
      if (typeof v?.keep_days === "number") this.keepDays = v.keep_days;
      if (typeof v?.default_days === "number")
        this.defaultDays = v.default_days;
      if (typeof v?.min_days === "number") this.min = v.min_days;
      if (typeof v?.max_days === "number") this.max = v.max_days;
      this.draft = this.keepDays;
    },
    async load() {
      try {
        this.show(await call(this.mint, "/api/rig-sessions"));
      } catch (e) {
        // 404/405: a mine from before this setting. Other errors: the
        // page-level poll reports them.
        if (e instanceof ApiError && (e.status === 404 || e.status === 405))
          this.state = "missing";
      }
    },
    fail(message: string) {
      this.$q.notify({ type: "negative", message, position: "top" });
    },
    async save() {
      if (!this.changed || this.busy) return;
      const days = this.typed;
      if (Number.isNaN(days)) return this.fail("Enter a whole number of days.");
      this.busy = true;
      try {
        this.show(
          await call(this.mint, "/api/rig-sessions", {
            body: { keep_days: days },
          })
        );
        this.$q.notify({
          message: `Rig sessions kept ${this.keepDays} days`,
          position: "top",
        });
      } catch (e: any) {
        this.fail(e?.message || String(e));
      } finally {
        this.busy = false;
      }
    },
  },
});
</script>
