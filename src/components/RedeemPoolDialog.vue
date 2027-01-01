<template>
  <q-dialog
    v-model="showRedeemPoolDialog"
    position="bottom"
    :maximized="$q.screen.lt.sm"
    transition-show="slide-up"
    transition-hide="slide-down"
    @hide="reset"
  >
    <q-card class="drawer-card text-white full-width-card q-pb-lg">
      <q-card-section class="row items-center q-pb-sm">
        <q-btn flat round dense v-close-popup class="q-ml-sm" color="primary">
          <XIcon />
        </q-btn>
        <div class="col text-center">
          <span class="text-h6">{{ $t("RedeemPoolDialog.title") }}</span>
        </div>
        <div style="width: 40px" />
      </q-card-section>

      <!-- form -->
      <q-card-section v-if="!started" class="q-pa-md q-gutter-y-md">
        <div
          class="redeem-from row items-center no-wrap"
          data-testid="redeem-from"
        >
          <div class="text-grey-5 text-caption q-mr-sm">
            {{ $t("RedeemPoolDialog.from") }}
          </div>
          <div class="col ellipsis">
            <span class="text-weight-medium">{{ sheetMintHost }}</span>
            <span
              v-if="sheetMintHost !== sheetMintName"
              class="text-grey-5 q-ml-xs"
              >{{ sheetMintName }}</span
            >
          </div>
          <div v-if="true" class="text-grey-5 text-caption q-ml-sm">
            {{
              $t("RedeemPoolDialog.balance", {
                balance: formatCurrency(balance, "tih"),
              })
            }}
          </div>
        </div>
        <div
          v-if="heldByMint > 0"
          class="row no-wrap items-start text-warning text-caption"
          data-testid="redeem-held"
        >
          <q-icon name="lock_clock" size="16px" class="q-mr-xs" />
          <div class="col">
            {{
              $t("RedeemPoolDialog.held_by_mint", {
                amount: formatCurrency(heldByMint, "tih"),
              })
            }}
          </div>
        </div>
        <PoolSettingsForm :mint-url="activeMintUrl" on-redeem />
        <q-expansion-item
          dense
          dense-toggle
          expand-separator
          :label="backupLabel"
          header-class="text-primary q-px-none"
          data-testid="redeem-backups"
        >
          <div class="q-pt-sm">
            <FallbackPoolsForm />
          </div>
        </q-expansion-item>
        <div
          v-if="backupsUnsupported"
          class="text-grey-5 text-caption"
          data-testid="redeem-backups-unsupported"
        >
          {{ $t("FallbackPools.unsupported") }}
        </div>
        <div
          v-if="unlistedBackup"
          class="text-negative text-caption"
          data-testid="redeem-backup-unlisted"
        >
          {{
            $t("RedeemPoolDialog.inputs.pool.unlisted", {
              host: unlistedBackup,
            })
          }}
        </div>
        <div
          v-if="newKeyWarning"
          class="text-warning text-caption"
          data-testid="redeem-new-key"
        >
          {{ newKeyWarning }}
        </div>
        <HashAmountInput
          v-model="amountTih"
          outlined
          rounded
          :label="
            $t('RedeemPoolDialog.inputs.amount.label', { unit: typedUnit })
          "
          :hint="amountHint"
          :error="amountError !== ''"
          :error-message="amountError"
          class="redeem-amount"
          data-testid="redeem-amount"
        >
          <template #label>
            {{ $t("RedeemPoolDialog.inputs.amount.label", { unit: typedUnit })
            }}<HelpChip
              :text="$t('RedeemPoolDialog.text')"
              data-testid="redeem-amount-help"
            />
          </template>
          <template v-if="etaShort" #append>
            <div
              class="redeem-eta row no-wrap items-center text-body2"
              :class="etaWarn ? 'text-warning' : 'text-grey-5'"
              data-testid="redeem-eta"
            >
              <q-icon name="schedule" size="18px" class="q-mr-xs" />
              <span>{{ etaShort }}</span>
              <q-tooltip
                anchor="top middle"
                self="bottom middle"
                max-width="280px"
                class="text-body2"
              >
                {{ estimateText }}
              </q-tooltip>
            </div>
          </template>
        </HashAmountInput>
        <HashuAmountSlider
          v-if="balance > 0"
          :model-value="Number(amountTih) || 0"
          :min="minTih"
          :max="balance"
          :mask-max="hideBalance"
          :disable="balance < minTih"
          testid="redeem-amount-slider"
          @update:model-value="(v: number) => (amountTih = v)"
        />
        <!-- The amount as bits, drawn the way the redemption starts out. -->
        <ShareTransferBar
          v-if="previewTih > 0"
          :amount-tih="previewTih"
          data-testid="redeem-amount-bits"
        >
          <template #start>
            <q-avatar
              size="24px"
              class="q-mr-sm sheet-logo"
              :class="{ 'sheet-logo--plain': !mineIconUrl }"
            >
              <img v-if="mineIconUrl" :src="mineIconUrl" alt="" />
              <HashuLogoIcon v-else :size="16" />
            </q-avatar>
          </template>
          <template #end>
            <PoolLogo
              :pool-url="poolUrlValid ? resolvedPoolUrl : ''"
              :size="24"
              class="q-ml-sm"
            />
          </template>
        </ShareTransferBar>
        <div
          v-if="balance > 0 && balance < minTih"
          class="text-grey-5 text-caption"
          data-testid="redeem-below-min"
        >
          {{
            $t("MintDetailsDialog.details.eta.below_min", {
              min: formatCurrency(minTih, "tih"),
            })
          }}
        </div>
        <PoolCheckNotice
          v-if="poolCheckText"
          :summary="poolCheckSummary"
          :detail="poolCheckText"
          :icon="poolCheckIcon"
          :color-class="poolCheckClass"
          data-testid="redeem-pool-check"
        />
        <q-btn
          rounded
          unelevated
          color="primary"
          class="full-width"
          :loading="busy && !checkingPool"
          :disable="!canRedeem"
          :label="redeemLabel"
          data-testid="redeem-submit"
          @click="redeem"
        />
      </q-card-section>

      <!-- status -->
      <q-card-section v-else class="q-pa-md q-gutter-y-md">
        <div
          class="redeem-from row items-center no-wrap"
          data-testid="redeem-from"
        >
          <div class="text-grey-5 text-caption q-mr-sm">
            {{ $t("RedeemPoolDialog.from") }}
          </div>
          <div class="col ellipsis">
            <span class="text-weight-medium">{{ sheetMintHost }}</span>
            <span
              v-if="sheetMintHost !== sheetMintName"
              class="text-grey-5 q-ml-xs"
              >{{ sheetMintName }}</span
            >
          </div>
        </div>
        <!-- While it runs, the Worker row already says where the hashrate
             goes, so the status line only speaks when finished or paused. -->
        <div
          v-if="settled || paused"
          class="text-body1"
          data-testid="redeem-status"
        >
          {{
            settled
              ? settledText
              : $t(
                  pausedByOperator
                    ? "RedeemPoolDialog.controls.paused_operator"
                    : "RedeemPoolDialog.controls.paused"
                )
          }}
        </div>
        <div
          v-if="backupNotice"
          class="text-warning text-body2"
          data-testid="redeem-on-backup"
        >
          {{ backupNotice }}
        </div>
        <PoolCheckNotice
          v-if="poolCheckText && !settled"
          :summary="poolCheckSummary"
          :detail="poolCheckText"
          :icon="poolCheckIcon"
          :color-class="poolCheckClass"
          data-testid="redeem-pool-check-status"
        />
        <template v-if="progress">
          <!-- The mine's logo on the left, the pool's on the right: the
               hashes fly from one to the other. -->
          <ShareTransferBar
            :amount-tih="progress.amount_tih"
            :filled-tih="progress.filled_tih"
            :paused="paused"
            :progress-url="settled ? '' : progressUrl"
            :mine-j-per-th="sheetJPerTh"
            :delivered-j-per-th="deliveredJPerTh"
            :replay="shareReplay"
            labels
            solo
            @ended="chime"
          >
            <template #start>
              <q-avatar
                size="24px"
                class="q-mr-sm sheet-logo"
                :class="{ 'sheet-logo--plain': !mineIconUrl }"
                data-testid="redeem-mine-logo"
              >
                <img v-if="mineIconUrl" :src="mineIconUrl" alt="" />
                <HashuLogoIcon v-else :size="16" />
              </q-avatar>
            </template>
            <template #end>
              <PoolLogo
                :pool-url="servingPoolUrl"
                :size="24"
                class="q-ml-sm"
                data-testid="redeem-pool-logo"
              />
            </template>
          </ShareTransferBar>
          <ShareReplayControls
            v-if="progressUrl"
            v-model:replay="shareReplay"
            :progress-url="progressUrl"
            :open="!settled"
            :eta-ms="replayEtaMs"
            :paused-left-ms="replayPausedLeftMs"
            :amount-tih="progress.amount_tih"
          />
          <div
            v-if="!(progress.filled_tih > 0) && !rigWaitText"
            class="text-grey-5 text-body2"
          >
            {{ $t("RedeemPoolDialog.status.waiting") }}
          </div>
        </template>
        <div
          v-if="rigWaitText"
          class="row no-wrap items-start text-warning text-body2"
          data-testid="redeem-rig-wait"
        >
          <q-icon name="schedule" size="18px" class="q-mr-xs q-mt-xs" />
          <div class="col">{{ rigWaitText }}</div>
        </div>
        <div
          v-else-if="rateText || showLiveChip"
          class="row no-wrap items-center text-body2"
          data-testid="redeem-rate-row"
        >
          <div class="col text-grey-5" data-testid="redeem-rate">
            {{ rateText }}
          </div>
          <LiveSharesChip
            v-if="showLiveChip"
            :past="!!shareReplay"
            class="q-ml-sm"
            @present="toPresent"
          />
        </div>
        <div v-else-if="progressUnavailable" class="text-grey-5 text-body2">
          {{ $t("RedeemPoolDialog.status.no_progress") }}
        </div>
        <div
          v-if="entry"
          class="redeem-details text-body2"
          data-testid="redeem-details"
        >
          <div v-for="row in detailRows" :key="row.label" class="row no-wrap">
            <div class="text-grey-5 q-mr-md">{{ row.label }}</div>
            <div class="col text-right ellipsis">{{ row.value }}</div>
          </div>
        </div>
        <div
          v-if="showPoolTotals"
          class="redeem-details text-body2"
          data-testid="redeem-pool-totals"
        >
          <div class="text-grey-5">
            {{ $t("RedeemPoolDialog.details.by_pool") }}
          </div>
          <div
            v-for="p in poolTotals"
            :key="p.pool_url + ' ' + p.worker_name"
            class="row no-wrap items-center"
          >
            <div class="col ellipsis q-mr-md">
              {{ poolLabel(p.pool_url) }}
              <span class="text-grey-6">· {{ p.worker_name }}</span>
            </div>
            <div class="text-weight-medium">
              {{ formatCurrency(p.tih, "tih") }}
            </div>
          </div>
        </div>
        <RedemptionShares
          v-if="progressUrl"
          :key="progressUrl"
          :progress-url="progressUrl"
          :delivered-tih="progress ? progress.filled_tih : 0"
          :opened-ms="progress?.opened_ms ?? null"
          :pauses="progress?.pauses ?? null"
        />
        <!-- redeemer controls -->
        <template v-if="showControls">
          <div
            v-if="!confirmingStop && !changingPool"
            class="row q-col-gutter-sm"
          >
            <div class="col-4">
              <q-btn
                rounded
                outline
                color="primary"
                no-caps
                class="full-width ctl-btn"
                :loading="actionBusy === 'pause' || actionBusy === 'resume'"
                :disable="actionBusy !== '' || pausedByOperator"
                :label="
                  paused
                    ? $t('RedeemPoolDialog.actions.resume.label')
                    : $t('RedeemPoolDialog.actions.pause.label')
                "
                :data-testid="paused ? 'redeem-resume' : 'redeem-pause'"
                @click="act(paused ? 'resume' : 'pause')"
              >
                <template #default>
                  <component
                    :is="paused ? PlayIcon : PauseIcon"
                    :size="16"
                    class="q-ml-xs"
                  />
                </template>
              </q-btn>
            </div>
            <div class="col-4">
              <q-btn
                rounded
                outline
                color="primary"
                no-caps
                class="full-width ctl-btn"
                :disable="actionBusy !== ''"
                :label="$t('RedeemPoolDialog.actions.change_pool.label')"
                data-testid="redeem-change-pool"
                @click="changingPool = true"
              />
            </div>
            <div class="col-4">
              <q-btn
                rounded
                outline
                color="negative"
                no-caps
                class="full-width ctl-btn"
                :class="{ 'stop-blocked': !!stopHint }"
                :disable="(!canStopNow && !stopHint) || actionBusy !== ''"
                :label="$t('RedeemPoolDialog.actions.stop.label')"
                data-testid="redeem-stop"
                @click="tapStop"
              >
                <template #default>
                  <SquareIcon :size="14" class="q-ml-xs" />
                  <q-menu
                    v-model="stopHintOpen"
                    no-parent-event
                    anchor="bottom middle"
                    self="top middle"
                    max-width="300px"
                  >
                    <div
                      class="q-pa-md text-body2"
                      data-testid="redeem-stop-hint"
                    >
                      {{ stopHint }}
                    </div>
                  </q-menu>
                </template>
              </q-btn>
            </div>
          </div>
          <div
            v-if="stopNote && !changingPool"
            class="text-grey-5 text-body2"
            data-testid="redeem-stop-note"
          >
            {{ stopNote }}
          </div>
          <template v-if="changingPool">
            <div class="text-grey-5 text-body2">
              {{ $t("RedeemPoolDialog.controls.change_pool") }}
            </div>
            <PoolSettingsForm :mint-url="sheetMintUrl" on-redeem />
            <div class="row q-col-gutter-sm">
              <div class="col-6">
                <q-btn
                  rounded
                  outline
                  color="primary"
                  class="full-width"
                  :disable="actionBusy !== ''"
                  :label="$t('RedeemPoolDialog.actions.cancel_change.label')"
                  data-testid="redeem-pool-cancel"
                  @click="changingPool = false"
                />
              </div>
              <div class="col-6">
                <q-btn
                  rounded
                  unelevated
                  color="primary"
                  class="full-width"
                  :loading="actionBusy === 'pool'"
                  :disable="
                    !poolUrlValid ||
                    !workerValid ||
                    !poolListedHere(sheetMintUrl)
                  "
                  :label="$t('RedeemPoolDialog.actions.apply_pool.label')"
                  data-testid="redeem-pool-apply"
                  @click="act('pool')"
                />
              </div>
            </div>
          </template>
          <div
            v-if="confirmingStop && autoMineOnHere"
            class="text-grey-5 text-body2"
            data-testid="redeem-stop-auto-mine"
          >
            {{
              $t("RedeemPoolDialog.controls.stop_auto_mine", {
                mine: sheetMintHost,
              })
            }}
          </div>
          <div v-if="confirmingStop" class="row q-col-gutter-sm">
            <div class="col-6">
              <q-btn
                rounded
                outline
                color="primary"
                class="full-width"
                :disable="actionBusy !== ''"
                :label="$t('RedeemPoolDialog.actions.cancel.label')"
                data-testid="redeem-stop-cancel"
                @click="confirmingStop = false"
              />
            </div>
            <div class="col-6">
              <q-btn
                rounded
                unelevated
                color="negative"
                class="full-width"
                :loading="actionBusy === 'stop'"
                :label="$t('RedeemPoolDialog.actions.confirm_stop.label')"
                data-testid="redeem-stop-confirm"
                @click="act('stop')"
              />
            </div>
          </div>
          <div
            v-if="actionError"
            class="text-negative text-body2"
            data-testid="redeem-action-error"
          >
            {{ actionError }}
          </div>
        </template>
        <div
          v-else-if="controlsUnsupported"
          class="text-grey-6 text-caption"
          data-testid="redeem-controls-unsupported"
        >
          {{ $t("RedeemPoolDialog.controls.unsupported") }}
        </div>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapActions, mapState, mapWritableState } from "pinia";
