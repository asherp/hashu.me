<template>
  <div v-if="pool && pool.available" data-testid="expired-pool">
    <div class="op-section-title">Expired epochs</div>
    <div class="op-card q-pa-md">
      <div class="row items-center no-wrap q-mb-sm">
        <div class="col text-body2">
          {{
            pool.on
              ? "When an epoch ends, its unredeemed hashes are mined into this pool and holders claim the ehash it pays."
              : "When an epoch ends, its vouchers convert 1:1 to the current epoch."
          }}
        </div>
        <q-toggle
          color="primary"
          :model-value="!!pool.on"
          aria-label="Mine expired epochs into a pool"
          :disable="!!busy"
          @update:model-value="toggle"
          data-testid="expired-pool-toggle"
        />
      </div>
      <div
        class="text-caption op-muted q-mb-md"
        data-testid="expired-pool-status"
      >
        {{ status }}
      </div>
      <q-input
        v-model="form.mint"
        outlined
        dense
        type="url"
        label="Pool mint URL"
        placeholder="https://mint.hashpool.dev"
        class="q-mb-sm"
        @update:model-value="dirty = true"
        data-testid="expired-pool-mint"
      />
      <q-input
        v-model="form.stratum"
        outlined
        dense
        label="Pool stratum URL"
        placeholder="stratum+tcp://host:port"
        class="q-mb-sm"
        @update:model-value="dirty = true"
        data-testid="expired-pool-stratum"
      />
      <q-input
        v-model="form.worker"
        outlined
        dense
        label="Worker"
        :placeholder="pool.default_worker || ''"
        :hint="pool.user ? `Username: ${pool.user}` : undefined"
        @update:model-value="dirty = true"
        data-testid="expired-pool-worker"
      />
      <q-btn
        v-if="pool.on"
        unelevated
        no-caps
        color="primary"
        class="q-mt-md"
        label="Save"
        :disable="!dirty"
        :loading="busy === 'save'"
        @click="save"
        data-testid="expired-pool-save"
      />
      <div
        class="text-caption q-mt-md"
        :class="pool.on ? 'op-muted' : 'text-warning'"
        data-testid="expired-pool-warning"
      >
        {{ warning }}
      </div>
      <div
        v-if="note"
        class="text-caption op-muted q-mt-sm"
        data-testid="expired-pool-note"
      >
        {{ note }}
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { call, type OperatorMint } from "../api";

type Sealed = {
  epoch: number;
  owed_tih: number;
  claimed_tih: number;
  settled: boolean;
};
/** `GET /api/expired-pool` (hashu #228 designated pool). */
export type ExpiredPool = {
  /** Epochs on: the mine can have a pool. */
  available: boolean;
  on: boolean;
  mint: string | null;
  stratum: string | null;
  worker: string | null;
  /** Where the setting comes from: the operator's or the environment's. */
  source: "settings" | "env" | null;
  default_worker?: string;
  user?: string | null;
  since_epoch?: number | null;
  current_epoch?: number | null;
  /** Unix seconds the current epoch is expected to end. */
  ends_at?: number | null;
  sealed?: Record<string, Sealed>;
  /** Why the pool mint can't change now. */
  mint_locked?: string | null;
};

function when(s: number): string {
  return new Date(s * 1000).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default defineComponent({
  name: "ExpiredPoolCard",
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
  },
  data() {
    return {
      pool: null as ExpiredPool | null,
      form: { mint: "", stratum: "", worker: "" },
      dirty: false,
      busy: "",
    };
  },
  computed: {
    sealed(): Sealed[] {
      return Object.values(this.pool?.sealed || {});
    },
    /** The current epoch and when it ends, as words. */
    current(): string {
      const p = this.pool;
      if (!p || p.current_epoch == null) return "the current epoch";
      return `epoch ${p.current_epoch}${
        p.ends_at ? `, ends about ${when(p.ends_at)}` : ""
      }`;
    },
    status(): string {
      const p = this.pool;
      if (!p) return "";
      const parts: string[] = [];
      if (p.on) {
        parts.push(
          p.since_epoch != null && p.since_epoch !== p.current_epoch
            ? `Sealing since epoch ${p.since_epoch}`
            : `Sealing from ${this.current}`
        );
      }
      const open = this.sealed.filter((s) => !s.settled).length;
      parts.push(
        this.sealed.length
          ? `${this.sealed.length} sealed${
              open ? `, ${open} still mining` : ""
            }`
          : "None sealed yet"
      );
      return parts.join(" · ");
    },
    warning(): string {
      if (this.pool?.on)
        return "Turning it off stops sealing epochs that end later: their vouchers convert 1:1 again. Epochs already sealed stay sealed, are still mined into the pool they were sealed into, and stay claimable.";
      return `Turning this on seals every epoch that ends from now on, starting with the current one (${this.current}). A sealed epoch's vouchers no longer redeem as hashrate or convert to a later epoch: what holders left unredeemed is mined into this pool, and they claim a share of the ehash it pays in the Hashu wallet. Stock Cashu wallets can't claim, and can't receive expired vouchers.`;
    },
    note(): string {
      const p = this.pool;
      if (!p) return "";
      const out: string[] = [];
      if (p.source === "env")
        out.push(
          "Set from HASHU_EXPIRED_POOL_* until you save here; what you save here wins from then on."
        );
      if (p.mint_locked)
        out.push(`The pool mint can't change yet: ${p.mint_locked}.`);
      return out.join(" ");
    },
  },
  mounted() {
    this.load();
  },
  methods: {
    show(v: ExpiredPool) {
      this.pool = v;
      this.form = {
        mint: v.mint || "",
        stratum: v.stratum || "",
        worker: v.worker || "",
      };
      this.dirty = false;
    },
    async load() {
      try {
        this.show(await call(this.mint, "/api/expired-pool"));
      } catch {
        // An older mine without the setting: the card stays hidden.
      }
    },
    async post(body: any, busy: string, done: string): Promise<boolean> {
      if (this.busy) return false;
      this.busy = busy;
      try {
        this.show(await call(this.mint, "/api/expired-pool", { body }));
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
    body() {
      return {
        on: true,
        mint: this.form.mint.trim(),
        stratum: this.form.stratum.trim(),
        worker: this.form.worker.trim(),
      };
    },
    toggle(on: boolean) {
      if (!on) {
        return this.post({ on: false }, "off", "Expired epochs: sealing off");
      }
      const body = this.body();
      if (!body.mint || !body.stratum) {
        this.$q.notify({
          type: "negative",
          message: "Enter the pool's mint URL and its stratum URL first.",
          position: "top",
        });
        return;
      }
      this.$q
        .dialog({
          title: "Seal expired epochs?",
          message: this.warning,
          cancel: { flat: true, noCaps: true },
          ok: { label: "Turn on", flat: true, noCaps: true },
        })
        .onOk(() =>
          this.post(body, "on", "Expired epochs: mined into the pool")
        );
    },
    save() {
      return this.post(this.body(), "save", "Saved");
    },
  },
});
</script>
