<template>
  <div v-if="state && state.available" data-testid="rig-secret">
    <div class="op-section-title">Rig secret</div>
    <div class="op-card q-pa-md">
      <div data-testid="rig-secret-status">{{ status }}</div>

      <div
        v-if="shown"
        class="row items-center no-wrap q-mt-md op-rig-secret-shown"
        data-testid="rig-secret-shown"
      >
        <span class="op-mono op-fact-mono col">pw={{ shown }}</span>
        <q-btn
          flat
          round
          dense
          icon="content_copy"
          aria-label="Copy rig secret"
          data-testid="rig-secret-copy"
          @click="copy"
        />
      </div>
      <div v-if="shown" class="text-caption op-muted q-mt-xs">
        Shown once. Add it to each rig's password.
      </div>

      <div
        v-if="state.previous_secret_rigs > 0"
        class="row items-center no-wrap q-mt-md"
        data-testid="rig-secret-previous"
      >
        <span class="col">{{ previousText }}</span>
        <q-btn
          flat
          dense
          no-caps
          color="negative"
          label="Drop old secret"
          :disable="!!busy"
          :loading="busy === 'drop'"
          data-testid="rig-secret-drop"
          @click="drop"
        />
      </div>

      <q-input
        v-if="typing"
        v-model="typed"
        class="q-mt-md"
        outlined
        dense
        autofocus
        type="password"
        label="New secret"
        autocomplete="off"
        spellcheck="false"
        :error="!!typedError"
        :error-message="typedError"
        hide-bottom-space
        data-testid="rig-secret-input"
      />

      <div class="row justify-end q-gutter-sm q-mt-md">
        <q-btn
          v-if="state.source === 'settings' && state.env"
          flat
          no-caps
          label="Use env"
          :disable="!!busy"
          :loading="busy === 'clear'"
          data-testid="rig-secret-clear"
          @click="clear"
        />
        <q-btn
          v-if="!typing"
          flat
          no-caps
          label="Type one"
          :disable="!!busy"
          data-testid="rig-secret-type"
          @click="typing = true"
        />
        <q-btn
          v-else
          flat
          no-caps
          label="Save"
          :disable="!typed.trim() || !!typedError || !!busy"
          :loading="busy === 'secret'"
          data-testid="rig-secret-save"
          @click="saveTyped"
        />
        <q-btn
          unelevated
          no-caps
          color="primary"
          label="Generate"
          :disable="!!busy"
          :loading="busy === 'generate'"
          data-testid="rig-secret-generate"
          @click="generate"
        />
      </div>
      <div class="text-caption op-muted q-mt-md">{{ note }}</div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { copyToClipboard } from "quasar";
import { call, type OperatorMint } from "../api";

/** `GET /api/rig-secret`. Never carries the secret or its hash. */
export type RigSecret = {
  available: boolean;
  set: boolean;
  source: "settings" | "env" | null;
  env: boolean;
  previous_secret_rigs: number;
  /** Only in the answer that set it. */
  secret?: string;
};

type Busy = "" | "generate" | "secret" | "clear" | "drop";

export default defineComponent({
  name: "RigSecretCard",
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
  },
  /** `secret`: the new secret, for Add worker, this session only. */
  emits: ["secret"],
  data() {
    return {
      state: null as RigSecret | null,
      /** The secret just set; kept in memory only, never stored. */
      shown: "",
      typing: false,
      typed: "",
      busy: "" as Busy,
    };
  },
  computed: {
    status(): string {
      const s = this.state;
      if (!s?.set) return "None: any rig may fill orders.";
      return s.source === "env"
        ? "Set by HASHU_OPERATOR_SECRET_SHA256."
        : "Set here.";
    },
    previousText(): string {
      const n = this.state?.previous_secret_rigs || 0;
      return `${n} rig${n === 1 ? "" : "s"} still on the old secret`;
    },
    note(): string {
      return this.state?.set
        ? "Only rigs with pw=<secret> fill orders. Rigs on the old secret stay until they reconnect."
        : "With a secret, only rigs with pw=<secret> fill orders.";
    },
    typedError(): string {
      const t = this.typed.trim();
      if (!t) return "";
      if (/[\s,]/.test(t)) return "No spaces or commas";
      if (t.length < 12 || t.length > 128) return "12 to 128 characters";
      return "";
    },
  },
  mounted() {
    this.load();
  },
  methods: {
    show(v: RigSecret) {
      const { secret, ...rest } = v || ({} as RigSecret);
      this.state = rest as RigSecret;
      if (secret) {
        this.shown = secret;
        this.$emit("secret", secret);
      }
    },
    async load() {
      try {
        this.show(await call(this.mint, "/api/rig-secret"));
      } catch {
        // A mine from before this setting, or offline: no card.
      }
    },
    async post(body: Record<string, unknown>, busy: Busy, done: string) {
      this.busy = busy;
      try {
        this.show(await call(this.mint, "/api/rig-secret", { body }));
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
    /** Closing an open mine moves its rigs off at once: ask first. */
    confirmClose(): Promise<boolean> {
      if (this.state?.set) return Promise.resolve(true);
      return new Promise((resolve) => {
        this.$q
          .dialog({
            title: "Set a rig secret?",
            message: "Rigs without it stop filling orders now.",
            cancel: true,
          })
          .onOk(() => resolve(true))
          .onCancel(() => resolve(false))
          .onDismiss(() => resolve(false));
      });
    },
    async generate() {
      if (this.busy || !(await this.confirmClose())) return;
      await this.post({ generate: true }, "generate", "Rig secret set");
    },
    async saveTyped() {
      const secret = this.typed.trim();
      if (!secret || this.typedError || this.busy) return;
      if (!(await this.confirmClose())) return;
      if (await this.post({ secret }, "secret", "Rig secret set")) {
        this.typed = "";
        this.typing = false;
      }
    },
    clear() {
      if (this.busy) return;
      this.shown = "";
      this.$emit("secret", "");
      return this.post({ clear: true }, "clear", "Using the env secret");
    },
    drop() {
      if (this.busy) return;
      return this.post({ drop_previous: true }, "drop", "Old secret dropped");
    },
    copy() {
      copyToClipboard(`pw=${this.shown}`)
        .then(() =>
          this.$q.notify({ message: "Rig secret copied", timeout: 1500 })
        )
        .catch(() =>
          this.$q.notify({
            type: "negative",
            message: "Could not copy rig secret",
          })
        );
    },
  },
});
</script>

<style lang="scss">
.op-rig-secret-shown .op-fact-mono {
  word-break: break-all;
}
</style>