import axios from "axios";
import { MeltQuoteState } from "@cashu/cashu-ts";
import { notify, notifySuccess } from "src/js/notify";
import { useAutoMineStore } from "src/stores/autoMine";
import { useProofsStore } from "src/stores/proofs";
import { MINT_LOCKED } from "src/stores/walletMelt";
import {
  X as XIcon,
  Pause as PauseIcon,
  Play as PlayIcon,
  Square as SquareIcon,
} from "lucide-vue-next";
import { useUiStore } from "src/stores/ui";
import { useMintsStore } from "src/stores/mints";
import { useWalletStore } from "src/stores/wallet";
import { useMineTermsStore } from "src/stores/mineTerms";
import { usePriceStore } from "src/stores/price";
import { sweptAt } from "src/js/ehash-sweep";
import { useSettingsStore } from "src/stores/settings";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";
import PoolSettingsForm from "src/components/PoolSettingsForm.vue";
import HelpChip from "src/components/HelpChip.vue";
import FallbackPoolsForm from "src/components/FallbackPoolsForm.vue";
import { rememberBackup, rememberPoolTih } from "src/stores/walletHashrate";
import HashuAmountSlider from "src/components/HashuAmountSlider.vue";
import HashAmountInput from "src/components/HashAmountInput.vue";
import RedemptionShares from "src/components/RedemptionShares.vue";
import LiveSharesChip from "src/components/LiveSharesChip.vue";
import { useRedemptionSharesStore } from "src/stores/redemptionShares";
import ShareTransferBar from "src/components/ShareTransferBar.vue";
import { chimeAt } from "src/js/share-chime";
import { pageHidden, stopChime, stopShareNotes } from "src/js/share-audio";
import ShareReplayControls from "src/components/ShareReplayControls.vue";
import type { ShareReplay } from "src/js/share-replay";
import PoolLogo from "src/components/PoolLogo.vue";
import HashuLogoIcon from "src/components/icons/HashuLogoIcon.vue";
import PoolCheckNotice from "src/components/PoolCheckNotice.vue";
import {
  isStratumUrl,
  resolvePoolUrl,
  fallbackPoolsFor,
  poolListed,
  redemptionId,
  estimateRedeemSeconds,
  formatDuration,
  formatStartIn,
  formatHashrate,
  secondsLeft,
  pausedSecondsLeft,
  hashpoolKeyOf,
  redemptionRate,
  redemptionUrl,
  redemptionActionUrl,
  poolCheckUrl,
  poolCheckAllows,
  type PlainPoolPolicy,
  poolCheckKey,
  type PoolCheckResult,
  redemptionEntries,
  parseHashrateRequest,
  stopSecretFor,
  type RedeemerAction,
  poolHost,
  poolLabel,
  servingBackup,
  poolTihOf,
  type PoolTih,
  shortDate,
  type RedemptionEntry,
  type RedemptionProgress,
  workerNameValid,
} from "src/js/hashu-redeem";
import {
  TIH_PER_PIH,
  UNIT_TIH,
  hashTypingUnit,
  minersOffline,
} from "src/js/hashu";
import { deliveredJPerTh } from "src/js/energy";

