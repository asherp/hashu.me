<template>
  <!-- hashu.me: the workers on a pool card, from this wallet's own
       redemption records: each worker name it redeemed to and the TiH
       sent there. Grouped by the account the pool pays; the account line
       is left out when it is the card's own account (shown above).
       On the primary card or a backup, tapping a worker makes that slot
       use it; the check marks the worker each slot uses.
       When editable and addable (the card's settings page), workers can
       be added (they lead the worker suggestions when redeeming) and
       removed (their TiH stays). -->
  <div
    v-if="groups.length || canAdd"
    class="q-pb-sm q-px-md"
    data-testid="pool-card-workers"
  >
    <div v-for="g in groups" :key="g.account" class="q-mb-xs">
      <div
        v-if="g.account !== owner"
        class="row items-center text-caption text-grey-6 q-px-sm"
        data-testid="pool-card-account"
      >
        <div class="col ellipsis">{{ short(g.account) }}</div>
        <div v-if="keyEhash" data-testid="pool-card-account-ehash">
          {{ ehashText(g.account) }}
        </div>
        <div v-else>{{ tih(g.tih) }}</div>
      </div>
      <div
        v-for="w in g.workers"
        :key="w.workerName"
        class="worker-row row items-center no-wrap q-px-sm"
        :class="{ 'is-default': isDefault(w), 'cursor-pointer': pickable }"
        :role="pickable ? 'button' : undefined"
        :aria-pressed="isDefault(w)"
        :aria-label="
          $t('PoolAccounts.default.pick_worker', { worker: w.workerName })
        "
        data-testid="pool-card-worker"
        :data-worker="w.workerName"
        @click.stop="pickable && $emit('pick', w)"
      >
        <!-- The pick mark; the settings page picks nothing -->
        <q-icon
          v-if="!canEdit"
          :name="isDefault(w) ? 'check_circle' : 'radio_button_unchecked'"
          :color="isDefault(w) ? 'primary' : 'grey-7'"
          size="16px"
          class="q-mr-sm"
        />
        <div
          class="col ellipsis"
          :class="w.label ? '' : 'text-grey-5'"
          data-testid="pool-card-worker-label"
        >
          {{ w.label || short(g.account) }}
        </div>
        <q-icon
          v-if="w.active"
          name="sync"
          size="14px"
          color="grey-6"
          class="q-mr-xs"
          data-testid="pool-card-worker-active"
        >
          <q-tooltip>{{ $t("PoolAccounts.default.active") }}</q-tooltip>
        </q-icon>
        <div class="text-grey-5" data-testid="pool-card-worker-tih">
          {{ tih(w.tih) }}
        </div>
        <q-btn
          v-if="canEdit && removable(w)"
          flat
          round
          dense
          size="xs"
          icon="close"
          color="grey-6"
          class="q-ml-xs"
          :aria-label="
            $t('PoolAccounts.workers_edit.remove', { worker: w.workerName })
          "
          data-testid="pool-card-worker-remove"
          @click.stop="remove(w)"
        />
      </div>
    </div>
    <div v-if="canAdd" class="q-px-sm q-pt-xs" @click.stop>
      <q-input
        v-if="adding"
        ref="addInput"
        v-model="newWorker"
        dense
        outlined
        autofocus
        :label="
          $t(
            kind === 'rigly'
              ? 'PoolAccounts.workers_edit.address_label'
              : 'PoolAccounts.workers_edit.label'
          )
        "
        :error="!!addError"
        :error-message="addError"
        data-testid="pool-card-worker-input"
        @keyup.enter="add"
        @keyup.esc="cancel"
      >
        <template #append>
          <q-btn
            flat
            round
            dense
            icon="check"
            color="primary"
            :aria-label="$t('PoolAccounts.workers_edit.add')"
            data-testid="pool-card-worker-save"
            @click="add"
          />
          <q-btn
            flat
            round
            dense
            icon="close"
            color="grey-6"
            :aria-label="$t('PoolAccounts.workers_edit.cancel')"
            data-testid="pool-card-worker-cancel"
            @click="cancel"
          />
        </template>
      </q-input>
      <q-btn
        v-else
        flat
        dense
        no-caps
        icon="add"
        color="primary"
        :loading="rotating"
        :label="
          $t(
            kind === 'hashpool'
              ? 'PoolAccounts.workers_edit.new_key'
              : 'PoolAccounts.workers_edit.add'
          )
        "
        data-testid="pool-card-add-worker"
        @click="startAdd"
      />
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { mapState } from "pinia";
import {
  type CardAccount,
  type CardWorker,
  type PoolSent,
  cardAccounts,
  cardWorkerRows,
  isBtcAddress,
  poolHost,
  riglyWorkerName,
  sameWorker,
  shortAddress,
} from "src/js/pool-accounts";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";
import { usePayoutXpubStore } from "src/stores/payoutXpub";
import { notifyError, notifySuccess } from "src/js/notify";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { formatTih } from "src/js/hashu";
import { isSlotWorker } from "src/js/pool-order";
import { useSettingsStore } from "src/stores/settings";
import { useUiStore } from "src/stores/ui";
import { formatShareTotal } from "src/stores/hashpool";

export default defineComponent({
  name: "PoolCardWorkers",
  props: {
    /** The rows of tihSentByPool on this card. */
    rows: { type: Array as PropType<PoolSent[]>, default: () => [] },
    /** The card's own account, already shown on the card. */
    owner: { type: String, default: "" },
    /** The card is the primary pool or a backup: rows pick its worker. */
    pickable: { type: Boolean, default: false },
    /** The pool's stratum URL: workers added here go to it. */
    poolUrl: { type: String, default: "" },
    /** The list follows the wallet's added and removed workers. */
    editable: { type: Boolean, default: false },
    /** With editable: workers can be added and removed here (the card's
     * settings page). Not Hashpool's current key: it is the mining key. */
    addable: { type: Boolean, default: false },
    /** "rigly": a worker is a payout address. "hashpool": a worker is a
     * mining key, so adding one switches to a new key (mintUrl's). */
    kind: { type: String, default: "" },
    mintUrl: { type: String, default: "" },
    /** An address-paid pool (ocean, public-pool, rigly): a new worker
     * starts with a fresh address from the user's payout xpub. */
    payoutPool: { type: String, default: "" },
    /** Hashpool's card: each key's line shows the ehash it earned that
     * this wallet still holds, not the TiH sent to it. Needs mintUrl. */
    keyEhash: { type: Boolean, default: false },
  },
  emits: ["pick"],
  setup() {
    return { store: usePoolAccountsStore() };
  },
  data() {
    return {
      adding: false,
      newWorker: "",
      addError: "",
      rotating: false,
      /** Hashpool: the username of the key mined to now. */
      currentKey: "",
    };
  },
  computed: {
    ...mapState(useSettingsStore, [
      "hashuPoolId",
      "hashuPoolUrl",
      "hashuWorkerName",
      "hashuWorkerPassword",
      "hashuFallbackPools",
    ]),
    host(): string {
      return poolHost(this.poolUrl || this.rows[0]?.poolUrl || "");
    },
    /** Adding and removing happen on the card's settings page
     * (CardSettingsPage), which passes editable and addable; the card
     * itself only lists workers to pick. */
    canEdit(): boolean {
      return this.editable && this.addable;
    },
    canAdd(): boolean {
      return this.canEdit && !!this.host;
    },
    groups(): CardAccount[] {
      if (!this.editable) return cardAccounts(this.rows);
      // Added workers are in the rows already (store.cardRows).
      return cardAccounts(
        cardWorkerRows(this.rows, this.host, [], this.store.hiddenWorkers)
      );
    },
    /** What a new worker name starts with: the card's account and a dot. */
    prefix(): string {
      if (this.kind === "rigly") return "";
      const account = this.owner || this.groups[0]?.account || "";
      return account ? `${account}.` : "";
    },
  },
  mounted() {
    this.loadCurrentKey();
    if (this.keyEhash && this.mintUrl) {
      // Collect too (auto collect on, at most every 10 minutes), so
      // Pending catches up with the key lines.
      useHashpoolMinerStore()
        .autoSync(this.mintUrl)
        .catch(() => {});
      useHashpoolMinerStore()
        .refreshEarned(
          this.mintUrl,
          this.groups.map((g) => g.account)
        )
        .catch(() => {});
    }
  },
  methods: {
    /** The ehash a key earned that this wallet still holds; "" before
     * the mine's count has been read. */
    ehashText(account: string): string {
      const miner = useHashpoolMinerStore();
      if (!miner.keyRead(this.mintUrl, account)) return "";
      if (useUiStore().hideBalance) return "****";
      const rows = miner.keyEhash(this.mintUrl, account, true);
      return formatShareTotal(rows, this.$i18n.locale);
    },
    async loadCurrentKey() {
      if (this.kind !== "hashpool" || !this.mintUrl) return;
      try {
        this.currentKey = (
          await useHashpoolMinerStore().stratum(this.mintUrl)
        ).user;
      } catch {
        this.currentKey = "";
      }
    },
    /** Every worker can go but the Hashpool key mined to now (or any
     * Hashpool key while that one isn't known yet). */
    removable(w: CardWorker): boolean {
      if (this.kind !== "hashpool") return true;
      return !!this.currentKey && !sameWorker(w.workerName, this.currentKey);
    },
    /** Hashpool: switch to a new mining key, after the user agrees. */
    newKey() {
      this.$q
        .dialog({
          title: this.$t("HashpoolMinerDialog.new_key"),
          message: this.$t("HashpoolMinerDialog.new_key_confirm", {
            mine: this.host,
          }),
          cancel: true,
          persistent: true,
          ok: { label: this.$t("HashpoolMinerDialog.new_key_ok") },
        })
        .onOk(() => this.rotate());
    },
    async rotate() {
      this.rotating = true;
      try {
        const miner = useHashpoolMinerStore();
        await miner.rotateKey(this.mintUrl);
        await this.loadCurrentKey();
        if (this.currentKey)
          this.store.addWorker(this.poolUrl, this.currentKey);
        notifySuccess(this.$t("HashpoolMinerDialog.new_key_done"));
      } catch (e: any) {
        notifyError(e?.message || String(e));
      } finally {
        this.rotating = false;
      }
    },
    startAdd() {
      if (this.kind === "hashpool") {
        this.newKey();
        return;
      }
      this.newWorker =
        (this.payoutPool &&
          usePayoutXpubStore().peekNewAddress(this.payoutPool)) ||
        this.prefix;
      this.addError = "";
      this.adding = true;
    },
    cancel() {
      this.adding = false;
      this.addError = "";
    },
    add() {
      const url = this.poolUrl || this.rows[0]?.poolUrl || "";
      let name = this.newWorker;
      if (this.kind === "rigly") {
        if (!isBtcAddress(name.trim())) {
          this.addError = this.$t("PoolAccounts.workers_edit.errors.address");
          return;
        }
        name = riglyWorkerName(name.trim());
      }
      const err = this.store.addWorker(url, name);
      if (err) {
        this.addError = this.$t(`PoolAccounts.workers_edit.errors.${err}`);
        return;
      }
      if (this.payoutPool) {
        const account =
          this.kind === "rigly" ? this.newWorker : name.split(".")[0];
        usePayoutXpubStore().claimNewAddress(this.payoutPool, account);
      }
      this.adding = false;
      this.newWorker = "";
    },
    remove(w: CardWorker) {
      this.store.removeWorker(w.poolUrl, w.workerName);
    },
    /** The primary pool or a backup uses this worker. */
    isDefault(w: CardWorker): boolean {
      return isSlotWorker(w, this as any);
    },
    short(a: string): string {
      return shortAddress(a);
    },
    tih(n: number): string {
      return formatTih(
        Math.round(n),
        this.$i18n.locale,
        useSettingsStore().hashuUnitFit(Math.round(n))
      );
    },
  },
});
</script>

<style scoped>
.worker-row {
  min-height: 32px;
  border-radius: 6px;
}
.worker-row:hover {
  background: rgba(128, 128, 128, 0.12);
}
</style>
