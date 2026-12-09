<template>
  <q-dialog
    :model-value="modelValue"
    data-testid="epoch-send-dialog"
    @update:model-value="$emit('update:modelValue', $event)"
    @before-show="reset"
  >
    <q-card v-if="row" class="q-pa-md epoch-send-card">
      <div class="text-h6">
        {{ $t("Epochs.send.title", { epoch: row.epoch }) }}
      </div>
      <div class="text-caption text-grey-6 q-mt-xs">
        {{
          $t("Epochs.send.hint", {
            epoch: row.epoch,
            date: formatDate(row.at),
          })
        }}
      </div>
      <div
        v-if="row.amount <= 0"
        class="text-body2 q-mt-md"
        data-testid="epoch-send-empty"
      >
        {{ $t("Epochs.send.empty", { epoch: row.epoch }) }}
      </div>
      <template v-else>
        <HashAmountInput
          v-model="amount"
          :label="
            $t('Epochs.send.amount', {
              unit: typedUnit,
              max: formatAmount(row.amount),
            })
          "
          class="q-mt-md"
          autofocus
          data-testid="epoch-send-amount"
        />
        <q-input
          v-model="lock"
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
      </template>
      <div class="row justify-end q-gutter-sm q-mt-md">
        <q-btn
          flat
          no-caps
          :label="$t('global.actions.cancel.label')"
          v-close-popup
        />
        <q-btn
          v-if="row.amount > 0"
          unelevated
          no-caps
          color="primary"
          :loading="sending"
          :disable="!valid"
          :label="$t('Epochs.send.confirm')"
          data-testid="epoch-send-confirm"
          @click="send"
        />
      </div>
    </q-card>
  </q-dialog>
</template>
<script lang="ts">
// hashu.me: Send for the future epoch picked on a mine's card. The token
// keeps that epoch's keyset (the mine swaps future vouchers only inside
// their epoch); an optional P2PK lock makes the send final before the
// epoch starts.
import { defineComponent } from "vue";
import { useEpochsStore } from "src/stores/epochs";
import { useMintsStore } from "src/stores/mints";
import { useSettingsStore } from "src/stores/settings";
import { useSendTokensStore } from "src/stores/sendTokensStore";
import { useP2PKStore } from "src/stores/p2pk";
import { useUiStore } from "src/stores/ui";
import { formatTih, hashTypingUnit } from "src/js/hashu";
import { formatEpochDate, type EpochBalanceRow } from "src/js/hashu-epochs";
import { notifyApiError } from "src/js/notify";
import HashAmountInput from "src/components/HashAmountInput.vue";

export default defineComponent({
  name: "EpochSendDialog",
  components: { HashAmountInput },
  props: {
    modelValue: { type: Boolean, default: false },
  },
  emits: ["update:modelValue"],
  data() {
    return {
      amount: null as number | null,
      /** Receiver's P2PK pubkey or npub; empty sends an unlocked token. */
      lock: "" as string | null,
      sending: false,
    };
  },
  computed: {
    mintUrl(): string {
      return useMintsStore().activeMintUrl;
    },
    row(): EpochBalanceRow | undefined {
      return useEpochsStore().selectedRow(this.mintUrl);
    },
    /** The unit the amount is typed in (the display unit). */
    typedUnit(): string {
      return hashTypingUnit(useSettingsStore().hashuUnit)?.label ?? "TiH";
    },
    /** The lock key as hex (an npub converted), or "" for none. */
    lockKey(): string {
      const raw = (this.lock || "").trim();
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
    valid(): boolean {
      const a = this.amount;
      return (
        !this.lockInvalid &&
        !!this.row &&
        typeof a === "number" &&
        Number.isInteger(a) &&
        a > 0 &&
        a <= this.row.amount
      );
    },
  },
  methods: {
    reset() {
      this.amount = this.row && this.row.amount > 0 ? this.row.amount : null;
      this.lock = "";
    },
    formatDate(at?: number): string {
      return formatEpochDate(at);
    },
    formatAmount(tih: number): string {
      if (useUiStore().hideBalance) return "****";
      return formatTih(tih, navigator.language, useSettingsStore().hashuUnit);
    },
    async send() {
      const row = this.row;
      if (!row || row.epoch === null || !this.valid) return;
      this.sending = true;
      try {
        const amount = this.amount as number;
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
        this.$emit("update:modelValue", false);
        sendStore.showSendTokens = true;
      } catch (e) {
        notifyApiError(e, this.$t("Epochs.send.failed"));
      } finally {
        this.sending = false;
      }
    },
  },
});
</script>
<style scoped>
.epoch-send-card {
  width: 360px;
  max-width: calc(100vw - 32px);
}
</style>
