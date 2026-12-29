<template>
  <!-- hashu.me: Pools > Add pool for a known pool. Like a miner's pool
       settings: a worker and its password. The worker shows on the
       pool's card; with no primary pool yet, it becomes the primary.
       Pool stats (an API token, or the payout address) are set later on
       the card's own settings page. -->
  <div data-testid="pool-add-form">
    <q-input
      rounded
      outlined
      autofocus
      v-model="worker"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      data-testid="pool-add-worker"
      :label="
        isRigly ? $t('PoolAccounts.add.address') : $t('PoolAccounts.add.worker')
      "
      :placeholder="placeholder"
      class="q-mb-md mint-input"
      @keydown.enter.prevent="submit"
    />
    <q-input
      rounded
      outlined
      v-model="password"
      autocomplete="off"
      data-testid="pool-add-password"
      :label="$t('PoolAccounts.add.password')"
      class="q-mb-sm mint-input"
      @keydown.enter.prevent="submit"
    />
    <div
      v-if="error"
      class="text-caption text-negative q-mb-sm"
      data-testid="pool-add-error"
    >
      {{ $t(`PoolAccounts.workers_edit.errors.${error}`) }}
    </div>
    <q-btn
      flat
      no-caps
      class="text-white"
      data-testid="pool-add-submit"
      :disable="!worker.trim()"
      @click="submit"
    >
      <q-icon name="add" size="20px" class="q-mr-sm" />
      <span>{{ $t("PoolAccounts.add.submit", { pool: poolLabel }) }}</span>
    </q-btn>
    <div class="text-caption q-mt-sm">
      <a
        :href="guideUrl"
        target="_blank"
        rel="noopener"
        class="text-primary"
        data-testid="pool-add-guide"
      >
        {{ $t("RedeemPoolDialog.guide") }}
      </a>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import {
  type PoolProvider,
  accountPoolUrl,
  isBtcAddress,
  needsAddress,
  poolChoiceFor,
  poolHost,
  poolName,
  riglyWorkerName,
  setDefaultPool,
  setSlotPassword,
  splitWorkerName,
} from "src/js/pool-accounts";
import { resolvePoolUrl } from "src/js/hashu-redeem";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { useSettingsStore } from "src/stores/settings";
import { usePayoutXpubStore } from "src/stores/payoutXpub";
import { useMintsStore } from "src/stores/mints";
import { DEFAULT_MINT_URL } from "src/js/hashu";

export default defineComponent({
  name: "PoolAddForm",
  props: {
    provider: { type: String as PropType<PoolProvider>, required: true },
  },
  emits: ["added"],
  data() {
    return { worker: "", password: "", error: "" };
  },
  computed: {
    isRigly(): boolean {
      return this.provider === "rigly";
    },
    poolUrl(): string {
      return accountPoolUrl({ id: "", provider: this.provider });
    },
    poolLabel(): string {
      return poolName(this.provider);
    },
    /** The mine's setup guide for this pool. */
    guideUrl(): string {
      const id = this.isRigly ? "rigly-block-party" : this.provider;
      const mints = useMintsStore();
      const mine =
        mints.activeUnit === "tih" && mints.activeMintUrl
          ? mints.activeMintUrl
          : DEFAULT_MINT_URL;
      return `${mine.replace(/\/+$/, "")}/redeem/${id}.html`;
    },
    placeholder(): string {
      if (this.isRigly) return "bc1q…";
      return needsAddress(this.provider) ? "bc1q….rig" : "username.rig";
    },
  },
  watch: {
    provider: {
      immediate: true,
      handler() {
        this.error = "";
        this.password = "";
        this.worker = this.prefill();
      },
    },
  },
  methods: {
    /** The account last used at this pool (or the primary pool's, when
     * it is this pool) and a dot, else the pool's address from the
     * user's xpub. */
    prefill(): string {
      const s = useSettingsStore() as any;
      const main = resolvePoolUrl(s.hashuPoolId, s.hashuPoolUrl ?? "");
      const past =
        usePoolAccountsStore().workersAt(this.poolUrl)[0] ??
        (poolHost(main) === poolHost(this.poolUrl) ? s.hashuWorkerName : "") ??
        "";
      if (this.isRigly) {
        return (
          (past && splitWorkerName(past).label) ||
          usePayoutXpubStore().addressFor(this.provider) ||
          ""
        );
      }
      const account =
        splitWorkerName(past).address ||
        (needsAddress(this.provider)
          ? usePayoutXpubStore().addressFor(this.provider)
          : "") ||
        "";
      return account ? `${account}.` : "";
    },
    submit() {
      let name = this.worker.trim().replace(/\.$/, "");
      if (this.isRigly) {
        if (!isBtcAddress(name)) {
          this.error = "address";
          return;
        }
        name = riglyWorkerName(name);
      } else if (
        needsAddress(this.provider) &&
        !isBtcAddress(splitWorkerName(name).address)
      ) {
        this.error = "address";
        return;
      }
      const pools = usePoolAccountsStore();
      const err = pools.addWorker(this.poolUrl, name, this.password.trim());
      if (err) {
        this.error = err;
        return;
      }
      const settings = useSettingsStore() as any;
      const password = this.password.trim();
      if (!(settings.hashuWorkerName ?? "").trim()) {
        // No primary pool yet: this one is it.
        setDefaultPool(
          settings,
          poolChoiceFor(this.poolUrl, name, pools.hashpoolStratums),
          password
        );
      } else {
        setSlotPassword(settings, this.poolUrl, name, password);
      }
      this.error = "";
      this.worker = "";
      this.password = "";
      this.$emit("added", { poolUrl: this.poolUrl, workerName: name });
    },
  },
});
</script>
