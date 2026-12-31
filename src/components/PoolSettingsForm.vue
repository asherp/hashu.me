<template>
  <div class="pool-settings-form q-gutter-y-md">
    <q-select
      v-model="selectedPool"
      :options="poolOptions"
      emit-value
      map-options
      outlined
      rounded
      :label="$t('RedeemPoolDialog.inputs.pool.label')"
      data-testid="pool-select"
    >
      <template v-if="hashpoolMintUrl" #label>
        {{ $t("RedeemPoolDialog.inputs.pool.label")
        }}<HelpChip
          :text="$t('RedeemPoolDialog.hashpool_note', { mine: hashpoolHost })"
          data-testid="pool-hashpool-note"
        />
      </template>
    </q-select>
    <div
      v-if="hashpoolMintUrl && hashpoolError"
      class="text-negative text-caption"
      data-testid="pool-hashpool-error"
    >
      {{ hashpoolError }}
    </div>
    <q-input
      v-if="selectedPool === otherPoolId"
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
    <div
      v-if="unlisted"
      class="text-negative text-caption"
      data-testid="pool-unlisted"
    >
      {{ $t("RedeemPoolDialog.inputs.pool.unlisted", { host: unlisted }) }}
    </div>
    <WorkerNameField
      v-model="workerInput"
      :options="workerOptions"
      @remove="removeWorker"
      @commit="restoreWorker"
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
      :error="!!preset?.workerPrefix && workerInput.length > 0 && !workerValid"
      :error-message="$t('RedeemPoolDialog.inputs.worker.invalid_address')"
      hide-bottom-space
      data-testid="pool-worker"
    >
      <template v-if="preset?.workerPrefix" #label>
        {{ $t("RedeemPoolDialog.inputs.worker.address_label")
        }}<HelpChip
          :text="
            $t('RedeemPoolDialog.inputs.worker.prefix_note', {
              prefix: shortPrefix,
            })
          "
          data-testid="pool-worker-prefix"
        />
      </template>
      <template v-else-if="preset?.hint" #label>
        {{ $t("RedeemPoolDialog.inputs.worker.label")
        }}<HelpChip :text="preset.hint" data-testid="pool-worker-help" />
      </template>
    </WorkerNameField>
    <div
      v-if="payoutIndex != null"
      class="text-grey-5 text-caption"
      data-testid="pool-worker-from-xpub"
    >
      {{ $t("PayoutXpub.from_xpub", { n: payoutIndex }) }}
    </div>
    <q-btn
      v-else-if="canUseXpub"
      flat
      dense
      no-caps
      color="primary"
      icon="key"
      :label="$t('PayoutXpub.use')"
      data-testid="pool-worker-use-xpub"
      @click="autofillPayout(true)"
    />
    <!-- On the redeem sheet the password comes from the pool card -->
    <q-input
      v-if="!onRedeem"
      v-model="hashuWorkerPassword"
      outlined
      rounded
      autocapitalize="off"
      autocorrect="off"
      spellcheck="false"
      :label="$t('RedeemPoolDialog.inputs.password.label')"
      data-testid="pool-password"
    />
    <div v-if="guideUrl && !onRedeem" class="text-caption">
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
import {
  hashpoolMintFromPoolId,
  hashpoolOptionLabels,
  hashpoolPoolId,
} from "src/js/hashpool-miner";
import { useSettingsStore } from "src/stores/settings";
import { usePriceStore } from "src/stores/price";
import {
  OTHER_POOL_ID,
  POOL_PRESETS,
  isStratumUrl,
  poolHost,
  poolListed,
  poolPreset,
  resolvePoolUrl,
  workerInputFor,
  workerNameFor,
  workerNameValid,
  workerOptionsFor,
} from "src/js/hashu-redeem";
import {
  addedPassword,
  poolChoiceFor,
  shortAddress,
  splitWorkerName,
} from "src/js/pool-accounts";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { usePayoutXpubStore } from "src/stores/payoutXpub";
import { payoutPoolKey } from "src/js/payout-xpub";
import { DEFAULT_MINT_URL } from "src/js/hashu";
import WorkerNameField from "src/components/WorkerNameField.vue";
import HelpChip from "src/components/HelpChip.vue";

/** A Hashpool mine's stratum address as host:port (the miner's own
 * settings, else stratum.<domain> on the usual port). */
function hashpoolStratumAddress(mintUrl: string): string {
  const s = useHashpoolMinerStore().minerSettings(mintUrl);
  return `${s.stratumHost}:${s.stratumPort}`;
}

/**
 * The pool and worker that redemptions send hashrate to. Edits save
 * straight to settings, so onboarding, Settings > Pool and the Redeem to
 * pool dialog all show the same choice.
 */
