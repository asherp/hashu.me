<template>
  <div>
    <div class="op-section-title">NiceHash</div>
    <div class="op-card q-pa-md" data-testid="nicehash">
      <template v-if="older">
        <div class="text-body2 op-muted" data-testid="nicehash-older">
          This mine doesn't take a NiceHash key yet. Update it first.
        </div>
      </template>
      <template v-else>
        <div v-if="st.connected" class="text-body2" data-testid="nicehash-set">
          <div>
            Key …{{ hint }}
            <span class="op-muted">{{
              st.source === "gui" ? "set here" : "from NICEHASH_API_KEY"
            }}</span>
          </div>
          <div>
            Organization <span class="text-mono">{{ st.org_id }}</span>
          </div>
          <div
            :class="st.last_check?.error ? 'text-negative' : ''"
            data-testid="nicehash-check"
          >
            {{ checkLine }}
          </div>
        </div>
        <div v-else class="text-body2" data-testid="nicehash-unset">
          Not set.
        </div>
        <div class="text-body2 op-muted q-mt-sm">
          {{
            st.connected
              ? "The secret stays on the mine and is never shown again. Paste a new key, secret and organization ID to switch accounts."
              : "Paste a NiceHash API key, secret and organization ID (NiceHash → Settings → API keys). The mine checks them by reading the BTC balance, then keeps them. The secret is never shown again."
          }}
        </div>
        <div class="row q-col-gutter-sm q-mt-sm">
          <div class="col-12 col-sm-4">
            <q-input
              v-model="key"
              outlined
              dense
              label="API key"
              autocomplete="off"
              spellcheck="false"
              data-testid="nicehash-key"
            />
          </div>
          <div class="col-12 col-sm-4">
            <q-input
              v-model="secret"
              outlined
              dense
              type="password"
              label="API secret"
              autocomplete="new-password"
              data-testid="nicehash-secret"
            />
          </div>
          <div class="col-12 col-sm-4">
            <q-input
              v-model="orgId"
              outlined
              dense
              label="Organization ID"
              autocomplete="off"
              spellcheck="false"
              @keyup.enter="save"
              data-testid="nicehash-org"
            />
          </div>
        </div>
        <div class="row q-gutter-sm q-mt-sm">
          <q-btn
            unelevated
            no-caps
            color="primary"
            label="Save"
            :disable="!complete"
            :loading="busy === 'save'"
            @click="save"
            data-testid="nicehash-save"
          />
          <q-btn
            v-if="st.connected"
            outline
            no-caps
            label="Check balance"
            :loading="busy === 'check'"
            :disable="!!busy"
            @click="check"
            data-testid="nicehash-check-btn"
          />
          <q-btn
            v-if="st.connected"
            flat
            no-caps
            color="negative"
            label="Clear"
            :disable="!!busy"
            @click="clear"
            data-testid="nicehash-clear"
          />
        </div>
      </template>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { call, type OperatorMint } from "../api";
import { fmtAgo } from "../format";

type Check = {
  at_ms: number;
  balance?: { currency: string; available: number; total: number } | null;
  error?: string | null;
};

type Status = {
  connected: boolean;
  source?: "env" | "gui" | null;
  key_hint?: string | null;
  org_id?: string | null;
  last_check?: Check | null;
};

export default defineComponent({
  name: "NiceHashCard",
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
  },
  data() {
    return {
      st: { connected: false } as Status,
      /** A mine from before the NiceHash key: nothing to set. */
      older: false,
      key: "",
      secret: "",
      orgId: "",
      busy: "",
    };
  },
  computed: {
    hint(): string {
      return (this.st.key_hint || "").replace(/^…/, "");
    },
    complete(): boolean {
      return !!(this.key.trim() && this.secret.trim() && this.orgId.trim());
    },
    checkLine(): string {
      const c = this.st.last_check;
      if (!c) return "Balance not checked yet.";
      if (c.error) return `Check failed ${fmtAgo(c.at_ms)}: ${c.error}`;
      const b = c.balance!;
      return `${b.available} BTC available (${b.total} total), checked ${fmtAgo(
        c.at_ms,
      )}.`;
    },
  },
  mounted() {
    this.load();
  },
  methods: {
    async load() {
      try {
        this.st = await call(this.mint, "/api/nicehash");
      } catch {
        this.older = true;
      }
    },
    async post(body: any, busy: string, done: string): Promise<boolean> {
      this.busy = busy;
      try {
        this.st = await call(this.mint, "/api/nicehash", { body });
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
    async save() {
      if (!this.complete || this.busy) return;
      const body = {
        key: this.key.trim(),
        secret: this.secret.trim(),
        org_id: this.orgId.trim(),
      };
      // The secret leaves the page either way; only the key and org stay on
      // a refusal, to fix a typo.
      this.secret = "";
      if (await this.post(body, "save", "NiceHash key saved")) {
        this.key = "";
        this.orgId = "";
      }
    },
    check() {
      if (this.busy) return;
      return this.post({ check: true }, "check", "NiceHash balance checked");
    },
    clear() {
      this.$q
        .dialog({
          title: "Clear the NiceHash key?",
          message:
            "It stays cleared after a restart, even if NICEHASH_API_KEY is set.",
          cancel: { flat: true, noCaps: true },
          ok: { label: "Clear", color: "negative", flat: true, noCaps: true },
        })
        .onOk(() =>
          this.post({ clear: true }, "clear", "NiceHash key cleared"),
        );
    },
  },
});
</script>
