<template>
  <!-- hashu.me: a pool card's detailed view, opened from the card's
       vertical dots like a mine's or mint's details. Everything the pool
       reports and what this wallet sent there, by section. -->
  <div class="bg-dark text-white q-pa-md flex flex-center">
    <div class="pool-details-page-content">
      <div v-if="account || autoCard" class="pool-content-container q-px-md">
        <div class="pool-header-container q-mb-lg">
          <div class="pool-header q-pa-md">
            <q-avatar
              size="56px"
              class="pool-avatar q-mb-sm"
              text-color="white"
            >
              <RiglyIcon v-if="provider === 'rigly'" :size="32" />
              <PickaxeIcon v-else :size="30" />
            </q-avatar>
            <div class="pool-name q-mb-xs" data-testid="pool-details-name">
              {{ name }}
            </div>
            <div class="text-grey-6 q-mb-xs" data-testid="pool-details-who">
              {{ who }}
            </div>
            <q-spinner
              v-if="entry.loading"
              size="1.1rem"
              color="grey-6"
              data-testid="pool-details-loading"
            />
          </div>
          <div
            v-if="entry.error && !stats"
            class="pool-note q-mt-md"
            :class="entry.error === 'blocked' ? 'text-grey-5' : 'text-negative'"
            data-testid="pool-details-error"
          >
            {{ $t(`PoolAccounts.errors.${entry.error}`) }}
          </div>
          <div
            v-else-if="stats?.empty"
            class="pool-note q-mt-md text-grey-6"
            data-testid="pool-details-empty"
          >
            {{ $t("PoolAccounts.no_activity") }}
          </div>
        </div>

        <!-- What this wallet's redemptions sent here -->
        <div class="section-divider q-mb-md">
          <div class="divider-line"></div>
          <div class="divider-text">
            {{ $t("PoolAccounts.details.sent_title") }}
          </div>
          <div class="divider-line"></div>
        </div>
        <div class="detail-section q-mb-lg" data-testid="pool-details-sent">
          <div class="detail-item q-mb-md">
            <div class="detail-label">
              <PickaxeIcon :size="20" color="#9E9E9E" class="detail-icon" />
              <div class="detail-name">{{ $t("PoolAccounts.sent") }}</div>
            </div>
            <div class="detail-value text-right">
              <span data-testid="pool-details-sent-tih">{{
                tih(sentTih)
              }}</span>
              <div class="text-caption text-grey-6">
                {{
                  $t("PoolAccounts.details.redemptions", {
                    n: sentRedemptions,
                  })
                }}<template v-if="sentActive">
                  · {{ $t("PoolAccounts.details.delivering") }}</template
                >
              </div>
            </div>
          </div>
          <template v-if="sentRows.length > 1">
            <template v-for="g in sentGroups" :key="g.account">
              <!-- Several accounts (Hashpool keys): each one's total -->
              <div
                v-if="sentGroups.length > 1"
                class="detail-item q-mb-md"
                data-testid="pool-details-sent-account"
              >
                <div class="detail-label">
                  <div class="detail-name text-grey-6">
                    {{ shortAddress(g.account) }}
                  </div>
                </div>
                <div class="detail-value text-grey-6 text-right">
                  {{ tih(g.tih) }}
                  <div
                    v-if="keyEhashAll(g.account)"
                    class="text-caption"
                    data-testid="pool-details-key-ehash"
                  >
                    {{
                      $t("PoolAccounts.details.key_ehash", {
                        amount: keyEhashAll(g.account),
                      })
                    }}
                  </div>
                </div>
              </div>
              <div
                v-for="r in g.workers"
                :key="r.host + r.workerName"
                class="detail-item q-mb-md"
                data-testid="pool-details-sent-row"
              >
                <div class="detail-label">
                  <div class="detail-name detail-sub">
                    {{ r.label || "—" }}
                  </div>
                </div>
                <div class="detail-value">{{ tih(r.tih) }}</div>
              </div>
            </template>
          </template>
          <div class="text-caption text-grey-6">
            {{ $t("PoolAccounts.sent_tooltip") }}
          </div>
        </div>

        <!-- What the pool reports -->
        <template v-if="stats && !stats.empty">
          <div class="section-divider q-mb-md">
            <div class="divider-line"></div>
            <div class="divider-text">
              {{ $t("PoolAccounts.details.stats_title") }}
            </div>
            <div class="divider-line"></div>
          </div>
          <div class="detail-section q-mb-lg" data-testid="pool-details-stats">
            <div class="detail-item q-mb-md" data-testid="pool-account-rate">
              <div class="detail-label">
                <GaugeIcon :size="20" color="#9E9E9E" class="detail-icon" />
                <div class="detail-name">
                  {{ $t("PoolAccounts.details.hashrate") }}
                </div>
              </div>
              <div class="detail-value text-right">
                {{ rate(stats.hashrate) }}
                <div class="text-caption text-grey-6 wrap">
                  {{ $t("PoolAccounts.rate_tooltip") }}
                </div>
              </div>
            </div>
            <div
              v-if="redeemRate !== null"
              class="detail-item q-mb-md"
              data-testid="pool-account-worker-rate"
            >
              <div class="detail-label">
                <PickaxeIcon :size="20" color="#9E9E9E" class="detail-icon" />
                <div class="detail-name">
                  {{
                    $t("PoolAccounts.details.worker_rate", {
                      worker: account?.worker,
                    })
                  }}
                </div>
              </div>
              <div class="detail-value">{{ rate(redeemRate) }}</div>
            </div>
            <div
              v-if="stats.counted"
              class="detail-item q-mb-md"
              data-testid="pool-account-counted"
            >
              <div class="detail-label">
                <HashIcon :size="20" color="#9E9E9E" class="detail-icon" />
                <div class="detail-name">{{ $t("PoolAccounts.counted") }}</div>
              </div>
              <div class="detail-value text-right">
                {{ tih(stats.counted.tih) }}
                <div class="text-caption text-grey-6 wrap">
                  {{ countedTooltip }}
                </div>
              </div>
            </div>
            <div
              v-if="stats.earnedSats !== undefined"
              class="detail-item q-mb-md"
              data-testid="pool-account-earned"
            >
              <div class="detail-label">
                <BitcoinIcon :size="20" color="#9E9E9E" class="detail-icon" />
                <div class="detail-name">
                  {{ $t("PoolAccounts.details.earned") }}
                </div>
              </div>
              <div class="detail-value text-right">
                {{ sats(stats.earnedSats) }}
                <div class="text-caption text-grey-6 wrap">
                  {{ $t(`PoolAccounts.earned_tooltip.${provider}`) }}
                </div>
              </div>
            </div>
            <div
              v-if="stats.balanceSats !== undefined"
              class="detail-item q-mb-md"
              data-testid="pool-account-balance"
            >
              <div class="detail-label">
                <WalletIcon :size="20" color="#9E9E9E" class="detail-icon" />
                <div class="detail-name">{{ $t("PoolAccounts.balance") }}</div>
              </div>
              <div class="detail-value">{{ sats(stats.balanceSats) }}</div>
            </div>
            <template v-if="stats.payouts">
              <div
                class="detail-item q-mb-sm"
                data-testid="pool-account-payouts"
              >
                <div class="detail-label">
                  <BitcoinIcon :size="20" color="#9E9E9E" class="detail-icon" />
                  <div class="detail-name">
                    {{ $t("PoolAccounts.details.paid") }}
                  </div>
                </div>
                <div class="detail-value text-right">
                  {{ sats(paidSats) }}
                  <div class="text-caption text-grey-6 wrap">
                    {{
                      $t("PoolAccounts.details.paid_note", {
                        n: stats.payouts.length,
                        pool: name,
                      })
                    }}
                  </div>
                </div>
              </div>
              <div
                v-for="p in shownPayouts"
                :key="p.txid"
                class="detail-item q-mb-xs payout-row"
                data-testid="pool-account-payout"
              >
                <div class="detail-label text-grey-5">
                  {{ day(p.ts) }}
                  <span class="payout-txid q-ml-sm">{{
                    shortTxid(p.txid)
                  }}</span>
                </div>
                <div class="detail-value">{{ sats(p.sats) }}</div>
              </div>
              <div
                v-if="stats.payouts.length > shownPayouts.length"
                class="text-caption text-grey-6 text-right q-mb-md"
                data-testid="pool-account-payouts-more"
              >
                {{
                  $t("PoolAccounts.more_workers", {
                    n: stats.payouts.length - shownPayouts.length,
                  })
                }}
              </div>
            </template>
            <div
              v-if="stats.bestDifficulty"
              class="detail-item q-mb-md"
              data-testid="pool-account-best"
            >
              <div class="detail-label">
                <TrophyIcon :size="20" color="#9E9E9E" class="detail-icon" />
                <div class="detail-name">{{ $t("PoolAccounts.best") }}</div>
              </div>
              <div class="detail-value text-right">
                {{ bestWork(stats.bestDifficulty) }}
                <div class="text-caption text-grey-6 wrap">
                  {{
                    $t("PoolAccounts.best_tooltip", {
                      d: difficulty(stats.bestDifficulty),
                    })
                  }}
                </div>
              </div>
            </div>
            <template v-if="stats.party">
              <div class="detail-item q-mb-md" data-testid="pool-account-party">
                <div class="detail-label">
                  <UsersIcon :size="20" color="#9E9E9E" class="detail-icon" />
                  <div class="detail-name">
                    {{ $t("PoolAccounts.details.party") }}
                  </div>
                </div>
                <div class="detail-value text-right">
                  {{
                    $t("PoolAccounts.details.party_value", {
                      rate: rate(stats.party.hashrate),
                      n: stats.party.miners,
                    })
                  }}
                  <div class="text-caption text-grey-6 wrap">
                    {{ $t("PoolAccounts.party_tooltip") }}
                  </div>
                </div>
              </div>
              <div
                v-if="stats.party.sharePct > 0"
                class="detail-item q-mb-md"
                data-testid="pool-account-party-share"
              >
                <div class="detail-label">
                  <BitcoinIcon :size="20" color="#9E9E9E" class="detail-icon" />
                  <div class="detail-name">
                    {{ $t("PoolAccounts.details.party_share") }}
                  </div>
                </div>
                <div class="detail-value text-right">
                  {{
                    $t("PoolAccounts.party_share", {
                      pct: pct(stats.party.sharePct),
                      sats: sats(stats.party.rewardSats),
                    })
                  }}
                  <div class="text-caption text-grey-6 wrap">
                    {{ $t("PoolAccounts.party_share_tooltip") }}
                  </div>
                </div>
              </div>
            </template>
            <div
              v-if="stats.lastShare"
              class="detail-item q-mb-md"
              data-testid="pool-account-last-share"
            >
              <div class="detail-label">
                <TimerIcon :size="20" color="#9E9E9E" class="detail-icon" />
                <div class="detail-name">
                  {{ $t("PoolAccounts.details.last_share") }}
                </div>
              </div>
              <div class="detail-value">
                {{
                  $t("PoolAccounts.last_share", { ago: ago(stats.lastShare) })
                }}
              </div>
            </div>
            <template v-if="listsWorkers && stats.workers.length">
              <div class="detail-item q-mb-sm">
                <div class="detail-label">
                  <ServerIcon :size="20" color="#9E9E9E" class="detail-icon" />
                  <div class="detail-name">
                    {{
                      $t("PoolAccounts.workers", { n: stats.workers.length })
                    }}
                  </div>
                </div>
              </div>
              <div data-testid="pool-account-worker-list">
                <div
                  v-for="w in shownWorkers"
                  :key="w.name"
                  class="row justify-between worker-row q-mb-xs"
                  :class="{
                    'text-primary text-weight-bold': isRedeemWorker(w.name),
                  }"
                >
                  <span class="ellipsis">{{ w.name || "—" }}</span>
                  <span>{{ rate(w.hashrate) }}</span>
                </div>
                <div
                  v-if="stats.workers.length > shownWorkers.length"
                  class="text-caption text-grey-6"
                >
                  {{
                    $t("PoolAccounts.more_workers", {
                      n: stats.workers.length - shownWorkers.length,
                    })
                  }}
                </div>
              </div>
            </template>
          </div>
        </template>

        <!-- The account itself -->
        <div class="section-divider q-mb-md">
          <div class="divider-line"></div>
          <div class="divider-text">
            {{ $t("PoolAccounts.details.account_title") }}
          </div>
          <div class="divider-line"></div>
        </div>
        <div class="detail-section q-mb-lg">
          <div class="detail-item q-mb-md">
            <div class="detail-label">
              <PickaxeIcon :size="20" color="#9E9E9E" class="detail-icon" />
              <div class="detail-name">
                {{ $t("PoolAccounts.details.pool") }}
              </div>
            </div>
            <div class="detail-value">{{ name }}</div>
          </div>
          <div
            v-if="address"
            class="detail-item q-mb-md"
            data-testid="pool-details-address"
          >
            <div class="detail-label">
              <BitcoinIcon :size="20" color="#9E9E9E" class="detail-icon" />
              <div class="detail-name">
                {{ $t("PoolAccounts.details.address") }}
              </div>
            </div>
            <div class="detail-value text-right">
              {{ shortAddress(address) }}
              <div
                v-if="xpubIndex != null"
                class="text-caption text-grey-6"
                data-testid="pool-details-from-xpub"
              >
                {{ $t("PayoutXpub.from_xpub", { n: xpubIndex }) }}
              </div>
            </div>
          </div>
          <div v-else-if="accountName" class="detail-item q-mb-md">
            <div class="detail-label">
              <UserIcon :size="20" color="#9E9E9E" class="detail-icon" />
              <div class="detail-name">
                {{ $t("PoolAccounts.details.account") }}
              </div>
            </div>
            <div class="detail-value">
              {{ accountName }}
            </div>
          </div>
          <div v-if="account?.worker" class="detail-item q-mb-md">
            <div class="detail-label">
              <TagIcon :size="20" color="#9E9E9E" class="detail-icon" />
              <div class="detail-name">
                {{ $t("PoolAccounts.details.worker") }}
              </div>
            </div>
            <div class="detail-value">{{ account.worker }}</div>
          </div>
          <div
            v-if="autoCard"
            class="detail-item q-mb-md"
            data-testid="pool-details-workers"
          >
            <div class="detail-label">
              <TagIcon :size="20" color="#9E9E9E" class="detail-icon" />
              <div class="detail-name">
                {{ $t("PoolAccounts.details.workers") }}
              </div>
            </div>
            <div class="detail-value text-right">
              <div v-for="w in autoCard.workers" :key="w" class="ellipsis">
                {{ autoCard.owner ? workerLabel(w) : shortAddress(w) }}
              </div>
            </div>
          </div>
          <div v-if="autoCard" class="detail-item q-mb-md">
            <div class="detail-label">
              <ServerIcon :size="20" color="#9E9E9E" class="detail-icon" />
              <div class="detail-name">
                {{ $t("PoolAccounts.details.pool_url") }}
              </div>
            </div>
            <div class="detail-value">{{ autoCard.poolUrl }}</div>
          </div>
          <div
            v-if="entry.fetchedAt"
            class="detail-item q-mb-md"
            data-testid="pool-details-checked"
          >
            <div class="detail-label">
              <RefreshIcon :size="20" color="#9E9E9E" class="detail-icon" />
              <div class="detail-name">
                {{ $t("PoolAccounts.details.checked") }}
              </div>
            </div>
            <div class="detail-value">
              {{
                $t("PoolAccounts.last_share", {
                  ago: ago(entry.fetchedAt / 1000),
                })
              }}
            </div>
          </div>
        </div>

        <!-- Actions -->
        <div class="section-divider q-mb-md">
          <div class="divider-line"></div>
          <div class="divider-text">
            {{ $t("MintDetailsDialog.actions.title") }}
          </div>
          <div class="divider-line"></div>
        </div>
        <div class="action-buttons-section">
          <a
            v-if="dashboardUrl"
            class="action-button cursor-pointer text-white"
            :href="dashboardUrl"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="pool-account-open"
          >
            <ExternalLinkIcon :size="20" color="#9E9E9E" />
            <div class="action-label">
              {{ $t("PoolAccounts.open_pool", { pool: name }) }}
            </div>
          </a>
          <template v-if="autoCard?.setup">
            <div
              class="action-button cursor-pointer"
              data-testid="auto-pool-setup"
              @click="configuring = !configuring"
            >
              <GaugeIcon :size="20" color="#9E9E9E" />
              <div class="action-label">
                {{ $t("PoolAccounts.auto.setup", { pool: name }) }}
              </div>
            </div>
            <div
              v-if="configuring"
              class="q-mb-md"
              data-testid="auto-pool-form"
            >
              <PoolAccountForm
                :provider="autoCard.setup.provider"
                :initial-address="autoCard.setup.address"
                :initial-worker="autoCard.setup.worker"
                @added="onAdded"
              />
            </div>
          </template>
          <div
            v-if="account"
            class="action-button cursor-pointer"
            data-testid="pool-account-refresh"
            @click="store.refresh(account.id, true, since)"
          >
            <RefreshIcon :size="20" color="#9E9E9E" />
            <div class="action-label">{{ $t("PoolAccounts.refresh") }}</div>
          </div>
          <div
            v-if="address"
            class="action-button cursor-pointer"
            data-testid="pool-account-copy"
            @click="copyText(address)"
          >
            <CopyIcon :size="20" color="#9E9E9E" />
            <div class="action-label">
              {{ $t("PoolAccounts.details.copy_address") }}
            </div>
          </div>
          <div
            v-if="account"
            class="action-button delete-button cursor-pointer"
            data-testid="pool-account-remove"
            @click="remove"
          >
            <TrashIcon :size="20" color="#FF453A" />
            <div class="action-label">{{ $t("PoolAccounts.remove") }}</div>
          </div>
          <div
            v-else
            class="action-button delete-button cursor-pointer"
            data-testid="auto-pool-hide"
            @click="hide"
          >
            <EyeOffIcon :size="20" color="#FF453A" />
            <div class="action-label">{{ $t("PoolAccounts.auto.hide") }}</div>
          </div>
        </div>
      </div>
      <div
        v-else
        class="text-grey-6 q-pa-xl text-center"
        data-testid="pool-details-missing"
      >
        {{ $t("PoolAccounts.details.missing") }}
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapState } from "pinia";
import {
  Bitcoin as BitcoinIcon,
  Copy as CopyIcon,
  ExternalLink as ExternalLinkIcon,
  EyeOff as EyeOffIcon,
  Gauge as GaugeIcon,
  Hash as HashIcon,
  Pickaxe as PickaxeIcon,
  RefreshCw as RefreshIcon,
  Server as ServerIcon,
  Tag as TagIcon,
  Timer as TimerIcon,
  Trash as TrashIcon,
  Trophy as TrophyIcon,
  User as UserIcon,
  Users as UsersIcon,
  Wallet as WalletIcon,
} from "lucide-vue-next";
import {
  type AutoPoolCard,
  type CardAccount,
  type PoolAccount,
  type PoolPayout,
  type PoolProvider,
  type PoolSent,
  type PoolStats,
  autoCardWho,
  autoKeyOf,
  cardAccounts,
  hasWorkerLabel,
  poolDashboardUrl,
  poolName,
  sentSince,
  sentToAccount,
  shortAddress,
  splitWorkerName,
  tihSentByPool,
  workerHashrate,
} from "src/js/pool-accounts";
import {
  formatDuration,
  formatHashrate,
  redemptionEntries,
} from "src/js/hashu-redeem";
import { formatSats } from "src/js/money";
import {
  DEFAULT_DISPLAY_UNIT,
  formatTih,
  formatTihApprox,
  isDisplayUnit,
} from "src/js/hashu";
import { difficultyTih } from "src/js/share-proofs";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { useSettingsStore } from "src/stores/settings";
import { useUiStore } from "src/stores/ui";
import { useWalletStore } from "src/stores/wallet";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";
import { formatShareTotal } from "src/stores/hashpool";
import { usePayoutXpubStore } from "src/stores/payoutXpub";
import RiglyIcon from "src/components/icons/RiglyIcon.vue";
import PoolAccountForm from "src/components/PoolAccountForm.vue";

