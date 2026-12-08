<template>
  <div
    v-if="show"
    class="epoch-balances"
    :class="embedded ? 'epoch-balances--embedded' : 'q-mt-md'"
    data-testid="epoch-balances"
  >
    <div
      v-for="row in rows"
      :key="`${row.status}:${row.epoch}`"
      class="epoch-row row items-center no-wrap q-px-md q-py-xs"
      :class="`epoch-row--${row.status}`"
      :data-testid="`epoch-row-${row.status}`"
      :data-epoch="row.epoch ?? 'perpetual'"
    >
      <HashuLogoIcon
        v-if="row.status === 'current'"
        :size="18"
        class="q-mr-sm text-grey-6"
      />
      <q-icon
        v-else
        :name="icon(row.status)"
        size="xs"
        class="q-mr-sm"
        :color="row.status === 'expired' ? 'warning' : 'grey-6'"
      />
      <div class="col text-left">
        <div class="text-weight-medium row items-center no-wrap">
          {{ title(row) }}
          <!-- hashu.me: hashes held in this epoch, whole TiH as bits, highest first -->
          <span
            v-if="pixels(row).length"
            class="epoch-pixels q-ml-sm"
            data-testid="epoch-pixels"
            :data-tih="row.amount"
          >
            <span
              v-for="(bit, i) in pixels(row)"
              :key="i"
              class="epoch-pixel"
              :class="{ 'epoch-pixel--on': bit }"
            />
            <q-tooltip>{{
              $t("Epochs.pixels", {
                amount: amount(row.amount),
                tih: Math.floor(row.amount).toLocaleString(),
              })
            }}</q-tooltip>
          </span>
        </div>
        <div class="text-caption text-grey-6">{{ subtitle(row) }}</div>
      </div>
      <div class="text-right q-ml-sm">
        <div class="text-weight-bold">{{ amount(row.amount) }}</div>
        <q-btn
          v-if="row.status === 'expired' && sealedOf(row)?.sealed.settled"
          flat
          dense
          no-caps
          size="sm"
          color="primary"
          :loading="claiming === row.epoch"
          :label="$t('Epochs.claim.action')"
          :data-testid="`epoch-claim-${row.epoch}`"
          @click="claim(row)"
        />
        <q-btn
          v-if="row.status === 'expired' && !sealedOf(row)"
          flat
          dense
          no-caps
          size="sm"
          color="primary"
          :loading="converting === row.epoch"
          :label="$t('Epochs.convert.action')"
          :data-testid="`epoch-convert-${row.epoch}`"
          @click="convert(row)"
        />
        <q-btn
          v-if="row.status === 'future' && row.epoch !== null"
          flat
          dense
          no-caps
          size="sm"
          color="primary"
          :label="$t('Epochs.send.action')"
          :data-testid="`epoch-send-${row.epoch}`"
          @click="openSend(row)"
        />
      </div>
    </div>
    <q-dialog v-model="sendOpen" data-testid="epoch-send-dialog">
      <q-card v-if="sendRow" class="q-pa-md epoch-send-card">
        <div class="text-h6">
          {{ $t("Epochs.send.title", { epoch: sendRow.epoch }) }}
        </div>
        <div class="text-caption text-grey-6 q-mt-xs">
          {{
            $t("Epochs.send.hint", {
              epoch: sendRow.epoch,
              date: formatDate(sendRow.at),
            })
          }}
        </div>
        <HashAmountInput
          v-model="sendAmount"
          :label="
            $t('Epochs.send.amount', {
              unit: typedUnit,
              max: amount(sendRow.amount),
            })
          "
          class="q-mt-md"
          autofocus
          data-testid="epoch-send-amount"
        />
        <q-input
          v-model="sendLock"
          outlined
          dense
          clearable
          class="q-mt-md"
          :label="$t('Epochs.send.lock')"
          :placeholder="$t('Epochs.send.lock_placeholder')"
          :hint="lockHint"
          :error="lockInvalid"
          :error-message="$t('Epochs.send.lock_invalid')"
          data-testid="epoch-send-lock"
        />
        <div class="row justify-end q-gutter-sm q-mt-md">
          <q-btn
            flat
            no-caps
            :label="$t('global.actions.cancel.label')"
            v-close-popup
          />
          <q-btn
            unelevated
            no-caps
            color="primary"
            :loading="sending"
            :disable="!sendValid"
            :label="$t('Epochs.send.confirm')"
            data-testid="epoch-send-confirm"
            @click="send"
          />
        </div>
      </q-card>
    </q-dialog>
    <div class="row justify-center q-mt-xs" v-if="canBuy">
      <q-btn
        flat
        dense
        no-caps
        size="sm"
        color="primary"
        icon="event"
        :label="$t('Epochs.buy.action')"
        data-testid="epoch-buy"
        @click="showCreateInvoiceDialog = true"
      />
    </div>
  </div>
