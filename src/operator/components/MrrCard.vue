<template>
  <div class="op-card q-pa-md" data-testid="mrr-account">
    <div class="row items-center justify-between q-mb-sm">
      <div class="text-subtitle2">Account</div>
      <q-badge :color="pill.color" :label="pill.label" data-testid="mrr-pill" />
    </div>
    <q-list v-if="mrr.connected" data-testid="mrr-facts">
      <q-item v-for="row in facts" :key="row[0]" dense class="q-px-none">
        <q-item-section class="op-muted">{{ row[0] }}</q-item-section>
        <q-item-section
          side
          :class="
            row[0] === 'Last sync' && cap.mrr_error ? 'text-negative' : ''
          "
          >{{ row[1] }}</q-item-section
        >
      </q-item>
    </q-list>
    <q-list
      v-if="mrr.connected"
      separator
      class="q-mt-sm"
      data-testid="mrr-rentals"
    >
      <q-item
        v-for="r in rentals"
        :key="r.id"
        class="q-px-none"
        :class="r.hours_left > 0 ? '' : 'op-muted'"
        data-testid="mrr-rental"
      >
        <q-item-section>
          <q-item-label>{{ r.label || r.id }}</q-item-label>
          <q-item-label caption>
            MRR {{ r.id
            }}<template v-if="workers[r.id]?.length">
              · <span class="op-mono">{{ workers[r.id].join(", ") }}</span>
            </template>
          </q-item-label>
        </q-item-section>
        <q-item-section side class="text-right">
          <q-item-label>{{ fmtThs(r.ths) }}</q-item-label>
          <q-item-label caption>
            {{
              r.hours_left > 0
                ? `${fmtDuration(r.hours_left * 3600)} left`
                : "ended"
            }}
            · {{ fmtHashes(r.tih_left) }}
          </q-item-label>
        </q-item-section>
      </q-item>
      <q-item v-if="!rentals.length" class="q-px-none op-muted">
        No active rentals. Rigs rented to this mine show here.
      </q-item>
    </q-list>
    <div class="text-body2 op-muted q-mt-sm">
      {{
        mrr.connected
          ? "Paste a new key and secret to switch accounts."
          : "Paste an MRR API key and secret (MRR → Account → API Keys). The mine checks them, then keeps them. The secret is never shown again."
      }}
    </div>
    <div class="row q-col-gutter-sm q-mt-xs">
      <div class="col-12 col-sm-6">
        <q-input
          v-model="key"
          outlined
          dense
          label="API key"
          autocomplete="off"
          spellcheck="false"
          data-testid="mrr-key"
        />
      </div>
      <div class="col-12 col-sm-6">
        <q-input
          v-model="secret"
          outlined
          dense
          type="password"
          label="API secret"
          autocomplete="new-password"
          data-testid="mrr-secret"
        />
      </div>
      <div class="col-12">
        <q-input
          v-model="ids"
          outlined
          dense
          label="Only these rental ids (optional)"
          autocomplete="off"
          spellcheck="false"
          @update:model-value="idsDirty = true"
          @keyup.enter="save"
          data-testid="mrr-ids"
        />
      </div>
    </div>
    <div class="row q-gutter-sm q-mt-sm">
      <q-btn
        unelevated
        no-caps
        color="primary"
        :label="mrr.connected ? 'Save' : 'Connect'"
        :disable="!!busy"
        :loading="busy === 'save'"
        @click="save"
        data-testid="mrr-save"
      />
      <q-btn
        v-if="mrr.connected && running.length"
        outline
        no-caps
        label="Name workers by rental"
        :disable="!!busy"
        :loading="busy === 'name'"
        @click="nameWorkers"
        data-testid="mrr-name"
      />
      <q-btn
        v-if="mrr.connected"
        flat
        no-caps
        color="negative"
        label="Disconnect"
        :disable="!!busy"
        @click="disconnect"
        data-testid="mrr-off"
      />
    </div>
    <div
      v-if="named"
      class="text-caption op-muted q-mt-sm"
      data-testid="mrr-name-note"
    >
      {{ named }}
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { call, type OperatorMint } from "../api";
import type { MintSnapshot } from "../store";
import { fmtAgo, fmtDuration, fmtHashes, fmtThs } from "../format";

type Named = { id: string; result: string; error?: string };