/** Workers listed before "and N more". */
const MAX_WORKERS = 20;
/** Payouts listed before "and N more". */
const MAX_PAYOUTS = 5;

export default defineComponent({
  name: "PoolDetailsPage",
  mixins: [windowMixin],
  components: {
    BitcoinIcon,
    CopyIcon,
    ExternalLinkIcon,
    EyeOffIcon,
    GaugeIcon,
    HashIcon,
    PickaxeIcon,
    PoolAccountForm,
    RefreshIcon,
    RiglyIcon,
    ServerIcon,
    TagIcon,
    TimerIcon,
    TrashIcon,
    TrophyIcon,
    UserIcon,
    UsersIcon,
    WalletIcon,
  },
  setup() {
    return { store: usePoolAccountsStore() };
  },
  data() {
    // ?setup=1: the card's stats icon opens the setup form at once
    return { configuring: this.$route.query.setup === "1" };
  },
  computed: {
    ...mapState(useSettingsStore, [
      "hashuRateUnit",
      "hashuAutoScaleSpeed",
      "moneyUnit",
    ]),
    ...mapState(useUiStore, ["hideBalance"]),
    ...mapState(usePayoutXpubStore, { payoutParsed: "parsed" }),
    ...mapState(useWalletStore, ["invoiceHistory"]),
    account(): PoolAccount | undefined {
      const id = String(this.$route.query.id ?? "");
      return this.store.accounts.find((a) => a.id === id);
    },
    /** Every row of what this wallet's redemptions sent, per pool worker. */
    allSent(): PoolSent[] {
      return tihSentByPool(
        redemptionEntries((this.invoiceHistory as any[]) ?? [])
      );
    },
    /** A card the wallet added by itself (?auto=<key>), when no account. */
    autoCard(): AutoPoolCard | undefined {
      const key = this.$route.query.auto;
      if (this.account || !key) return undefined;
      return this.store.autoCards.find((c) => c.key === key);
    },
    provider(): PoolProvider | null {
      return this.account?.provider ?? this.autoCard?.provider ?? null;
    },
    /** The payout address, for pools read by address. */
    /** Sats the pool reports paying out, in its window. */
    paidSats(): number {
      return (this.stats?.payouts ?? []).reduce((t, p) => t + p.sats, 0);
    },
    /** The latest payouts, at most MAX_PAYOUTS. */
    shownPayouts(): PoolPayout[] {
      return (this.stats?.payouts ?? []).slice(0, MAX_PAYOUTS);
    },
    /** The xpub index of this card's address, when the user's key gave it
     * to this pool. */
    xpubIndex(): number | null {
      if (!this.payoutParsed || !this.address || !this.provider) return null;
      const store = usePayoutXpubStore();
      return store.isDerived(this.provider, this.address)
        ? store.indexFor(this.provider)
        : null;
    },
    address(): string {
      if (this.account) return this.account.address ?? "";
      const c = this.autoCard;
      return c?.provider && c.provider !== "braiins" ? c.owner : "";
    },
    /** The account at the pool, for pools read by token. */
    accountName(): string {
      if (this.account) {
        return (
          this.stats?.username || this.$t("PoolAccounts.details.token_only")
        );
      }
      return this.autoCard?.provider === "braiins" ? this.autoCard.owner : "";
    },
    entry(): {
      stats?: PoolStats;
      loading?: boolean;
      error?: string;
      fetchedAt?: number;
    } {
      return (this.account && this.store.byId[this.account.id]) || {};
    },
    stats(): PoolStats | undefined {
      return this.entry.stats;
    },
    name(): string {
      if (this.autoCard) return this.autoCard.name;
      return this.account ? poolName(this.account.provider) : "";
    },
    who(): string {
      if (this.autoCard) {
        return autoCardWho(this.autoCard, (worker, n) =>
          this.$t("PoolAccounts.auto.workers_more", { worker, n })
        );
      }
      if (this.account?.address) return shortAddress(this.account.address);
      return this.stats?.username || this.$t("PoolAccounts.token_account");
    },
    dashboardUrl(): string {
      if (this.account) return poolDashboardUrl(this.account);
      const setup = this.autoCard?.setup;
      return setup ? poolDashboardUrl({ id: "", ...setup }) : "";
    },
    /** This wallet's redemptions to this account, per pool worker. */
    sentRows(): PoolSent[] {
      const card = this.autoCard;
      if (card) {
        return this.allSent.filter(
          (r) => r.tih > 0 && autoKeyOf(r).key === card.key
        );
      }
      if (!this.account) return [];
      return sentToAccount(this.allSent, this.account, this.stats?.username);
    },
    /** When this wallet's first redemption here began (unix seconds). */
    since(): number | undefined {
      return sentSince(this.sentRows);
    },
    /** sentRows by the account the pool pays (a key at Hashpool). */
    sentGroups(): CardAccount[] {
      return cardAccounts(this.sentRows);
    },
    sentTih(): number {
      return this.sentRows.reduce((s, r) => s + r.tih, 0);
    },
    sentRedemptions(): number {
      return this.sentRows.reduce((s, r) => s + r.redemptions, 0);
    },
    sentActive(): boolean {
      return this.sentRows.some((r) => r.active);
    },
    /** What the pool's count covers, e.g. "worker hashu, TIDES window". */
    countedTooltip(): string {
      const c = this.stats?.counted;
      if (!c) return "";
      return this.$t(`PoolAccounts.counted_tooltip.${c.window}`, {
        who:
          c.scope === "worker"
            ? this.$t("PoolAccounts.counted_worker", {
                worker: this.account?.worker,
              })
            : this.$t("PoolAccounts.counted_account"),
        n: c.days ?? 0,
      });
    },
    /** Block Party's one worker is the address itself: no list. */
    listsWorkers(): boolean {
      return !!this.account && hasWorkerLabel(this.account.provider);
    },
    redeemRate(): number | null {
      return workerHashrate(this.stats, this.account?.worker);
    },
    /** The redemption worker first, then the busiest. */
    shownWorkers(): PoolStats["workers"] {
      const list = [...(this.stats?.workers ?? [])];
      list.sort(
        (a, b) =>
          Number(this.isRedeemWorker(b.name)) -
            Number(this.isRedeemWorker(a.name)) || b.hashrate - a.hashrate
      );
      return list.slice(0, MAX_WORKERS);
    },
  },
  watch: {
    /** History loaded after the view opened: ask again with the window. */
    since(now?: number, before?: number) {
      if (this.account && now && now !== before)
        void this.store.refresh(this.account.id, true, now);
    },
  },
  mounted() {
    if (this.account)
      void this.store.refresh(this.account.id, false, this.since);
    const mintUrl = this.autoCard?.mintUrl;
    if (mintUrl) {
      useHashpoolMinerStore()
        .refreshEarned(
          mintUrl,
          this.sentGroups.map((g) => g.account)
        )
        .catch(() => {});
    }
  },
  methods: {
    shortAddress,
    isRedeemWorker(name: string): boolean {
      const w = this.account?.worker;
      return !!w && name.toLowerCase() === w.toLowerCase();
    },
    /** Hashpool: all the ehash a key ever earned, converted days
     * included; "" when not Hashpool or not read yet. */
    keyEhashAll(account: string): string {
      const mintUrl = this.autoCard?.mintUrl;
      if (!mintUrl) return "";
      const miner = useHashpoolMinerStore();
      if (!miner.keyRead(mintUrl, account)) return "";
      if (this.hideBalance) return "****";
      return formatShareTotal(
        miner.keyEhash(mintUrl, account, false),
        this.$i18n.locale
      );
    },
    /** A sent row's worker, as the label after the address. */
    workerLabel(workerName: string): string {
      const { label } = splitWorkerName(workerName);
      return label || "—";
    },
    rate(hs: number): string {
      return formatHashrate(
        hs,
        this.hashuRateUnit,
        this.$i18n.locale,
        this.hashuAutoScaleSpeed
      );
    },
    tih(n: number): string {
      return formatTih(
        Math.round(n),
        this.$i18n.locale,
        useSettingsStore().hashuUnitFit(Math.round(n))
      );
    },
    sats(n: number): string {
      return this.hideBalance
        ? "****"
        : formatSats(n, this.moneyUnit, this.$i18n.locale);
    },
    /** A best share as the work it takes on average to find one that
     * hard, in the wallet's hash unit; with auto scale on, scaled to fit
     * this amount (not the balance). */
    bestWork(d: number): string {
      const settings = useSettingsStore();
      const unit = settings.hashuDisplayUnit;
      return `≈ ${formatTihApprox(
        difficultyTih(d),
        this.$i18n.locale,
        isDisplayUnit(unit) ? unit : DEFAULT_DISPLAY_UNIT,
        settings.hashuAutoScaleUnit
      )}`;
    },
    difficulty(d: number): string {
      return new Intl.NumberFormat(this.$i18n.locale, {
        notation: "compact",
        maximumFractionDigits: 1,
      }).format(d);
    },
    pct(p: number): string {
      return (
        new Intl.NumberFormat(this.$i18n.locale, {
          maximumFractionDigits: p < 1 ? 2 : 1,
        }).format(p) + "%"
      );
    },
    day(ts: number): string {
      return new Date(ts * 1000).toLocaleDateString(this.$i18n.locale, {
        month: "short",
        day: "numeric",
      });
    },
    shortTxid(txid: string): string {
      return `${txid.slice(0, 8)}…`;
    },
    ago(ts: number): string {
      return formatDuration(Math.max(0, Date.now() / 1000 - ts));
    },
    /** The auto card became a full card: show that one. */
    onAdded(a: PoolAccount) {
      this.configuring = false;
      this.$router.replace({ path: "/pooldetails", query: { id: a.id } });
    },
    hide() {
      if (!this.autoCard) return;
      this.store.hideAuto(this.autoCard.key);
      this.$router.push("/");
    },
    remove() {
      if (!this.account) return;
      this.store.remove(this.account.id);
      this.$router.push("/");
    },
  },
});
</script>

