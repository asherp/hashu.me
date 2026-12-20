<template>
  <div v-if="pool && pool.available" data-testid="default-pool">
    <div class="op-section-title">Default pool</div>
    <div class="op-card q-pa-md">
      <q-input
        v-model="url"
        outlined
        dense
        label="Pool"
        stack-label
        :placeholder="pool.env?.url ?? 'stratum+ssl://host:port'"
        spellcheck="false"
        autocomplete="off"
        :hint="urlHint"
        data-testid="default-pool-url"
      />
      <q-input
        v-model="account"
        class="q-mt-md"
        outlined
        dense
        label="Account"
        stack-label
        placeholder="Rig's own"
        spellcheck="false"
        autocomplete="off"
        :hint="accountHint"
        data-testid="default-pool-account"
      />
      <div class="row justify-end q-gutter-sm q-mt-md">
        <q-btn
          v-if="pool.source === 'settings' && pool.env"
          flat
          no-caps
          label="Reset"
          :disable="!!busy"
          :loading="busy === 'reset'"
          data-testid="default-pool-reset"
          @click="reset"
        />
        <q-btn
          unelevated
          no-caps
          color="primary"
          label="Save"
          :disable="!changed || !url.trim() || !!busy"
          :loading="busy === 'save'"
          data-testid="default-pool-save"
          @click="save"
        />
      </div>
      <div class="text-caption op-muted q-mt-md">
        Rigs stay as they are. Idle rigs move at once.
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { call, type OperatorMint } from "../api";

/** `GET /api/default-pool`. */
export type DefaultPool = {
  available: boolean;
  url: string | null;
  account: string | null;
  source: "settings" | "env" | null;
  upstream: string | null;
  encrypted: boolean | null;
  env: { url: string; account?: string | null } | null;
};

/** The rig label a worker name shows under an account. */
export function exampleWorker(account: string, rig = "bitaxe"): string {
  return `${account}.${rig}`;
}

export default defineComponent({
  name: "DefaultPoolCard",
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
  },
  data() {
    return {
      pool: null as DefaultPool | null,
      url: "",
      account: "",
      busy: "" as "" | "save" | "reset",
    };
  },
  computed: {
    changed(): boolean {
      const p = this.pool;
      if (!p) return false;
      return (
        this.url.trim() !== (p.url ?? "") ||
        this.account.trim() !== (p.account ?? "")
      );
    },
    urlHint(): string {
      if (this.pool?.encrypted === false && !this.changed)
        return "Not encrypted";
      return this.pool?.source === "env" ? "From HASHU_UPSTREAM" : "";
    },
    accountHint(): string {
      const a = this.account.trim();
      return a ? `Your rigs mine as ${exampleWorker(a)}` : "";
    },
  },
  mounted() {
    this.load();
  },
  methods: {
    show(v: DefaultPool) {
      this.pool = v;
      this.url = v?.url ?? "";
      this.account = v?.account ?? "";
    },
    async load() {
      try {
        this.show(await call(this.mint, "/api/default-pool"));
      } catch {
        // A mine from before this setting, or offline: no card.
      }
    },
    async post(body: Record<string, unknown>, busy: "save" | "reset") {
      this.busy = busy;
      try {
        this.show(await call(this.mint, "/api/default-pool", { body }));
        this.$q.notify({ message: "Default pool saved", position: "top" });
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
      if (!this.changed || this.busy) return;
      const account = this.account.trim();
      return this.post(
        { url: this.url.trim(), account: account || null },
        "save"
      );
    },
    reset() {
      if (this.busy) return;
      return this.post({ reset: true }, "reset");
    },
  },
});
</script>