const POLL_MS = 5000;
/** How often the open form refreshes the mint's hashrate and queue. */
const INFO_MS = 30000;

export default defineComponent({
  name: "RedeemPoolDialog",
  components: {
    PoolCheckNotice,
    XIcon,
    SquareIcon,
    PoolSettingsForm,
    HelpChip,
    FallbackPoolsForm,
    HashuAmountSlider,
    HashAmountInput,
    RedemptionShares,
    LiveSharesChip,
    ShareTransferBar,
    ShareReplayControls,
    PoolLogo,
    HashuLogoIcon,
  },
  setup() {
    return { PauseIcon, PlayIcon };
  },
  mixins: [windowMixin],
  data() {
    return {
      amountTih: null as number | null,
      busy: false,
      started: false,
      settled: false,
      quoteId: "",
      progress: null as RedemptionProgress | null,
      progressUnavailable: false,
      pollTimer: null as ReturnType<typeof setInterval> | null,
      infoTimer: null as ReturnType<typeof setInterval> | null,
      progressUrl: "",
      /** Seconds left at the last estimate before a pause (null: none
       * yet). */
      lastLeftS: null as number | null,
      /** Recorded shares replaying on the bar (null: live). */
      shareReplay: null as ShareReplay | null,
      /** When the finishing chime last started (one per jump). */
      chimedAt: 0,
      trackedWorker: "",
      trackedMint: "",
      confirmingStop: false,
      stopHintOpen: false,
      changingPool: false,
      actionBusy: "" as "" | RedeemerAction,
      actionError: "",
      /** The last pool test, for the pool and worker in poolCheckFor. */
      poolCheck: null as PoolCheckResult | null,
      poolCheckFor: "",
      checkingPool: false,
    };
  },
  computed: {
    ...mapWritableState(useUiStore, [
      "showRedeemPoolDialog",
      "redeemPoolQuote",
    ]),
    ...mapState(useUiStore, ["hideBalance"]),
    ...mapState(useMintsStore, ["activeMintUrl", "activeBalance", "mints"]),
    /** The mint this sheet redeems from: the redemption's own when
     * reopened from the Redemptions tab, else the active mint. */
    /** This redemption as the wallet's history has it (updates when it
     * settles). */
    entry(): RedemptionEntry | undefined {
      if (!this.quoteId) return undefined;
      return redemptionEntries(useWalletStore().invoiceHistory as any[]).find(
        (e) => e.quote === this.quoteId
      );
    },
    /** What happened, in the amounts the wallet knows: delivered (from
     * the mint's progress when it has it, else what was charged), to
     * which pool, and the change if delivery stopped early. */
    settledText(): string {
      const e = this.entry;
      const t = (k: string, a?: Record<string, string>) =>
        this.$t(`RedeemPoolDialog.status.${k}`, a ?? {});
      if (!e || e.chargedTih == null) return t("settled");
      const p = this.progress;
      const delivered =
        p && p.filled_tih != null
          ? Math.min(p.filled_tih, e.chargedTih)
          : e.chargedTih;
      const pool =
        this.poolTotals.length > 1
          ? this.$t("RedeemPoolDialog.details.pools_count", {
              count: this.poolTotals.length,
            })
          : poolHost(this.poolTotals[0]?.pool_url || this.currentPoolUrl);
      const args = {
        delivered: this.formatCurrency(delivered, "tih"),
        pool,
        change: this.formatCurrency(e.changeTih ?? 0, "tih"),
      };
      return (e.changeTih ?? 0) > 0
        ? t("stopped_change", args)
        : t("delivered", args);
    },
    /** TiH per pool: the mint's latest word, else what the wallet saved. */
    poolTotals(): PoolTih[] {
      const live = poolTihOf(this.progress);
      return live.length ? live : this.entry?.poolTih ?? [];
    },
    /** Worth a list when more than one pool got hashes, or the only one
     * isn't the pool shown above (all went to a backup). */
    showPoolTotals(): boolean {
      const p = this.poolTotals;
      if (p.length > 1) return true;
      return (
        p.length === 1 &&
        (p[0].pool_url !== this.currentPoolUrl ||
          p[0].worker_name !== this.currentWorker)
      );
    },
    detailRows(): { label: string; value: string }[] {
      const e = this.entry;
      if (!e) return [];
      const t = (k: string) => this.$t(`RedeemPoolDialog.details.${k}`);
      const rows = [
        { label: t("pool"), value: poolLabel(this.servingPoolUrl) },
        { label: t("worker"), value: this.servingWorker },
        { label: t("amount"), value: this.formatCurrency(e.amountTih, "tih") },
      ];
      if (e.chargedTih != null) {
        rows.push(
          {
            label: t("charged"),
            value: this.formatCurrency(e.chargedTih, "tih"),
          },
          {
            label: t("change"),
            value: this.formatCurrency(e.changeTih ?? 0, "tih"),
          }
        );
      }
      rows.push({ label: t("started"), value: shortDate(e.date) });
      if (e.paidDate)
        rows.push({ label: t("finished"), value: shortDate(e.paidDate) });
      return rows;
    },
    /** J/TH the sheet's mine states for its rigs now; null if none. */
    sheetJPerTh(): number | null {
      return usePriceStore().hashuEfficiency[this.sheetMintUrl]?.jPerTh ?? null;
    },
    /** J/TH of the rigs that mined the work delivered; null if any
     * share's rig has none stated. */
    deliveredJPerTh(): number | null {
      return deliveredJPerTh(this.progress?.delivered_efficiency);
    },
    /** The mine's own icon (NUT-06 icon_url), if the wallet has it. */
    mineIconUrl(): string {
      const m = this.mints.find((x: any) => x.url === this.sheetMintUrl);
      return m?.info?.icon_url || "";
    },
    sheetMintUrl(): string {
      return this.trackedMint || this.activeMintUrl;
    },
    /** Auto mine is on at this redemption's mine. */
    autoMineOnHere(): boolean {
      return useAutoMineStore().isOn(this.sheetMintUrl);
    },
    sheetMintHost(): string {
      try {
        return new URL(this.sheetMintUrl).host;
      } catch {
        return this.sheetMintUrl;
      }
    },
    sheetMintName(): string {
      const m = (this.mints as any[]).find((x) => x.url === this.sheetMintUrl);
      // Shown after the host: the user's nickname, else the mine's own name.
      return m?.nickname || m?.info?.name || this.sheetMintHost;
    },
    ...mapState(usePriceStore, [
      "hashuPrices",
      "hashuDelivery",
      "hashuMaxFallbackPools",
      "hashuRedeemerControls",
      "hashuPoolCheck",
      "hashuRedeemPools",
    ]),
    currentPoolKey(): string {
      return poolCheckKey(
        this.resolvedPoolUrl,
        this.workerName,
        this.workerPassword
      );
    },
    /** The last pool test, if it was for what's typed now. */
    currentPoolCheck(): PoolCheckResult | null {
      return this.poolCheck && this.poolCheckFor === this.currentPoolKey
        ? this.poolCheck
        : null;
    },
    /** A test that needs the redeemer to tap again: failed or plain. */
    poolCheckNeedsAck(): boolean {
      const c = this.currentPoolCheck;
      return !!c && !c.refused && !poolCheckAllows(c, this.plainPolicy);
    },
    plainPolicy(): PlainPoolPolicy {
      return useSettingsStore().hashuPlainPools;
    },
    poolCheckText(): string {
      const c = this.started ? this.poolCheck : this.currentPoolCheck;
      if (!c) return "";
      if (c.refused) return c.refusal || "";
      const t = (k: string, a?: Record<string, string>) =>
        this.$t(`RedeemPoolDialog.pool_check.${k}`, a ?? {});
      const parts: string[] = [];
      if (!c.ok) parts.push(t("failed", { error: c.error || c.stage || "" }));
      else parts.push(t(`ok_${c.transport}`));
      if (!c.encrypted && this.plainPolicy !== "allow") parts.push(t("plain"));
      if (!this.started && !poolCheckAllows(c, this.plainPolicy))
        parts.push(t("anyway"));
      return parts.join(" ");
    },
    /** One line for the pool test; poolCheckText is the detail. */
    poolCheckSummary(): string {
      const c = this.started ? this.poolCheck : this.currentPoolCheck;
      if (!c) return "";
      if (c.refused) return c.refusal || "";
      const t = (k: string) =>
        this.$t(`RedeemPoolDialog.pool_check.short.${k}`);
      if (!c.ok) return t("failed");
      if (!c.encrypted) return t("plain");
      return t(c.transport);
    },
    poolCheckIcon(): string {
      const c = this.started ? this.poolCheck : this.currentPoolCheck;
      if (!c) return "";
      if (!c.ok || c.refused) return "error_outline";
      return c.encrypted ? "lock" : "lock_open";
    },
    poolCheckClass(): string {
      const c = this.started ? this.poolCheck : this.currentPoolCheck;
      if (!c) return "";
      if (!c.ok || c.refused) return "text-negative";
      if (c.encrypted) return "text-positive";
      return this.plainPolicy === "allow" ? "text-grey-6" : "text-warning";
    },
    redeemLabel(): string {
      if (this.offline)
        return this.$t("RedeemPoolDialog.actions.offline.label");
      if (this.checkingPool)
        return this.$t("RedeemPoolDialog.actions.checking_pool.label");
      if (this.poolCheckNeedsAck)
        return this.$t("RedeemPoolDialog.actions.redeem_anyway.label");
      return this.$t("RedeemPoolDialog.actions.redeem.label");
    },
    ...mapState(useSettingsStore, {
      poolId: "hashuPoolId",
      poolUrl: "hashuPoolUrl",
      workerName: "hashuWorkerName",
      workerPassword: "hashuWorkerPassword",
      savedFallbacks: "hashuFallbackPools",
    }),
    /** Backup pools the active mint takes (0 if it takes none). */
    maxFallbacks(): number {
      return this.hashuMaxFallbackPools[this.activeMintUrl] ?? 0;
    },
    /** Saved backups that are complete, in order. */
    readyFallbacks() {
      return fallbackPoolsFor(this.savedFallbacks);
    },
    /** What this redemption sends: none to a mint that doesn't take them. */
    sentFallbacks() {
      return this.readyFallbacks.slice(0, this.maxFallbacks);
    },
    backupsUnsupported(): boolean {
      return this.readyFallbacks.length > 0 && this.maxFallbacks === 0;
    },
    backupLabel(): string {
      const n = this.readyFallbacks.length;
      return n
        ? this.$t("FallbackPools.summary", { n })
        : this.$t("FallbackPools.summary_none");
    },
    /** The backup pool the rigs are on now, if not the main one. */
    backup(): { pool_url: string; worker_name: string } | null {
      return this.settled ? null : servingBackup(this.progress);
    },
    backupNotice(): string {
      if (!this.backup) return "";
      const why = (this.progress?.serving_pool_reason ?? "").trim();
      return this.$t(
        why ? "FallbackPools.on_backup_why" : "FallbackPools.on_backup",
        {
          pool: poolLabel(this.currentPoolUrl),
          backup: poolLabel(this.backup.pool_url),
          why,
        }
      );
    },
    /** The pool getting the work now: the backup while on one. */
    servingPoolUrl(): string {
      return this.backup?.pool_url || this.currentPoolUrl;
    },
    servingWorker(): string {
      return this.backup?.worker_name || this.currentWorker;
    },
    resolvedPoolUrl(): string {
      return resolvePoolUrl(this.poolId, this.poolUrl);
    },
    poolUrlValid(): boolean {
      return isStratumUrl(this.resolvedPoolUrl);
    },
    /** The whole TiH typed or dragged to, for its bits. */
    previewTih(): number {
      return Math.max(0, Math.floor(Number(this.amountTih) || 0));
    },
    minTih(): number {
      return this.hashuPrices[this.activeMintUrl]?.minRedeemTih || TIH_PER_PIH;
    },
    /** Only spendable vouchers: not from a future or an ended epoch. */
    balance(): number {
      return Number(this.activeBalance) || 0;
    },
    /** Vouchers the mint holds for a redemption the wallet lost track of
     * (set aside after a "Token Pending"); not part of the balance. */
    heldByMint(): number {
      const mint = useMintsStore().mints.find(
        (m) => m.url === this.activeMintUrl
      );
      const ids = new Set(
        (mint?.keysets ?? [])
          .filter((k: any) => k.unit === UNIT_TIH)
          .map((k: any) => k.id)
      );
      return useProofsStore()
        .proofs.filter(
          (p) => p.reserved && p.quote === MINT_LOCKED && ids.has(p.id)
        )
        .reduce((sum, p) => sum + Number(p.amount), 0);
    },
    amountError(): string {
      const a = this.amountTih;
      if (a == null || (a as any) === "") return "";
      if (!Number.isInteger(a) || a < this.minTih) {
        return this.$t("RedeemPoolDialog.inputs.amount.min", {
          min: this.formatCurrency(this.minTih, "tih", true),
        });
      }
      if (a > this.balance) {
        return this.$t("RedeemPoolDialog.inputs.amount.too_much", {
          balance: this.formatCurrency(this.balance, "tih"),
        });
      }
      return "";
    },
    /** The unit the amount is typed in (the display unit). */
    typedUnit(): string {
      return hashTypingUnit(useSettingsStore().hashuUnit)?.label ?? "TiH";
    },
    amountHint(): string {
      return this.etaNote;
    },
    /** Rough seconds to deliver the typed amount; null when there is no
     * estimate (nothing typed, invalid amount, or no mint hashrate). */
    etaSeconds(): number | null {
      const d = this.delivery;
      const a = this.amountTih;
      if (!d || !a || a <= 0 || this.amountError !== "") return null;
      return estimateRedeemSeconds(a, d);
    },
    /** The ETA shown inside the Amount box, e.g. "~41 min". */
    etaShort(): string {
      const secs = this.etaSeconds;
      return secs == null ? "" : `~${formatDuration(secs)}`;
    },
    /** The estimate runs past the mint's current hashrate rental. */
    etaWarn(): boolean {
      const secs = this.etaSeconds;
      const ends = this.delivery?.capacityEndsMs;
      return secs != null && !!ends && Date.now() + secs * 1000 > ends;
    },
    /** One short clause under the Amount box about what the ETA leaves out. */
    etaNote(): string {
      const d = this.delivery;
      const a = this.amountTih;
      if (!d || !a || a <= 0 || this.amountError !== "") return "";
      if (this.etaSeconds == null) return "";
      // Every rig is busy with earlier redemptions: say when this starts.
      const start = d.start_in_s;
      if (start != null && start >= 60) {
        return this.$t("RedeemPoolDialog.estimate.short.rigs_busy", {
          time: formatStartIn(start),
        });
      }
      if (d.queue_tih >= 1) {
        return this.$t("RedeemPoolDialog.estimate.short.queue", {
          queue: this.formatCurrency(Math.round(d.queue_tih), "tih"),
        });
      }
      return "";
    },
    /** A worker name, and for Rigly Block Party a payout address after
     * Rigly's prefix. */
    workerValid(): boolean {
      return workerNameValid(this.poolId, this.workerName);
    },
    /** The mine's miners are offline: it opens no redemption now. */
    offline(): boolean {
      return minersOffline(this.delivery);
    },
    /** This wallet's Hashpool key the redemption mines to, if any. */
    hashpoolKey(): { mintUrl: string; pub: string } | null {
      return hashpoolKeyOf(
        this.resolvedPoolUrl,
        this.workerName,
        usePoolAccountsStore().hashpoolStratums
      );
    },
    /** Hashpool pays a new key nothing for its first minutes: say so
     * when the key has never earned (once its earnings are read), unless
     * this mine mines it to its own key and passes the ehash on. */
    newKeyWarning(): string {
      const k = this.hashpoolKey;
      if (!k || this.started) return "";
      if (
        sweptAt(usePriceStore().hashuEhashSweep[this.activeMintUrl], k.mintUrl)
      )
        return "";
      const miner = useHashpoolMinerStore();
      if (!miner.keyRead(k.mintUrl, k.pub)) return "";
      if (miner.keyEhash(k.mintUrl, k.pub, false).length) return "";
      return this.$t("RedeemPoolDialog.inputs.pool.new_key");
    },
    /** A backup pool this mine doesn't redeem to, by host. */
    unlistedBackup(): string {
      const listed = this.hashuRedeemPools[this.activeMintUrl];
      const f = this.sentFallbacks.find((p) => !poolListed(p.pool_url, listed));
      return f ? poolHost(f.pool_url) : "";
    },
    canRedeem(): boolean {
      return (
        !this.busy &&
        !this.offline &&
        this.poolUrlValid &&
        this.poolListedHere(this.activeMintUrl) &&
        !this.unlistedBackup &&
        this.workerValid &&
        this.amountTih != null &&
        this.amountError === ""
      );
    },
    delivery() {
      return this.hashuDelivery[this.activeMintUrl];
    },
    estimateText(): string {
      const d = this.delivery;
      const a = this.amountTih;
      if (!d || !a || a <= 0 || this.amountError !== "") return "";
      const secs = estimateRedeemSeconds(a, d);
      if (secs == null) return "";
      let t = this.$t("RedeemPoolDialog.estimate.time", {
        time: formatDuration(secs),
        rate: formatHashrate(
          d.hashrate_hs,
          useSettingsStore().hashuRateUnit,
          navigator.language,
          useSettingsStore().hashuAutoScaleSpeed
        ),
      });
      if (d.queue_tih >= 1) {
        t +=
          " " +
          this.$t("RedeemPoolDialog.estimate.queue", {
            queue: this.formatCurrency(Math.round(d.queue_tih), "tih"),
          });
      }
      if (d.capacityEndsMs && Date.now() + secs * 1000 > d.capacityEndsMs) {
        t += " " + this.$t("RedeemPoolDialog.estimate.past_rental");
      }
      return t;
    },
    /** Open with no rig on it: every rig is busy with earlier orders. */
    rigWaitText(): string {
      const p = this.progress;
      if (!p?.waiting_for_rig || this.settled || this.paused) return "";
      return p.start_in_s != null
        ? this.$t("RedeemPoolDialog.status.rig_wait", {
            time: formatStartIn(p.start_in_s),
          })
        : this.$t("RedeemPoolDialog.status.rig_wait_unknown");
    },
    /** Shares arrive over the mine's open stream right now (not polled). */
    // "Live" means nothing once delivery is done, even mid-replay.
    showLiveChip(): boolean {
      return !this.settled && (this.sharesLive || !!this.shareReplay);
    },
    sharesLive(): boolean {
      return (
        !!this.progressUrl &&
        !this.settled &&
        useRedemptionSharesStore().isLive(this.progressUrl)
      );
    },
    /** When the open redemption should finish at the rigs' 5-minute
     * hashrate: where the replay timeline ends (null: unknown). */
    replayEtaMs(): number | null {
      const p = this.progress;
      if (!p || this.settled || this.paused) return null;
      const left = secondsLeft(p);
      return left == null ? null : (p.now_ms ?? Date.now()) + left * 1000;
    },
    /** Paused: the time it still needs, ms, at the speed it had before
     * the pause (else its average while hashing). The timeline's finish
     * keeps moving later, it doesn't jump to now. */
    replayPausedLeftMs(): number | null {
      const p = this.progress;
      if (!p || !this.paused) return null;
      const left = this.lastLeftS ?? pausedSecondsLeft(p);
      return left == null ? null : left * 1000;
    },
    rateText(): string {
      const p = this.progress;
      if (!p || this.settled || this.paused) return "";
      const rate = redemptionRate(p);
      if (!(rate > 0)) return "";
      const left = secondsLeft(p);
      const { hashuRateUnit: unit, hashuAutoScaleSpeed: scale } =
        useSettingsStore();
      return left == null
        ? formatHashrate(rate, unit, navigator.language, scale)
        : this.$t("RedeemPoolDialog.status.rate", {
            rate: formatHashrate(rate, unit, navigator.language, scale),
            time: formatDuration(left),
          });
    },
    /** The wallet holds a stop key for this redemption and it's open. */
    showControls(): boolean {
      return !this.settled && this.progress?.can_stop === true;
    },
    /** Open, readable, but opened without a stop key (an older mint, or
     * before the wallet sent one). */
    controlsUnsupported(): boolean {
      return (
        !this.settled && !!this.progress && this.progress.can_stop === false
      );
    },
    paused(): boolean {
      return !this.settled && this.progress?.paused === true;
    },
    /** Where the hashes go: the mint's word (it changes when the redeemer
     * changes pools), else the original request's. */
    currentPoolUrl(): string {
      return this.progress?.pool_url || this.entry?.poolUrl || "";
    },
    currentWorker(): string {
      return (
        this.progress?.worker_name ||
        this.entry?.workerName ||
        this.trackedWorker
      );
    },
    pausedByOperator(): boolean {
      return this.paused && this.progress?.paused_by === "operator";
    },
    canStopNow(): boolean {
      const p = this.progress;
      return !!p && p.can_stop === true && !p.stop_refusal;
    },
    /** Why a stop isn't offered yet; shown when Stop is tapped. */
    stopHint(): string {
      const p = this.progress;
      if (!p || !this.showControls || !p.stop_refusal) return "";
      const t = (k: string, a?: Record<string, string>) =>
        this.$t(`RedeemPoolDialog.controls.${k}`, a ?? {});
      return p.stop_change_tih === 0
        ? t("stop_nothing_back")
        : t(this.paused ? "stop_after_floor_paused" : "stop_after_floor", {
            floor: this.formatCurrency(p.floor_tih ?? TIH_PER_PIH, "tih"),
          });
    },
    /** What a stop would do now, while confirming it. */
    stopNote(): string {
      const p = this.progress;
      if (!p || !this.showControls || p.stop_refusal) return "";
      if (!this.confirmingStop) return "";
      return this.$t("RedeemPoolDialog.controls.stop_preview", {
        charge: this.formatCurrency(p.stop_charge_tih ?? 0, "tih"),
        change: this.formatCurrency(p.stop_change_tih ?? 0, "tih"),
      });
    },
  },
  watch: {
    /** Read a Hashpool key's earnings once, for the new key warning. */
    hashpoolKey: {
      immediate: true,
      handler(k: { mintUrl: string; pub: string } | null) {
        const miner = useHashpoolMinerStore();
        if (!k || miner.keyRead(k.mintUrl, k.pub)) return;
        void miner.refreshEarned(k.mintUrl, [k.pub]).catch(() => undefined);
      },
    },
    showRedeemPoolDialog(open: boolean) {
      if (open && this.redeemPoolQuote) this.resume(this.redeemPoolQuote);
      else if (open) {
        usePoolAccountsStore().followCards();
        this.startInfo();
      } else {
        this.stopInfo();
        stopChime();
        stopShareNotes();
      }
    },
    progress(p: RedemptionProgress | null) {
      if (p && !this.settled && !p.paused) {
        const left = secondsLeft(p);
        if (left != null) this.lastLeftS = left;
      }
      const e = this.entry;
      if (e && p) {
        void rememberPoolTih(e.quote, e.poolTih, p);
        void rememberBackup(e.quote, e.backupUrl, p);
      }
    },
  },
  beforeUnmount() {
    this.stopPolling();
    this.stopInfo();
    stopChime();
    stopShareNotes();
  },
  methods: {
    /** Stop confirms when allowed; otherwise it says when it will be. */
    tapStop() {
      if (this.stopHint) this.stopHintOpen = !this.stopHintOpen;
      else this.confirmingStop = true;
    },
    /** Plays this redemption's finishing chime, if share sounds are on:
     * on opening a finished one, or on jumping to the end of its
     * timeline. (One that finishes while open chimes from walletMelt.) */
    chime() {
      const settings = useSettingsStore();
      if (!this.progressUrl || !settings.shareSounds || pageHidden()) return;
      // The bar and the timeline can both report one jump to the end.
      const now = Date.now();
      if (now - this.chimedAt < 1000) return;
      this.chimedAt = now;
      void chimeAt(this.progressUrl).catch(() => false);
    },
    /** Whether mine `mint` redeems to the chosen pool. */
    poolListedHere(mint: string): boolean {
      return poolListed(this.resolvedPoolUrl, this.hashuRedeemPools[mint]);
    },
    /** Off the share timeline's replay, back to now. */
    toPresent() {
      this.shareReplay?.pause(performance.now());
      this.shareReplay = null;
    },
    ...mapActions(useWalletStore, ["redeemToPool", "checkOutgoingInvoice"]),
    ...mapActions(usePriceStore, ["fetchHashuInfo"]),
    poolLabel,
    startInfo() {
      this.stopInfo();
      this.fetchHashuInfo(this.activeMintUrl);
      this.infoTimer = setInterval(() => {
        if (!this.started) this.fetchHashuInfo(this.activeMintUrl);
      }, INFO_MS);
    },
    stopInfo() {
      if (this.infoTimer) clearInterval(this.infoTimer);
      this.infoTimer = null;
    },
    /** Ask the mint to test the pool and worker. True when the
     * redemption may go ahead now: the pool passed over an encrypted
     * link, the redeemer already saw this pool's warning, or the mint
     * can't test pools. */
    async poolCheckPasses(): Promise<boolean> {
      const mint = this.activeMintUrl;
      if (!this.hashuPoolCheck[mint]) return true;
      if (this.poolCheckNeedsAck) return true;
      const key = this.currentPoolKey;
      this.checkingPool = true;
      try {
        const { data } = await axios.post<PoolCheckResult>(
          poolCheckUrl(mint),
          {
            pool_url: this.resolvedPoolUrl,
            worker_name: this.workerName.trim(),
            worker_password: this.workerPassword || undefined,
          },
          { timeout: 25000 }
        );
        this.poolCheck = data;
        this.poolCheckFor = key;
        return poolCheckAllows(data, this.plainPolicy);
      } catch (error: any) {
        // 400: the mint won't take this pool (bad URL, private address).
        const msg =
          error?.response?.status === 400 && error?.response?.data?.error;
        if (msg) {
          this.poolCheck = {
            ok: false,
            transport: "plain",
            encrypted: false,
            error: msg,
            refused: true,
            refusal: msg,
          };
          this.poolCheckFor = key;
          return false;
        }
        // The test itself failed (network, busy mint): don't block.
        return true;
      } finally {
        this.checkingPool = false;
      }
    },
    async redeem() {
      if (!this.canRedeem) return;
      // hashu.me: a first redemption at a mine asks for its terms first.
      const terms = useMineTermsStore();
      if (!(await terms.cleared(this.activeMintUrl))) {
        terms.ask(this.activeMintUrl, () => this.redeem());
        return;
      }
      this.busy = true;
      try {
        if (!(await this.poolCheckPasses())) return;
        const res = await this.redeemToPool({
          poolUrl: this.resolvedPoolUrl,
          workerName: this.workerName,
          workerPassword: this.workerPassword,
          amountTih: this.amountTih as number,
          fallbackPools: this.sentFallbacks,
          stopKey: this.hashuRedeemerControls[this.activeMintUrl] === true,
        });
        if (!this.showRedeemPoolDialog) {
          // Closed while it was starting. It runs on, the wallet keeps
          // checking it and takes its change back when it ends.
          notifySuccess(this.$t("RedeemPoolDialog.started_closed"));
          return;
        }
        this.quoteId = res.quote.quote;
        this.trackedMint = this.activeMintUrl;
        this.started = true;
        this.settled = res.state === MeltQuoteState.PAID;
        this.progressUrl = redemptionUrl(
          this.activeMintUrl,
          await redemptionId(res.request)
        );
        this.startPolling();
      } catch (error) {
        console.error(error);
      } finally {
        this.busy = false;
      }
    },
    /** Show the progress of a redemption started earlier (from the
     * Redemptions tab), on whichever mint it went to. */
    async resume(quote: string) {
      this.stopPolling();
      const entry = redemptionEntries(
        useWalletStore().invoiceHistory as any[]
      ).find((e) => e.quote === quote);
      if (!entry) return;
      this.quoteId = entry.quote;
      this.trackedWorker = entry.workerName;
      this.trackedMint = entry.mint;
      this.started = true;
      this.settled = !entry.active;

      this.progress = null;
      this.lastLeftS = null;
      this.progressUnavailable = false;
      // Not the last one's replay: that left the bar stuck.
      this.toPresent();
      this.progressUrl = redemptionUrl(
        entry.mint,
        await redemptionId(entry.request)
      );
      // A finished one: the history has what it cost and the change;
      // read the mint's delivered total once, quietly, for the summary.
      if (entry.active) this.startPolling();
      else {
        this.fetchFinalProgress();
        // Opens at its end: its finishing chime.
        this.chime();
      }
    },
    redemptionPaid(): boolean {
      const entry = (useWalletStore().invoiceHistory as any[]).find(
        (i) => i.quote === this.quoteId
      );
      return entry?.status === "paid";
    },
    async fetchFinalProgress() {
      const url = this.progressUrl;
      try {
        const { data } = await axios.get<RedemptionProgress>(url, {
          timeout: 5000,
        });
        if (this.progressUrl === url) this.progress = data;
      } catch {
        // The summary falls back to what was charged.
      }
    },
    startPolling() {
      this.stopPolling();
      this.poll();
      this.pollTimer = setInterval(() => this.poll(), POLL_MS);
    },
    stopPolling() {
      if (this.pollTimer) clearInterval(this.pollTimer);
      this.pollTimer = null;
    },
    async poll() {
      try {
        const { data } = await axios.get<RedemptionProgress>(this.progressUrl, {
          timeout: 5000,
        });
        this.progress = data;
        this.progressUnavailable = false;
        if (data.state === "completed" || data.state === "settled") {
          // Delivery ended: fetch the change now instead of waiting for the
          // background checker, unless that already did.
          if (!this.redemptionPaid()) {
            try {
              await this.checkOutgoingInvoice(this.quoteId, false);
            } catch {
              // the mint signs change shortly after; try again next poll
            }
          }
          if (this.redemptionPaid()) {
            this.settled = true;
            this.stopPolling();
          }
        }
      } catch {
        // Not a Hashu mint we can read progress from (e.g. a supplier
        // mint), or the redemption isn't open yet.
        if (!this.progress) this.progressUnavailable = true;
      }
    },
    /** Stop, pause or resume this redemption with the wallet's stop key. */
    async act(action: RedeemerAction) {
      const e = this.entry;
      const nonce = parseHashrateRequest(e?.request)?.nonce;
      if (!e || !nonce || !this.progressUrl) return;
      this.actionBusy = action;
      this.actionError = "";
      // A stop returns the undelivered part as change. With Auto mine on,
      // that change would start a new redemption at once: turn it off
      // first (before the change can land) and back on if the stop fails.
      const autoMine = useAutoMineStore();
      const mineUrl = this.sheetMintUrl;
      const pauseAutoMine = action === "stop" && autoMine.isOn(mineUrl);
      if (pauseAutoMine) await autoMine.setOn(mineUrl, false);
      let done = false;
      try {
        const secret = await stopSecretFor(useWalletStore().seed, nonce);
        const body: Record<string, unknown> = { stop_secret: secret };
        if (action === "pool") {
          body.pool_url = this.resolvedPoolUrl;
          body.worker_name = this.workerName.trim();
          if (this.workerPassword?.trim())
            body.worker_password = this.workerPassword.trim();
          // Backups only to a mint that takes them; else keep its list.
          if ((this.hashuMaxFallbackPools[this.sheetMintUrl] ?? 0) > 0)
            body.fallback_pools = this.readyFallbacks.slice(
              0,
              this.hashuMaxFallbackPools[this.sheetMintUrl]
            );
        }
        const { data } = await axios.post<RedemptionProgress>(
          redemptionActionUrl(this.progressUrl, action),
          body,
          { timeout: 10000 }
        );
        done = true;
        this.progress = data;
        this.confirmingStop = false;
        this.changingPool = false;
        if (pauseAutoMine) {
          notify(
            this.$t("RedeemPoolDialog.controls.auto_mine_off", {
              mine: this.sheetMintHost,
            })
          );
        }
        // A stop ends delivery: fetch the change right away.
        if (action === "stop") await this.poll();
      } catch (err: any) {
        // Put it back as it was (no pool check: it was on a moment ago).
        if (pauseAutoMine && !done)
          autoMine.enabled = { ...autoMine.enabled, [mineUrl]: true };
        const msg =
          err?.response?.data?.error ?? err?.message ?? String(err ?? "");
        this.actionError = this.$t("RedeemPoolDialog.controls.failed", {
          error: msg,
        });
      } finally {
        this.actionBusy = "";
      }
    },
    reset() {
      this.confirmingStop = false;
      this.changingPool = false;
      this.actionError = "";
      this.actionBusy = "";
      this.stopPolling();
      this.stopInfo();
      this.toPresent();
      if (this.started) {
        this.started = false;
        this.settled = false;
        this.progress = null;
        this.lastLeftS = null;
        this.progressUnavailable = false;
        this.amountTih = null;
        this.quoteId = "";
        this.trackedWorker = "";
      }
      this.poolCheck = null;
      this.poolCheckFor = "";
      this.trackedMint = "";
      this.redeemPoolQuote = "";
    },
  },
});
</script>