</template>
<script lang="ts">
import { defineComponent } from "vue";
import { mapWritableState } from "pinia";
import { useEpochsStore } from "src/stores/epochs";
import { useUiStore } from "src/stores/ui";
import { useSettingsStore } from "src/stores/settings";
import { useSendTokensStore } from "src/stores/sendTokensStore";
import { useP2PKStore } from "src/stores/p2pk";
import { formatTih, hashTypingUnit } from "src/js/hashu";
import HashAmountInput from "src/components/HashAmountInput.vue";
import {
  tihPixels,
  buyableEpochs,
  formatEpochDate,
  sealedEpoch,
  expectedShare,
  hostOf,
  type EpochBalanceRow,
  type EpochStatus,
} from "src/js/hashu-epochs";
import { notifyApiError, notifySuccess } from "src/js/notify";
import HashuLogoIcon from "src/components/icons/HashuLogoIcon.vue";

export default defineComponent({
  name: "EpochBalances",
  components: { HashuLogoIcon, HashAmountInput },
  props: {
    mintUrl: { type: String, required: true },
    /** Inside a mint card: no frame, and shown even when every voucher
     * is in the current epoch (the card was opened to see this). */
    embedded: { type: Boolean, default: false },
  },
  data() {
    return {
      converting: null as number | null,
      claiming: null as number | null,
      sendOpen: false,
      sendRow: null as EpochBalanceRow | null,
      sendAmount: null as number | null,
      /** Receiver's P2PK pubkey or npub; empty sends an unlocked token. */
      sendLock: "" as string | null,
      sending: false,
      timer: null as ReturnType<typeof setInterval> | null,
    };
  },
  computed: {
    ...mapWritableState(useUiStore, ["showCreateInvoiceDialog"]),
    index() {
      return useEpochsStore().index(this.mintUrl);
    },
    rows(): EpochBalanceRow[] {
      return useEpochsStore().balances(this.mintUrl);
    },
    canBuy(): boolean {
      return !!this.index && buyableEpochs(this.index).length > 0;
    },
    /** The unit the amount is typed in (the display unit). */
    typedUnit(): string {
      return hashTypingUnit(useSettingsStore().hashuUnit)?.label ?? "TiH";
    },
    /** The lock key as hex (an npub converted), or "" for none. */
    lockKey(): string {
      const raw = (this.sendLock || "").trim();
      if (!raw) return "";
      try {
        return useP2PKStore().maybeConvertNpub(raw);
      } catch {
        return raw;
      }
    },
    lockInvalid(): boolean {
      if (!this.lockKey) return false;
      try {
        return !useP2PKStore().isValidPubkey(this.lockKey);
      } catch {
        // A malformed npub.
        return true;
      }
    },
    lockHint(): string {
      return this.lockKey
        ? this.$t("Epochs.send.lock_on")
        : this.$t("Epochs.send.lock_off");
    },
    sendValid(): boolean {
      const a = this.sendAmount;
      return (
        !this.lockInvalid &&
        !!this.sendRow &&
        typeof a === "number" &&
        Number.isInteger(a) &&
        a > 0 &&
        a <= this.sendRow.amount
      );
    },
    show(): boolean {
      if (!this.index) return false;
      if (this.embedded) return true;
      // Nothing to explain when everything is in the current epoch.
      return this.rows.some((r) => r.status !== "current") || this.canBuy;
    },
  },
  watch: {
    mintUrl: {
      immediate: true,
      handler(url: string) {
        if (url) useEpochsStore().refresh(url);
      },
    },
  },
  mounted() {
    const store = useEpochsStore();
    store.resumePending();
    this.timer = setInterval(() => store.tick(), 60_000);
  },
  beforeUnmount() {
    if (this.timer) clearInterval(this.timer);
  },
  methods: {
    /** Bits of the TiH held in a row's epoch; none while balances are
     * hidden. */
    pixels(row: EpochBalanceRow): number[] {
      return useUiStore().hideBalance ? [] : tihPixels(row.amount);
    },
    amount(tih: number): string {
      if (useUiStore().hideBalance) return "****";
      return formatTih(tih, navigator.language, useSettingsStore().hashuUnit);
    },
    icon(status: EpochStatus): string {
      return {
        current: "",
        future: "schedule",
        expired: "history",
        perpetual: "all_inclusive",
      }[status];
    },
    title(row: EpochBalanceRow): string {
      if (row.status === "perpetual") return this.$t("Epochs.perpetual");
      return this.$t("Epochs.epoch", { epoch: row.epoch });
    },
    subtitle(row: EpochBalanceRow): string {
      const date = formatEpochDate(row.at);
      switch (row.status) {
        case "current":
          return this.$t("Epochs.status.current", { date });
        case "future":
          return this.$t("Epochs.status.future", { date });
        case "expired": {
          const sealed = this.sealedOf(row);
          if (!sealed) return this.$t("Epochs.status.expired");
          const pool = hostOf(sealed.pool.mint);
          if (!sealed.sealed.settled) {
            return this.$t("Epochs.status.mining", { pool });
          }
          const share = expectedShare(sealed.sealed, row.amount);
          const ehash = Object.values(share).reduce((a, b) => a + b, 0);
          return this.$t("Epochs.status.claimable", {
            pool,
            ehash: ehash.toLocaleString(),
          });
        }
        default:
          return this.$t("Epochs.status.perpetual");
      }
    },
    sealedOf(row: EpochBalanceRow) {
      return sealedEpoch(this.index, row.epoch);
    },
    async claim(row: EpochBalanceRow) {
      if (row.epoch === null) return;
      const store = useEpochsStore();
      const proofs = store.sealedProofs(this.mintUrl, row.epoch);
      if (!proofs.length) return;
      this.claiming = row.epoch;
      try {
        const got = await store.claim(this.mintUrl, proofs, row.epoch);
        const ehash = Object.values(got).reduce((a, b) => a + b, 0);
        notifySuccess(
          this.$t("Epochs.claim.done", {
            ehash: ehash.toLocaleString(),
            epoch: row.epoch,
          })
        );
      } catch (e) {
        notifyApiError(e, this.$t("Epochs.claim.failed"));
      } finally {
        this.claiming = null;
      }
    },
    formatDate(at?: number): string {
      return formatEpochDate(at);
    },
    openSend(row: EpochBalanceRow) {
      this.sendRow = row;
      this.sendAmount = row.amount;
      this.sendLock = "";
      this.sendOpen = true;
    },
    async send() {
      const row = this.sendRow;
      if (!row || row.epoch === null || !this.sendValid) return;
      this.sending = true;
      try {
        const amount = this.sendAmount as number;
        const { token, proofs, historyToken } =
          await useEpochsStore().sendFuture(
            this.mintUrl,
            row.epoch,
            amount,
            this.lockKey || undefined
          );
        const sendStore = useSendTokensStore();
        sendStore.sendData.amount = amount;
        sendStore.sendData.historyAmount = -amount;
        sendStore.sendData.tokens = proofs as any;
        sendStore.sendData.tokensBase64 = token;
        sendStore.sendData.historyToken = historyToken;
        this.sendOpen = false;
        sendStore.showSendTokens = true;
      } catch (e) {
        notifyApiError(e, this.$t("Epochs.send.failed"));
      } finally {
        this.sending = false;
      }
    },
    async convert(row: EpochBalanceRow) {
      const store = useEpochsStore();
      const proofs = store.expiredProofs(this.mintUrl, row.epoch ?? undefined);
      if (!proofs.length) return;
      this.converting = row.epoch;
      try {
        const res = await store.convert(this.mintUrl, proofs, "auto");
        notifySuccess(
          this.$t("Epochs.convert.done", {
            amount: this.amount(res.amount),
            epoch: res.epoch,
          })
        );
      } catch (e) {
        notifyApiError(e, this.$t("Epochs.convert.failed"));
      } finally {
        this.converting = null;
      }
    },
  },
});
</script>
<style scoped>
.epoch-balances {
  max-width: 420px;
  width: calc(100% - 32px);
  margin-left: auto;
  margin-right: auto;
  border-radius: 12px;
  border: 1px solid rgba(128, 128, 128, 0.25);
  padding: 6px 0;
}
.epoch-balances--embedded {
  max-width: none;
  width: 100%;
  border: none;
  border-top: 1px solid rgba(128, 128, 128, 0.2);
  border-radius: 0;
}
.epoch-pixels {
  display: inline-flex;
  gap: 2px;
  cursor: default;
}
.epoch-pixel {
  width: 5px;
  height: 5px;
  border-radius: 1px;
  border: 1px solid rgba(128, 128, 128, 0.55);
}
.epoch-pixel--on {
  background: var(--q-primary);
  border-color: var(--q-primary);
}
.epoch-send-card {
  width: 360px;
  max-width: calc(100vw - 32px);
}
.epoch-row--future {
  opacity: 0.8;
}
</style>