<style scoped>
.payout-row .detail-label {
  font-variant-numeric: tabular-nums;
}
.payout-txid {
  font-family: monospace;
}
.pool-details-page-content {
  max-width: 600px;
  margin: 0 auto;
  height: 100%;
  overflow-y: auto;
  position: absolute;
  top: 0;
  width: 100%;
}
.pool-content-container {
  max-width: 600px;
  margin: 0 auto;
  position: relative;
}
.pool-header-container {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 100%;
  margin-top: 50px;
}
.pool-header {
  width: 100%;
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  background-color: rgba(255, 255, 255, 0.05);
}
.pool-avatar {
  background: rgba(128, 128, 128, 0.25);
}
.pool-name {
  font-size: 24px;
  font-weight: 600;
  text-align: center;
}
.pool-note {
  width: 100%;
  font-size: 14px;
  line-height: 20px;
}
.section-divider {
  display: flex;
  align-items: center;
  width: 100%;
}
.divider-line {
  flex: 1;
  height: 1px;
  background-color: #333;
}
.divider-text {
  padding: 0 10px;
  font-size: 14px;
  font-weight: 600;
  text-transform: uppercase;
}
.detail-section {
  width: 100%;
}
.detail-item {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  width: 100%;
  gap: 12px;
}
.detail-label {
  display: flex;
  align-items: center;
  flex-shrink: 0;
}
.detail-icon {
  margin-right: 10px;
}
.detail-name {
  font-size: 16px;
  font-weight: 600;
  color: #9e9e9e;
}
.detail-sub {
  padding-left: 30px;
  font-weight: 500;
}
.detail-value {
  font-size: 16px;
  font-weight: 600;
  text-align: right;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.detail-value .wrap {
  white-space: normal;
  font-weight: 400;
}
.worker-row {
  gap: 12px;
  padding-left: 30px;
  font-size: 14px;
}
.action-buttons-section {
  display: flex;
  flex-direction: column;
  width: 100%;
  margin-top: 16px;
  margin-bottom: 32px;
}
.action-button {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 8px;
  border-radius: 8px;
  margin-bottom: 16px;
  text-decoration: none;
}
.action-button:hover {
  background-color: rgba(255, 255, 255, 0.1);
}
.action-label {
  line-height: 24px;
  font-weight: 500;
  font-size: 16px;
}
.delete-button {
  color: #ff453a;
}
</style>
