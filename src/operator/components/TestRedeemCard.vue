<template>
  <div class="op-card q-pa-md" data-testid="test-redeem">
    <div class="text-body2 op-muted">
      Issue hashes without a payment to rehearse a redemption. They are real
      vouchers: owed until redeemed.
    </div>
    <div class="row q-col-gutter-sm items-start q-mt-xs">
      <div class="col-12 col-sm-6">
        <q-input
          v-model.number="pih"
          outlined
          dense
          type="number"
          min="0"
          step="any"
          label="Amount (PiH)"
          :hint="availText"
          data-testid="test-amount"
        />
      </div>
      <div class="col-12 col-sm-6">
        <q-btn
          unelevated
          no-caps
          color="primary"
          label="Issue test hashes"
          :disable="!canMint || !!busy"
          :loading="busy === 'mint'"
          @click="mintTest"
          data-testid="test-mint"
        />
      </div>
    </div>
    <div
      v-if="frame"
      class="op-test-qr q-mt-md"
      v-html="frame"
      data-testid="test-qr"
    />
    <q-input
      v-model="token"
      outlined
      dense
      autogrow
      class="q-mt-md op-mono"
      label="Token"
      spellcheck="false"
      data-testid="test-token"
    >
      <template #append>
        <q-btn
          v-if="token"
          flat
          dense
          round
          icon="content_copy"
          @click="copy"
          data-testid="test-copy"
        />
      </template>
    </q-input>
    <q-input
      v-model="pool"
      outlined
      dense
      class="q-mt-sm"
      label="Pool"
      placeholder="stratum+tcp://pool:3333"
      spellcheck="false"
      data-testid="test-pool"
    />
    <div class="row q-col-gutter-sm q-mt-none">
      <div class="col-12 col-sm-6">
        <q-input
          v-model="worker"
          outlined
          dense
          label="Worker"
          placeholder="you.rig1"
          spellcheck="false"
          data-testid="test-worker"
        />
      </div>
      <div class="col-12 col-sm-6">
        <q-input
          v-model="password"
          outlined
          dense
          label="Password (optional)"
          autocomplete="off"
          data-testid="test-password"
        />
      </div>
    </div>
    <div class="row items-center q-gutter-sm q-mt-sm">
      <q-btn
        unelevated
        no-caps
        color="primary"
        label="Redeem to this pool"
        :disable="!canRedeem || !!busy"
        :loading="busy === 'redeem'"
        @click="redeem"
        data-testid="test-redeem-btn"
      />
      <span class="text-caption op-muted" data-testid="test-note">{{
        note
      }}</span>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { copyToClipboard } from "quasar";
import { call, type OperatorMint } from "../api";
import type { MintSnapshot } from "../store";
import { fmtHashes } from "../format";

/** The mine's cap on one test mint (`MAX_TEST_MINT_TIH`). */
export const MAX_TEST_MINT_TIH = 4_194_304;
/** Animated QR: one part every this long, as on the dashboard. */
const FRAME_MS = 250;

const POOL_KEY = "hashu.operator.testPool";
const WORKER_KEY = "hashu.operator.testWorker";

export default defineComponent({
  name: "TestRedeemCard",
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
    snap: { type: Object as PropType<MintSnapshot>, required: true },
  },
  /** `redeemed`: the new redemption's id. */
  emits: ["changed", "redeemed"],
  data() {
    return {
      pih: 4 as number | string,
      token: "",
      frames: [] as string[],
      at: 0,
      timer: 0 as any,
      pool: localStorage.getItem(POOL_KEY) || "",
      worker: localStorage.getItem(WORKER_KEY) || "",
      password: "",
      busy: "",
      note: "",
    };
  },
  computed: {
    tih(): number {
      return Math.floor(Number(this.pih) * 1024) || 0;
    },
    available(): number | null {
      const a = this.snap.op?.capacity?.available_tih;
      return a == null ? null : Number(a);
    },
    limit(): number {
      return Math.min(MAX_TEST_MINT_TIH, this.available ?? Infinity);
    },
    canMint(): boolean {
      return this.tih >= 1 && this.tih <= this.limit;
    },
    availText(): string {
      if (this.available === 0) return "Nothing left to sell. Restock first.";
      if (this.tih > this.limit) return `Only ${fmtHashes(this.limit)} left.`;
      return this.available == null
        ? "Not capped"
        : `${fmtHashes(this.available)} left to sell`;
    },
    canRedeem(): boolean {
      return !!(this.token.trim() && this.pool.trim() && this.worker.trim());
    },
    frame(): string {
      const f = this.frames[this.at % (this.frames.length || 1)] || "";
      // Only the mine's own QR drawings.
      return /^\s*<svg[\s>]/i.test(f) ? f : "";
    },
  },
  beforeUnmount() {
    clearInterval(this.timer);
  },
  methods: {
    fail(e: any) {
      this.$q.notify({
        type: "negative",
        message: e?.message || String(e),
        position: "top",
      });
    },
    showQr(frames: string[]) {
      clearInterval(this.timer);
      this.frames = frames || [];
      this.at = 0;
      if (this.frames.length > 1)
        this.timer = setInterval(() => this.at++, FRAME_MS);
    },
    async mintTest() {
      if (!this.canMint || this.busy) return;
      this.busy = "mint";
      try {
        const r = await call(this.mint, "/api/test-mint", {
          body: { amount_tih: this.tih },
        });
        this.token = r.token;
        this.showQr(r.token_qr);
        this.note = `Issued ${fmtHashes(r.amount_tih)}.`;
        this.$emit("changed");
      } catch (e: any) {
        this.fail(e);
      } finally {
        this.busy = "";
      }
    },
    copy() {
      copyToClipboard(this.token).then(() =>
        this.$q.notify({ message: "Token copied", position: "top" })
      );
    },
    async redeem() {
      if (!this.canRedeem || this.busy) return;
      this.busy = "redeem";
      localStorage.setItem(POOL_KEY, this.pool.trim());
      localStorage.setItem(WORKER_KEY, this.worker.trim());
      try {
        const r = await call(this.mint, "/api/test-redeem", {
          body: {
            token: this.token.trim(),
            pool_url: this.pool.trim(),
            worker_name: this.worker.trim(),
            worker_password: this.password,
          },
        });
        this.token = "";
        this.showQr([]);
        this.note = `Redeeming ${fmtHashes(r.amount_tih)}.`;
        this.$emit("redeemed", r.redemption_id);
        this.$emit("changed");
      } catch (e: any) {
        // A refused redemption hands the vouchers back.
        if (e?.body?.refund_token) this.token = e.body.refund_token;
        this.fail(e);
      } finally {
        this.busy = "";
      }
    },
  },
});
</script>

<style lang="scss">
.op-test-qr {
  width: max-content;
  max-width: 100%;
  margin-left: auto;
  margin-right: auto;
  padding: 8px;
  background: #fff;
  border-radius: 10px;
  line-height: 0;
  svg {
    width: 220px;
    height: 220px;
  }
}
</style>