export default defineComponent({
  name: "PoolSettingsForm",
  components: { WorkerNameField, HelpChip },
  props: {
    /** Mint whose pool guides to link; defaults to Hashu's own mint. */
    mintUrl: { type: String, default: "" },
    /** On the redeem sheet: no password or setup guide (both live with
     * the pool cards); the worker's card password goes along. */
    onRedeem: { type: Boolean, default: false },
  },
  data() {
    return { otherPoolId: OTHER_POOL_ID, hashpoolError: "" };
  },
  watch: {
    // A Hashpool mine fills in its stratum address and this wallet's
    // mining login, so the redeemed hashrate earns shares for this wallet.
    selectedPool: {
      immediate: true,
      async handler(id: string, oldId?: string) {
        const mintUrl = hashpoolMintFromPoolId(id);
        // A Hashpool stratum saved as a typed-in URL (older wallets, or a
        // pool card made the main pool) is saved as that mine from now on.
        if (mintUrl && this.hashuPoolId !== id) this.hashuPoolId = id;
        if (!mintUrl) {
          // Leaving Hashpool: don't send this wallet's mining key elsewhere.
          if (hashpoolMintFromPoolId(oldId)) {
            this.hashuPoolUrl = "";
            this.hashuWorkerName = "";
            this.hashuWorkerPassword = "";
            this.hashpoolError = "";
          }
          this.fillCardWorker(oldId !== undefined && oldId !== id);
          this.autofillPayout();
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
    // A key pasted (or its address type changed) after the pool was
    // picked fills the payout address in too.
    payoutParsed() {
      this.autofillPayout();
    },
    payoutAddressType() {
      this.autofillPayout();
    },
  },
  computed: {
    ...mapState(usePayoutXpubStore, {
      payoutParsed: "parsed",
      payoutAddressType: "effectiveType",
      payoutAddresses: "addresses",
    }),
    ...mapWritableState(useSettingsStore, [
      "hashuPoolId",
      "hashuPoolUrl",
      "hashuWorkerName",
      "hashuWorkerPassword",
    ]),
    ...mapState(useMintsStore, ["mints"]),
    ...mapState(usePoolAccountsStore, ["hashpoolStratums", "workersAt"]),
    ...mapState(usePriceStore, ["hashuRedeemPools"]),
    /** Pools this mine redeems to; null: any pool. */
    listedPools(): string[] | null {
      return this.mintUrl ? this.hashuRedeemPools[this.mintUrl] ?? null : null;
    },
    /** The chosen pool's host when this mine doesn't redeem to it. */
    unlisted(): string {
      const url = resolvePoolUrl(this.hashuPoolId, this.hashuPoolUrl);
      if (!isStratumUrl(url) || poolListed(url, this.listedPools)) return "";
      return poolHost(url);
    },
    /** The picker's choice: a typed-in URL on a Hashpool mine's stratum
     * host is that mine. */
    selectedPool: {
      get(): string {
        if (this.hashuPoolId !== OTHER_POOL_ID) return this.hashuPoolId;
        const { poolId } = poolChoiceFor(
          this.hashuPoolUrl,
          this.hashuWorkerName,
          this.hashpoolStratums
        );
        return hashpoolMintFromPoolId(poolId) ? poolId : OTHER_POOL_ID;
      },
      set(v: string) {
        this.hashuPoolId = v;
      },
    },
    /** Hashpool mines in this wallet: redeem there, shares come back here. */
    hashpoolOptions(): { label: string; value: string }[] {
      const mints = (this.mints as any[]).filter((m) =>
        isHashpoolMintInfo(m.info)
      );
      const labels = hashpoolOptionLabels(
        this.$t("RedeemPoolDialog.inputs.hashpool_pool"),
        mints.map((m) => hashpoolStratumAddress(m.url))
      );
      return mints.map((m, i) => ({
        label: labels[i],
        value: hashpoolPoolId(m.url),
      }));
    },
    /** The Hashpool mine the chosen pool belongs to, if it is one. */
    hashpoolMintUrl(): string {
      return hashpoolMintFromPoolId(this.selectedPool);
    },
    /** Where the hashes go: the pool's stratum host:port, not its mint. */
    hashpoolHost(): string {
      return this.hashpoolMintUrl
        ? hashpoolStratumAddress(this.hashpoolMintUrl)
        : "";
    },
    /** Pools this mine redeems to (all of them without a list), and
     * the chosen one either way, so the picker shows it. */
    poolOptions() {
      const listed = this.listedPools;
      const keep = (id: string, url: string) =>
        id === this.selectedPool || poolListed(url, listed);
      return [
        ...this.hashpoolOptions.filter((o) =>
          keep(
            o.value,
            `stratum+tcp://${hashpoolStratumAddress(
              hashpoolMintFromPoolId(o.value)
            )}`
          )
        ),
        ...POOL_PRESETS.filter((p) => keep(p.id, p.url)).map((p) => ({
          label: p.name,
          value: p.id,
        })),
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
        const name = workerNameFor(this.hashuPoolId, v ?? "");
        if (name === this.hashuWorkerName) return;
        this.hashuWorkerName = name;
        if (this.onRedeem && !hashpoolMintFromPoolId(this.hashuPoolId)) {
          const store = usePoolAccountsStore();
          this.hashuWorkerPassword = addedPassword(
            store.addedWorkers,
            resolvePoolUrl(this.hashuPoolId, this.hashuPoolUrl),
            this.hashuWorkerName
          );
        }
      },
    },
    workerValid(): boolean {
      return workerNameValid(this.hashuPoolId, this.hashuWorkerName);
    },
    /** Worker names this wallet used at the chosen pool before, as the
     * field shows them (a prefixed pool: only names it would take). */
    workerOptions(): string[] {
      return workerOptionsFor(
        this.hashuPoolId,
        this.workersAt(resolvePoolUrl(this.hashuPoolId, this.hashuPoolUrl))
      );
    },
    shortPrefix(): string {
      return shortAddress(this.preset?.workerPrefix ?? "");
    },
    poolUrlValid(): boolean {
      return isStratumUrl(resolvePoolUrl(this.hashuPoolId, this.hashuPoolUrl));
    },
    /** The payout address in the worker field: the part before any
     * label (a prefixed pool's field holds only the address). */
    workerAddress(): string {
      return splitWorkerName(this.workerInput).address;
    },
    /** The xpub index of the address in the worker field, when it is the
     * one the key gave this pool. */
    payoutIndex(): number | null {
      // Recompute when the key or its addresses change.
      if (!this.payoutParsed || !this.payoutAddresses) return null;
      const store = usePayoutXpubStore();
      return store.isDerived(this.hashuPoolId, this.workerAddress)
        ? store.indexFor(this.hashuPoolId)
        : null;
    },
    /** A key is set and this pool is paid to an address. */
    canUseXpub(): boolean {
      return !!this.payoutParsed && !!payoutPoolKey(this.hashuPoolId);
    },
    guideUrl(): string {
      if (!this.preset) return "";
      const mint = (this.mintUrl || DEFAULT_MINT_URL).replace(/\/+$/, "");
      return `${mint}/redeem/${this.preset.id}.html`;
    },
  },
  methods: {
    /**
     * Fills the worker in from the pool's card: when the field is empty,
     * or (`switched`) the user picked another pool, whose card's worker
     * replaces the old pool's. A worker added with a password brings it.
     */
    fillCardWorker(switched: boolean) {
      if (!switched && this.hashuWorkerName.trim()) return;
      const store = usePoolAccountsStore();
      const url = resolvePoolUrl(this.hashuPoolId, this.hashuPoolUrl);
      const worker = store.cardWorkerAt(url);
      if (!worker || worker === this.hashuWorkerName) return;
      this.hashuWorkerName = worker;
      const own = addedPassword(store.addedWorkers, url, worker);
      if (own || switched) this.hashuWorkerPassword = own;
    },
    /** A removed name typed in again goes back on the list. */
    restoreWorker(input: string) {
      usePoolAccountsStore().unhideWorker(
        resolvePoolUrl(this.hashuPoolId, this.hashuPoolUrl),
        workerNameFor(this.hashuPoolId, input)
      );
    },
    /** Takes a past worker name off this pool's suggestions. */
    removeWorker(input: string) {
      usePoolAccountsStore().hideWorker(
        resolvePoolUrl(this.hashuPoolId, this.hashuPoolUrl),
        workerNameFor(this.hashuPoolId, input)
      );
    },
    /**
     * Fills in the pool's payout address from the user's xpub. Without
     * `force` only when the field is empty or holds another of the key's
     * addresses (switching pools), never over an address the user typed.
     */
    autofillPayout(force = false) {
      const store = usePayoutXpubStore();
      if (!store.parsed || !payoutPoolKey(this.hashuPoolId)) return;
      const current = this.workerAddress;
      if (!force && current && !store.ownsAddress(current)) return;
      const address = store.addressFor(this.hashuPoolId) as string;
      if (current === address) return;
      if (this.preset?.workerPrefix) {
        this.workerInput = address;
        return;
      }
      // The bare address: the mine names the worker after itself. A
      // label the user typed stays.
      const { label } = splitWorkerName(this.workerInput);
      this.workerInput = label ? `${address}.${label}` : address;
    },
  },
});
</script>