<style scoped>
/* Pause / Change pool / Stop share one row, even on phones. */
.ctl-btn {
  padding-left: 4px;
  padding-right: 4px;
}
.ctl-btn :deep(.q-btn__content) {
  flex-wrap: nowrap;
  white-space: nowrap;
}
.stop-blocked {
  opacity: 0.6;
}
/* No number spinner buttons on the Amount box (the slider sets it). */
.redeem-amount :deep(input[type="number"]) {
  -moz-appearance: textfield;
  appearance: textfield;
}
.redeem-amount :deep(input[type="number"]::-webkit-outer-spin-button),
.redeem-amount :deep(input[type="number"]::-webkit-inner-spin-button) {
  -webkit-appearance: none;
  margin: 0;
}
.redeem-eta {
  cursor: help;
  white-space: nowrap;
}
.redeem-details {
  border-top: 1px solid rgba(128, 128, 128, 0.3);
  padding-top: 8px;
}
.redeem-details > div {
  padding: 3px 0;
}
.redeem-from {
  border: 1px solid rgba(128, 128, 128, 0.3);
  border-radius: 10px;
  padding: 8px 12px;
}
.sheet-logo--plain {
  background: rgba(128, 128, 128, 0.25);
}
.sheet-logo img {
  object-fit: cover;
}
</style>
