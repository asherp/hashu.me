<template>
  <!-- hashu.me: adds a pool card. OCEAN, public-pool and Rigly Block
       Party take the payout address the redemptions mine to; Braiins
       takes a read-only token. -->
  <div data-testid="pool-account-form">
    <q-input
      v-if="needsAddress"
      rounded
      outlined
      autofocus
      v-model="address"
      data-testid="pool-account-address"
      :label="$t('PoolAccounts.form.address')"
      :hint="
        hasWorkerLabel
          ? $t('PoolAccounts.form.address_hint')
          : $t('PoolAccounts.form.address_hint_rigly')
      "
      class="q-mb-md mint-input"
      @keydown.enter.prevent="submit"
    />
    <template v-else>
      <q-input
        rounded
        outlined
        autofocus
        v-model="token"
        type="password"
        autocomplete="off"
        data-testid="pool-account-token"
        :label="$t('PoolAccounts.form.token')"
        class="q-mb-sm mint-input"
        @keydown.enter.prevent="submit"
      />
      <div class="text-caption text-grey-6 q-mb-md" data-testid="token-hint">
        {{ $t("PoolAccounts.form.token_hint") }}
      </div>
    </template>
    <div
      v-if="payoutIndex != null"
      class="text-caption text-grey-6 q-mb-sm"
      data-testid="pool-account-from-xpub"
    >
      {{ $t("PayoutXpub.from_xpub", { n: payoutIndex }) }}
    </div>
    <q-input
      v-if="hasWorkerLabel"
      rounded
      outlined
      dense
      v-model="worker"
      data-testid="pool-account-worker"
      :label="$t('PoolAccounts.form.worker')"
      class="q-mb-sm mint-input"
      @keydown.enter.prevent="submit"
    />
    <div class="text-caption text-grey-6 q-mb-sm">
      {{ $t(`PoolAccounts.form.privacy.${provider}`) }}
    </div>
    <div
      v-if="error"
      class="text-caption text-negative q-mb-sm"
      data-testid="pool-account-form-error"
    >
      {{ $t(`PoolAccounts.form.errors.${error}`) }}
    </div>
    <q-btn
      flat
      no-caps
      class="text-white"
      data-testid="pool-account-add"
      :disable="!canSubmit"
      @click="submit"
    >
      <q-icon name="add" size="20px" class="q-mr-sm" />
      <span>{{
        submitLabel || $t("PoolAccounts.form.add", { pool: poolLabel })
      }}</span>
    </q-btn>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { mapState } from "pinia";
import {
  type PoolProvider,
  accountFromPoolSetting,
  hasWorkerLabel,
  needsAddress,
  poolName,
} from "src/js/pool-accounts";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { useSettingsStore } from "src/stores/settings";
import { usePayoutXpubStore } from "src/stores/payoutXpub";

export default defineComponent({
  name: "PoolAccountForm",
  props: {
    provider: { type: String as PropType<PoolProvider>, required: true },
    /** Prefill from an auto pool card: the address and worker label the
     * wallet's redemptions mined to. */
    initialAddress: { type: String, default: "" },
    initialWorker: { type: String, default: "" },
    /** The button's text, where "Add <pool> card" doesn't fit. */
    submitLabel: { type: String, default: "" },
  },
  emits: ["added"],
  data() {
    return { address: "", token: "", worker: "hashu", error: "" };
  },
  computed: {
    ...mapState(useSettingsStore, ["hashuPoolId", "hashuWorkerName"]),
    ...mapState(usePayoutXpubStore, { payoutParsed: "parsed" }),
    needsAddress(): boolean {
      return needsAddress(this.provider);
    },
    hasWorkerLabel(): boolean {
      return hasWorkerLabel(this.provider);
    },
    poolLabel(): string {
      return poolName(this.provider);
    },
    /** The xpub index of the address typed, when it is the one the key
     * gave this pool. */
    payoutIndex(): number | null {
      if (!this.needsAddress || !this.payoutParsed) return null;
      const store = usePayoutXpubStore();
      return store.isDerived(this.provider, this.address)
        ? store.indexFor(this.provider)
        : null;
    },
    canSubmit(): boolean {
      return this.needsAddress
        ? this.address.trim().length > 0
        : this.token.trim().length > 0;
    },
  },
  watch: {
    provider: {
      immediate: true,
      handler() {
        this.error = "";
        this.prefill();
      },
    },
  },
  methods: {
    /** The auto card's pool, else the redemption pool in Settings when
     * it is this pool. */
    prefill() {
      if (this.initialAddress) {
        this.address = this.initialAddress;
        if (this.initialWorker) this.worker = this.initialWorker;
        return;
      }
      const s = accountFromPoolSetting(this.hashuPoolId, this.hashuWorkerName);
      if (s && s.provider === this.provider) {
        this.address = s.address;
        if (s.worker) this.worker = s.worker;
        return;
      }
      // Else the pool's address from the user's xpub, if they set one.
      if (this.needsAddress) {
        this.address = usePayoutXpubStore().addressFor(this.provider) ?? "";
      }
    },
    submit() {
      if (!this.canSubmit) return;
      const res = usePoolAccountsStore().add({
        provider: this.provider,
        ...(this.needsAddress
          ? { address: this.address }
          : { token: this.token }),
        worker: this.hasWorkerLabel ? this.worker : "",
      });
      if (typeof res === "string") {
        this.error = res;
        return;
      }
      this.error = "";
      this.address = "";
      this.token = "";
      this.$emit("added", res);
    },
  },
});
</script>
