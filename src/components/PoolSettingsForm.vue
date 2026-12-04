<template>
  <div class="pool-settings-form q-gutter-y-md">
    <q-select
      v-model="hashuPoolId"
      :options="poolOptions"
      emit-value
      map-options
      outlined
      rounded
      :label="$t('RedeemPoolDialog.inputs.pool.label')"
      data-testid="pool-select"
    />
    <div
      v-if="hashpoolMintUrl"
      class="text-grey-5 text-caption"
      data-testid="pool-hashpool-note"
    >
      {{ $t("RedeemPoolDialog.hashpool_note", { mine: hashpoolHost }) }}
      <span v-if="hashpoolError" class="text-negative">{{
        hashpoolError
      }}</span>
    </div>
    <q-input
      v-if="hashuPoolId === otherPoolId"
      v-model="hashuPoolUrl"
      outlined
      rounded
      autocapitalize="off"
      autocorrect="off"
      spellcheck="false"
      :label="$t('RedeemPoolDialog.inputs.pool_url.label')"
      :hint="$t('RedeemPoolDialog.inputs.pool_url.hint')"
      :error="hashuPoolUrl.length > 0 && !poolUrlValid"
      :error-message="$t('RedeemPoolDialog.inputs.pool_url.invalid')"
      data-testid="pool-url"
    />
    <q-input
      v-model="workerInput"
      outlined
      rounded
      autocapitalize="off"
      autocorrect="off"
      spellcheck="false"
      :label="
        preset?.workerPrefix
          ? $t('RedeemPoolDialog.inputs.worker.address_label')
          : $t('RedeemPoolDialog.inputs.worker.label')
      "
      :placeholder="preset?.worker"
      :hint="preset?.hint"
      :error="!!preset?.workerPrefix && workerInput.length > 0 && !workerValid"
      :error-message="$t('RedeemPoolDialog.inputs.worker.invalid_address')"
      data-testid="pool-worker"
    />
    <div
      v-if="preset?.workerPrefix"
      class="text-grey-5 text-caption"
      data-testid="pool-worker-prefix"
    >
      {{
        $t("RedeemPoolDialog.inputs.worker.prefix_note", {
          prefix: shortPrefix,
        })
      }}
    </div>
    <q-input
      v-model="hashuWorkerPassword"
      outlined
      rounded
      autocapitalize="off"
      autocorrect="off"
      spellcheck="false"
      :label="$t('RedeemPoolDialog.inputs.password.label')"
      data-testid="pool-password"
    />
    <div v-if="guideUrl" class="text-caption">
      <a :href="guideUrl" target="_blank" rel="noopener" class="text-primary">
        {{ $t("RedeemPoolDialog.guide") }}
      </a>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapState, mapWritableState } from "pinia";
import { useMintsStore } from "src/stores/mints";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";
import { isHashpoolMintInfo } from "src/js/hashpool";
import { hashpoolMintFromPoolId, hashpoolPoolId } from "src/js/hashpool-miner";
import { getShortUrl } from "src/js/wallet-helpers";
import { useSettingsStore } from "src/stores/settings";
import {
  OTHER_POOL_ID,
  POOL_PRESETS,
  isStratumUrl,
  poolPreset,
  resolvePoolUrl,
  workerInputFor,
  workerNameFor,
  workerNameValid,
} from "src/js/hashu-redeem";
import { shortAddress } from "src/js/pool-accounts";
import { DEFAULT_MINT_URL } from "src/js/hashu";

/**
 * The pool and worker that redemptions send hashrate to. Edits save
 * straight to settings, so onboarding, Settings > Pool and the Redeem to
 * pool dialog all show the same choice.
 */
export default defineComponent({
  name: "PoolSettingsForm",
  props: {
    /** Mint whose pool guides to link; defaults to Hashu's own mint. */
    mintUrl: { type: String, default: "" },
  },
  data() {
    return { otherPoolId: OTHER_POOL_ID, hashpoolError: "" };
  },
  watch: {
    // A Hashpool mine fills in its stratum address and this wallet's
    // mining login, so the redeemed hashrate earns shares for this wallet.
    hashuPoolId: {
      immediate: true,
      async handler(id: string, oldId?: string) {
        const mintUrl = hashpoolMintFromPoolId(id);
        if (!mintUrl) {
          // Leaving Hashpool: don't send this wallet's mining key elsewhere.
          if (hashpoolMintFromPoolId(oldId)) {
            this.hashuPoolUrl = "";
            this.hashuWorkerName = "";
            this.hashuWorkerPassword = "";
            this.hashpoolError = "";
          }
          return;
        }
        try {
          const s = await useHashpoolMinerStore().stratum(mintUrl);
          if (this.hashuPoolId !== id) return;
          this.hashuPoolUrl = `stratum+tcp://${s.host}:${s.port}`;
          this.hashuWorkerName = s.user;
          this.hashuWorkerPassword = s.password;
          this.hashpoolError = "";
        } catch (e: any) {
          this.hashpoolError = e?.message || String(e);
        }
      },
    },
  },
  computed: {
    ...mapWritableState(useSettingsStore, [
      "hashuPoolId",
      "hashuPoolUrl",
      "hashuWorkerName",
      "hashuWorkerPassword",
    ]),
    ...mapState(useMintsStore, ["mints"]),
    /** Hashpool mines in this wallet: redeem there, shares come back here. */
    hashpoolOptions(): { label: string; value: string }[] {
      return (this.mints as any[])
        .filter((m) => isHashpoolMintInfo(m.info))
        .map((m) => ({
          label: this.$t("RedeemPoolDialog.inputs.hashpool_pool", {
            mine: getShortUrl(m.url),
          }),
          value: hashpoolPoolId(m.url),
        }));
    },
    /** The Hashpool mine the chosen pool belongs to, if it is one. */
    hashpoolMintUrl(): string {
      return hashpoolMintFromPoolId(this.hashuPoolId);
    },
    hashpoolHost(): string {
      return this.hashpoolMintUrl ? getShortUrl(this.hashpoolMintUrl) : "";
    },
    poolOptions() {
      return [
        ...this.hashpoolOptions,
        ...POOL_PRESETS.map((p) => ({ label: p.name, value: p.id })),
        {
          label: this.$t("RedeemPoolDialog.inputs.other_pool"),
          value: OTHER_POOL_ID,
        },
      ];
    },
    preset() {
      return poolPreset(this.hashuPoolId);
    },
    /** The worker field: for a pool with a fixed prefix (Rigly Block
     * Party), only the payout address after it. */
    workerInput: {
      get(): string {
        return workerInputFor(this.hashuPoolId, this.hashuWorkerName);
      },
      set(v: string) {
        this.hashuWorkerName = workerNameFor(this.hashuPoolId, v ?? "");
      },
    },
    workerValid(): boolean {
      return workerNameValid(this.hashuPoolId, this.hashuWorkerName);
    },
    shortPrefix(): string {
      return shortAddress(this.preset?.workerPrefix ?? "");
    },
    poolUrlValid(): boolean {
      return isStratumUrl(resolvePoolUrl(this.hashuPoolId, this.hashuPoolUrl));
    },
    guideUrl(): string {
      if (!this.preset) return "";
      const mint = (this.mintUrl || DEFAULT_MINT_URL).replace(/\/+$/, "");
      return `${mint}/redeem/${this.preset.id}.html`;
    },
  },
});
</script>
