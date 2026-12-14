<template>
  <div v-if="state === 'ready' && shown.length" data-testid="terms-card">
    <div class="op-section-title">Seller and terms</div>
    <div class="op-card q-pa-md">
      <div v-for="f in shown" :key="f.key" class="q-mb-sm">
        <q-input
          v-model="draft[f.key]"
          outlined
          dense
          :label="f.label"
          :placeholder="f.env_value ?? ''"
          stack-label
          spellcheck="false"
          autocomplete="off"
          :data-testid="`terms-${f.key}`"
          :hint="hint(f)"
        >
          <template #append>
            <q-btn
              flat
              round
              dense
              icon="close"
              size="sm"
              :disable="f.saved == null && !draft[f.key]"
              :aria-label="`Use the environment's ${f.label}`"
              :data-testid="`terms-clear-${f.key}`"
              @click="clear(f.key)"
            />
          </template>
        </q-input>
      </div>
      <div class="row justify-end q-mt-md">
        <q-btn
          unelevated
          no-caps
          color="primary"
          label="Save"
          :disable="!changed"
          :loading="busy"
          data-testid="terms-save"
          @click="save"
        />
      </div>
      <div class="text-caption op-muted q-mt-md">
        The checkout names the seller, and the terms the mine serves are filled
        in with these. Each starts as its environment variable; a value saved
        here wins, and × goes back to the environment's. Changes apply at once,
        so give holders the notice your terms promise first.
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { ApiError, call, type OperatorMint } from "../api";

/** One value as `GET /api/terms` lists it. */
export type TermsField = {
  key: string;
  label: string;
  env: string;
  env_value: string | null;
  saved: string | null;
  value: string | null;
  source: "env" | "saved" | "unset";
  used: boolean;
};

export default defineComponent({
  name: "TermsCard",
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
  },
  data() {
    return {
      /** loading → ready; missing: a mine from before this setting. */
      state: "loading" as "loading" | "ready" | "missing",
      fields: [] as TermsField[],
      /** What's typed per value: the saved value, or blank for the env's. */
      draft: {} as Record<string, string>,
      busy: false,
    };
  },
  computed: {
    /** Values the served terms use, and any set at all. */
    shown(): TermsField[] {
      return this.fields.filter((f) => f.used || f.value != null);
    },
    /** Values whose typed text differs from what's saved; null clears. */
    changes(): Record<string, string | null> {
      const out: Record<string, string | null> = {};
      for (const f of this.fields) {
        const v = (this.draft[f.key] ?? "").trim();
        if (v !== (f.saved ?? "")) out[f.key] = v === "" ? null : v;
      }
      return out;
    },
    changed(): boolean {
      return Object.keys(this.changes).length > 0;
    },
  },
  mounted() {
    this.load();
  },
  methods: {
    hint(f: TermsField): string {
      if (f.source === "saved")
        return `Set here. ${f.env}: ${f.env_value ?? "unset"}`;
      return f.source === "env" ? `From ${f.env}` : `Unset (${f.env})`;
    },
    show(v: any) {
      this.state = "ready";
      this.fields = Array.isArray(v?.fields) ? v.fields : [];
      this.draft = Object.fromEntries(
        this.fields.map((f) => [f.key, f.saved ?? ""])
      );
    },
    async load() {
      try {
        this.show(await call(this.mint, "/api/terms"));
      } catch (e) {
        if (e instanceof ApiError && (e.status === 404 || e.status === 405))
          this.state = "missing";
      }
    },
    async post(set: Record<string, string | null>) {
      this.busy = true;
      try {
        this.show(await call(this.mint, "/api/terms", { body: { set } }));
        this.$q.notify({ message: "Terms values saved", position: "top" });
      } catch (e: any) {
        this.$q.notify({
          type: "negative",
          message: e?.message || String(e),
          position: "top",
        });
      } finally {
        this.busy = false;
      }
    },
    save() {
      if (!this.changed || this.busy) return;
      return this.post(this.changes);
    },
    clear(key: string) {
      const f = this.fields.find((x) => x.key === key);
      if (f?.saved == null) {
        this.draft[key] = "";
        return;
      }
      return this.post({ [key]: null });
    },
  },
});
</script>
