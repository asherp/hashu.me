<template>
  <div v-if="pool && pool.available" data-testid="default-pool">
    <div class="op-section-title">Default pool</div>
    <div class="op-card q-pa-md">
      <q-btn-toggle
        v-if="pool.hashpool_available || pool.hashpool"
        v-model="kind"
        class="q-mb-md"
        dense
        unelevated
        no-caps
        size="sm"
        toggle-color="primary"
        :options="[
          { label: 'Pool', value: 'pool' },
          { label: 'Hashpool', value: 'hashpool' },
        ]"
        data-testid="default-pool-kind"
        @update:model-value="pick"
      />
      <q-input
        v-model="url"
        outlined
        dense
        label="Pool"
        stack-label
        :placeholder="
          kind === 'hashpool'
            ? hashpoolStratum
            : pool.env?.url ?? 'stratum+ssl://host:port'
        "
        spellcheck="false"
        autocomplete="off"
        :hint="urlHint"
        data-testid="default-pool-url"
      />
      <q-input
        v-if="kind === 'hashpool'"
        v-model="hashpoolMint"
        class="q-mt-md"
        outlined
        dense
        label="Mint"
        stack-label
        placeholder="https://mint.hashpool.dev"
        spellcheck="false"
        autocomplete="off"
        :hint="accountHint"
        data-testid="default-pool-mint"
      />
      <q-input
        v-else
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
      <div
        v-if="earned"
        class="text-caption q-mt-md"
        data-testid="default-pool-earned"
      >
        {{ earned }}
      </div>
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
          :disable="!changed || !ready || !!busy"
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
  /** The ehash pool's mint, when the default pool is one. */
  hashpool?: string | null;
  /** The mine can use an ehash pool (it keeps a store for it). */
  hashpool_available?: boolean;
  /** What idle rigs earned at each ehash pool (apart from customers'). */
  ehash?: {
    mint: string;
    earned: {
      held: Record<string, number>;
      converted_msat: number;
      conversions: number;
    };
  }[];
};

export const HASHPOOL_MINT = "https://mint.hashpool.dev";
export const HASHPOOL_STRATUM = "stratum+tcp://stratum.hashpool.dev:34256";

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
      kind: "pool" as "pool" | "hashpool",
      hashpoolMint: "",
      hashpoolStratum: HASHPOOL_STRATUM,
      busy: "" as "" | "save" | "reset",
    };
  },
  computed: {
    changed(): boolean {
      const p = this.pool;
      if (!p) return false;
      if (this.kind === "hashpool")
        return (
          !p.hashpool ||
          this.url.trim() !== (p.url ?? "") ||
          this.hashpoolMint.trim() !== p.hashpool
        );
      return (
        !!p.hashpool ||
        this.url.trim() !== (p.url ?? "") ||
        this.account.trim() !== (p.account ?? "")
      );
    },
    ready(): boolean {
      if (!this.url.trim()) return false;
      return this.kind === "pool" || !!this.hashpoolMint.trim();
    },
    earned(): string {
      const p = this.pool;
      const rows = (p?.ehash ?? []).filter(
        (r) =>
          r.mint === p?.hashpool ||
          Object.keys(r.earned.held).length > 0 ||
          r.earned.converted_msat > 0
      );
      if (!rows.length) return "";
      let held = 0;
      let msat = 0;
      for (const r of rows) {
        for (const n of Object.values(r.earned.held)) held += n;
        msat += r.earned.converted_msat;
      }
      const sats = Math.round(msat / 1000).toLocaleString();
      return `Earned: ${held.toLocaleString()} ehash unpaid · ${sats} sats converted`;
    },
    urlHint(): string {
      if (this.pool?.encrypted === false && !this.changed)
        return "Not encrypted";
      return this.pool?.source === "env" ? "From HASHU_UPSTREAM" : "";
    },
    accountHint(): string {
      if (this.kind === "hashpool") {
        const k = !this.changed ? this.pool?.account : "";
        return k
          ? `Your rigs mine as ${k.slice(0, 8)}…${k.slice(-4)}.<rig>`
          : "Mines under the mine's own key";
      }
      const a = this.account.trim();
      return a ? `Your rigs mine as ${a}.<rig>` : "";
    },
  },
  mounted() {
    this.load();
  },
  methods: {
    show(v: DefaultPool) {
      this.pool = v;
      this.kind = v?.hashpool ? "hashpool" : "pool";
      this.url = v?.url ?? "";
      this.account = v?.hashpool ? "" : v?.account ?? "";
      this.hashpoolMint = v?.hashpool ?? "";
    },
    /** Switch between a plain pool and Hashpool, from what is saved. */
    pick(kind: "pool" | "hashpool") {
      const p = this.pool;
      const saved = !!p?.hashpool;
      if (kind === "hashpool") {
        this.url = saved ? p?.url ?? "" : HASHPOOL_STRATUM;
        this.hashpoolMint = p?.hashpool || HASHPOOL_MINT;
      } else {
        this.url = saved ? "" : p?.url ?? "";
        this.account = saved ? "" : p?.account ?? "";
      }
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
      if (this.kind === "hashpool")
        return this.post(
          {
            hashpool: {
              mint: this.hashpoolMint.trim(),
              stratum: this.url.trim(),
            },
          },
          "save"
        );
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