/** "2 named · 1 kept · 1 failed: …" from `POST /api/mrr/name-workers`. */
export function namedSummary(list: Named[]): string {
  const n = (k: string) => list.filter((x) => x.result === k).length;
  const failed = list.filter((x) => x.result === "failed");
  return [
    `${n("named")} named`,
    n("already") ? `${n("already")} kept` : "",
    n("no_pool_here") ? `${n("no_pool_here")} not on this mine` : "",
    failed.length ? `${failed.length} failed: ${failed[0].error}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export default defineComponent({
  name: "MrrCard",
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
    snap: { type: Object as PropType<MintSnapshot>, required: true },
  },
  emits: ["changed"],
  data() {
    return {
      key: "",
      secret: "",
      ids: "",
      idsDirty: false,
      busy: "",
      named: "",
    };
  },
  computed: {
    cap(): any {
      return this.snap.op?.capacity || {};
    },
    mrr(): any {
      return this.snap.op?.mrr || {};
    },
    workers(): Record<string, string[]> {
      return this.mrr.workers || {};
    },
    rentals(): any[] {
      return (this.cap.rentals || []).filter((r: any) => r.source === "mrr");
    },
    running(): any[] {
      return this.rentals.filter((r) => r.hours_left > 0);
    },
    pill(): { label: string; color: string } {
      const c = this.cap;
      if (!this.mrr.connected)
        return { label: "not connected", color: "grey-7" };
      if (c.mrr_error) return { label: "sync error", color: "negative" };
      return c.mrr_synced_ms
        ? { label: "synced", color: "positive" }
        : { label: "syncing…", color: "primary" };
    },
    facts(): [string, string][] {
      const m = this.mrr;
      const c = this.cap;
      const ths = this.running.reduce((a, r) => a + (r.ths || 0), 0);
      return [
        [
          "API key",
          `…${String(m.key_hint || "").replace(/^…/, "")} · ${
            m.source === "gui" ? "set here" : "from MRR_API_KEY"
          }`,
        ],
        [
          "Rentals counted",
          m.rental_ids?.length ? m.rental_ids.join(", ") : "all active",
        ],
        [
          "Last sync",
          c.mrr_error
            ? c.mrr_error
            : c.mrr_synced_ms
            ? fmtAgo(c.mrr_synced_ms)
            : "waiting…",
        ],
        ["Running", `${this.running.length} · ${fmtThs(ths)}`],
      ];
    },
  },
  watch: {
    "mrr.rental_ids": {
      immediate: true,
      handler(v: any) {
        if (!this.idsDirty) this.ids = (v || []).join(", ");
      },
    },
  },
  methods: {
    fmtDuration,
    fmtHashes,
    fmtThs,
    fail(e: any) {
      this.$q.notify({
        type: "negative",
        message: e?.message || String(e),
        position: "top",
      });
    },
    async post(body: any, done: string): Promise<boolean> {
      this.busy = "save";
      try {
        await call(this.mint, "/api/mrr", { body });
        this.$q.notify({ message: done, position: "top" });
        this.$emit("changed");
        return true;
      } catch (e: any) {
        this.fail(e);
        return false;
      } finally {
        this.busy = "";
      }
    },
    async save() {
      if (this.busy) return;
      const key = this.key.trim();
      const secret = this.secret.trim();
      const ids = this.ids
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
      if (!key && !secret && !this.mrr.connected)
        return this.fail("Enter the API key and secret");
      if (!key !== !secret) return this.fail("Enter both the key and secret");
      // The secret leaves the page either way.
      this.secret = "";
      const ok = await this.post(
        key ? { key, secret, rental_ids: ids } : { rental_ids: ids },
        key ? "MRR key saved" : "Rentals saved"
      );
      if (ok) {
        this.key = "";
        this.idsDirty = false;
      }
    },
    disconnect() {
      this.$q
        .dialog({
          title: "Disconnect MRR?",
          message:
            "Rental capacity stops counting now, and stays off after a restart even if MRR_API_KEY is set.",
          cancel: { flat: true, noCaps: true },
          ok: {
            label: "Disconnect",
            color: "negative",
            flat: true,
            noCaps: true,
          },
        })
        .onOk(() => this.post({ disconnect: true }, "MRR disconnected"));
    },
    nameWorkers() {
      this.$q
        .dialog({
          title: "Name workers by rental?",
          message:
            "On MRR, each rental sharing a worker here gets its own name (hashu.mrr → hashu.mrr-accio-lumos), so the chart shows each one. Passwords and other pools stay. MRR may reconnect those rigs.",
          cancel: { flat: true, noCaps: true },
          ok: { label: "Name them", flat: true, noCaps: true },
        })
        .onOk(async () => {
          this.busy = "name";
          try {
            const r = await call(this.mint, "/api/mrr/name-workers", {
              body: {},
            });
            this.named = namedSummary(r?.rentals || []);
            this.$emit("changed");
          } catch (e: any) {
            this.fail(e);
          } finally {
            this.busy = "";
          }
        });
    },
  },
});
</script>
