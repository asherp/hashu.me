<template>
  <!-- <q-card class="q-my-md q-py-sm">
    <q-card-section class="q-mt-sm q-py-xs"> -->
  <div class="q-pt-xl q-pb-md">
    <transition
      appear
      enter-active-class="animated fadeInDown"
      leave-active-class="animated fadeInDown"
      mode="out-in"
    >
      <div class="balance-carousel-shell q-mt-lg q-mb-xl text-primary">
        <transition
          appear
          enter-active-class="animated pulse"
          leave-active-class="animated fadeOut"
        >
          <q-spinner
            v-if="globalMutexLock"
            class="balance-lock-spinner"
            size="sm"
            color="primary"
          />
        </transition>
        <!-- hashu.me: on the Pools tab, what the selected pool owes and
             hasn't paid, else what this wallet sent there, labeled; never
             a spendable balance -->
        <q-carousel
          v-if="poolMode"
          v-model="shownPoolPage"
          transition-prev="slide-right"
          transition-next="slide-left"
          :swipeable="poolPages.length > 1"
          :animated="poolPages.length > 1"
          :height="$q.screen.width < 390 ? '118px' : '88px'"
          class="balance-carousel bg-transparent rounded-borders"
          data-testid="pool-balance"
          @mousedown.stop
          @mousemove.stop
          @mouseup.stop
          @touchstart.stop
          @touchmove.stop
          @touchend.stop
        >
          <q-carousel-slide
            v-for="b in poolPages"
            :key="b.kind"
            :name="b.kind"
            class="balance-slide q-pt-none"
          >
            <div class="col-12" :data-kind="b.kind">
              <h3
                class="balance-amount q-my-none q-py-none cursor-pointer"
                :class="{ 'text-grey-6': b.kind === 'accepted' }"
                data-testid="pool-balance-amount"
                @click="toggleHideBalance"
              >
                <strong>{{ poolAmount(b) }}</strong>
              </h3>
              <div class="balance-secondary-line q-mt-sm">
                <span data-testid="pool-balance-label">{{ poolLabel(b) }}</span>
                <q-tooltip v-if="b.kind !== 'none'">{{
                  $t(`BalanceView.pool.tooltip.${b.kind}`)
                }}</q-tooltip>
              </div>
            </div>
          </q-carousel-slide>
        </q-carousel>
        <!-- No account of the tab's kind yet -->
        <div
          v-else-if="kindMismatch"
          class="pool-balance"
          data-testid="kind-balance-empty"
        >
          <h3 class="balance-amount q-my-none q-py-none text-grey-6">
            <strong>—</strong>
          </h3>
          <div class="balance-secondary-line q-mt-sm">
            {{ $t(`BalanceView.empty.${tab}`) }}
          </div>
        </div>
        <q-carousel
          v-else
          v-model="activePage"
          transition-prev="slide-right"
          transition-next="slide-left"
          :swipeable="hasMultipleBalanceUnits"
          :animated="hasMultipleBalanceUnits"
          :height="$q.screen.width < 390 ? '118px' : '88px'"
          control-color="primary"
          class="balance-carousel bg-transparent rounded-borders"
          @mousedown.stop
          @mousemove.stop
          @mouseup.stop
          @touchstart.stop
          @touchmove.stop
          @touchend.stop
        >
          <q-carousel-slide
            v-for="unit in balanceUnits"
            :key="unit"
            :name="unit"
            class="balance-slide q-pt-none"
          >
            <div class="row full-width">
              <div class="col-12">
                <h3
                  class="balance-amount q-my-none q-py-none cursor-pointer"
                  data-testid="wallet-balance"
                  :data-unit="unit"
                  :style="balanceFontStyle(unit)"
                  @click="toggleHideBalance"
                >
                  <strong>
                    <AnimatedNumber
                      :value="totalBalanceForUnit(unit)"
                      :format="(val) => formatBalance(val, displayUnit(unit))"
                      class="q-my-none q-py-none cursor-pointer"
                    />
                  </strong>
                </h3>
                <div class="balance-secondary-line q-mt-sm">
                  <strong v-if="showSecondaryBalance(unit)">
                    <AnimatedNumber
                      :value="secondaryBalanceValue(unit)"
                      :format="(val) => formatSecondary(val, unit)"
                    />
                    <q-tooltip v-if="isTihUnit(unit)">
                      {{
                        $t("BalanceView.tih_price", {
                          price: hashprice,
                          msat: formatMsatPerPih(),
                        })
                      }}
                    </q-tooltip>
                    <q-tooltip v-else>
                      1 BTC =
                      {{
                        formatCurrency(
                          bitcoinPriceForUnit(unit),
                          priceDisplayUnit(unit)
                        )
                      }}
                    </q-tooltip>
                  </strong>
                  <!-- Energy units on and the mine states its rigs' J/TH:
                       the balance as energy at today's rigs -->
                  <span
                    v-if="energyText(unit)"
                    class="balance-energy"
                    :class="{ 'q-ml-sm': showSecondaryBalance(unit) }"
                    data-testid="wallet-balance-energy"
                  >
                    <span v-if="showSecondaryBalance(unit)" class="q-mr-sm"
                      >·</span
                    >{{ energyText(unit) }}
                    <q-tooltip>{{ energyTooltip }}</q-tooltip>
                  </span>
                </div>
              </div>
            </div>
          </q-carousel-slide>
        </q-carousel>
        <!-- The pool's pages: pending, then accepted -->
        <div
          v-if="poolMode"
          class="balance-unit-dots"
          :class="{ 'balance-unit-dots--hidden': poolPages.length < 2 }"
          :aria-hidden="poolPages.length < 2"
        >
          <button
            v-for="b in poolPages"
            :key="b.kind"
            type="button"
            class="balance-unit-dot"
            :class="{ 'balance-unit-dot--active': shownPoolPage === b.kind }"
            :aria-label="poolLabel(b)"
            :aria-pressed="shownPoolPage === b.kind"
            data-testid="pool-balance-dot"
            @click="poolPage = b.kind"
          ></button>
        </div>
        <div
          v-else
          class="balance-unit-dots"
          :class="{
            'balance-unit-dots--hidden':
              !hasMultipleBalanceUnits || kindMismatch,
          }"
          :aria-hidden="!hasMultipleBalanceUnits"
        >
          <button
            v-for="unit in balanceUnits"
            :key="unit"
            type="button"
            class="balance-unit-dot"
            :class="{ 'balance-unit-dot--active': activePage === unit }"
            :aria-label="`Show ${unitLabel(unit)} balance`"
            :aria-pressed="activePage === unit"
            :tabindex="hasMultipleBalanceUnits ? 0 : -1"
            @click="setActiveUnit(unit)"
          ></button>
        </div>
      </div>
    </transition>
    <div
      v-if="!poolMode && !kindMismatch && activeMint().mint.errored"
      class="row q-mt-md q-mb-none text-secondary"
    >
      <div class="col-12">
        <span class="text-red text-weight-bold">
          {{ $t("BalanceView.mintError.label") }}
          <q-icon name="error" class="q-ml-xs" size="xs" />
        </span>
      </div>
    </div>
    <!-- mint url -->
    <div
      class="row q-mt-md q-mb-none text-secondary"
      v-if="activeMintUrl && !poolMode && !kindMismatch"
    >
      <div class="col-12 cursor-pointer">
        <span class="text-weight-light" @click="setTab(activeMintKind)">
          {{ $t(`BalanceView.mintUrl.kind.${activeMintKind}`) }}:
          <b>{{ activeMintLabel }}</b>
        </span>
        <span
          v-if="msatPerPih > 0"
          class="text-weight-light"
          data-testid="balance-hashprice"
        >
          · <b>{{ hashprice }}</b>
          <q-tooltip>{{ $t("MintSettings.price_tooltip") }}</q-tooltip>
        </span>
      </div>
    </div>
    <!-- hashu.me: the active mine's open redemptions (Auto mine or
         manual), from the wallet's own melt records; a tap opens the
         Redeem to pool sheet -->
    <div
      v-if="activeRedemptions.length && !poolMode && !kindMismatch"
      class="row q-mt-sm q-mb-none text-secondary"
      data-testid="balance-redeeming"
    >
      <div class="col-12">
        <q-chip
          dense
          outline
          clickable
          color="primary"
          class="balance-redeeming-chip"
          data-testid="balance-redeeming-chip"
          @click="openRedemption"
        >
          <PickaxeIcon :size="14" class="q-mr-xs balance-redeeming-icon" />
          {{ redeemingLabel }}
        </q-chip>
      </div>
    </div>
    <!-- hashu.me: the future epoch picked on the mine's card; tap to go
         back to now -->
    <div
      v-if="selectedEpochRow && !poolMode && !kindMismatch"
      class="row q-mb-none text-secondary"
      data-testid="balance-epoch"
    >
      <div class="col-12">
        <q-chip
          dense
          removable
          outline
          color="primary"
          icon="schedule"
          :label="
            $t('BalanceView.epoch', {
              epoch: selectedEpochRow.epoch,
              date: formatEpochDate(selectedEpochRow.at),
            })
          "
          data-testid="balance-epoch-chip"
          @remove="clearEpoch"
        />
      </div>
    </div>
    <!-- What every account holds in this unit, when that's more than the
         selected one's -->
    <div
      class="row q-mb-none text-secondary"
      v-if="showTotal"
      data-testid="balance-total"
    >
      <div class="col-12">
        <span class="q-my-none q-py-none text-weight-regular">
          {{ $t("BalanceView.total.label") }}:
          <b>
            <AnimatedNumber
              :value="allAccountsBalance"
              :format="(val) => formatBalance(val, displayUnit(activePage))"
              class="q-my-none q-py-none cursor-pointer"
            />
          </b>
        </span>
      </div>
    </div>
  </div>
  <!-- </q-card-section>
  </q-card> -->
</template>
<script lang="ts">
import { defineComponent } from "vue";
import { mintDomain } from "src/js/wallet-helpers";
import { mintAccountKind, type AccountKind } from "src/js/account-kind";
import { mapState, mapWritableState, mapActions } from "pinia";
import { useMintsStore } from "src/stores/mints";
import { useSettingsStore } from "src/stores/settings";
import { useTokensStore } from "src/stores/tokens";
import { useUiStore } from "src/stores/ui";
import { useWalletStore } from "src/stores/wallet";
import { usePriceStore } from "src/stores/price";
import AnimatedNumber from "src/components/AnimatedNumber.vue";
import { Pickaxe as PickaxeIcon } from "lucide-vue-next";
import { redemptionEntries, type RedemptionEntry } from "src/js/hashu-redeem";
import { useEpochsStore } from "src/stores/epochs";
import { formatEpochDate, type EpochBalanceRow } from "src/js/hashu-epochs";
import { formatShareTotal, useHashpoolStore } from "src/stores/hashpool";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { isShareUnit } from "src/js/hashpool";
import { type PoolBalance, poolBalances } from "src/js/pool-balance";
import { UNIT_TIH, tihToSats, formatHashprice, unitName } from "src/js/hashu";
import { formatMsatAmount, formatSats } from "src/js/money";
import { formatEnergy, formatJPerTh, tihToJoules } from "src/js/energy";
import { sumProofAmounts } from "src/js/proofs";
import { useProofsStore } from "src/stores/proofs";
import {
  hasBothSatUnits,
  isSatUnit as isSatOrMsat,
  primarySatUnit,
  toMsat,
} from "src/js/sat-units";

export default defineComponent({
  name: "BalanceView",
  mixins: [windowMixin],
  components: {
    AnimatedNumber,
    PickaxeIcon,
  },
  props: {
    setTab: Function,
  },
  computed: {
    ...mapState(useMintsStore, [
      "activeMintUrl",
      "activeProofs",
      "mints",
      "activeUnit",
      "activeMint",
    ]),
    ...mapState(useTokensStore, ["historyTokens"]),
    ...mapState(useProofsStore, ["proofs"]),
    ...mapState(useUiStore, ["globalMutexLock", "tab"]),
    /** Pools tab: the balance is the selected pool's, not a mint's. */
    poolMode(): boolean {
      return this.tab === "pools";
    },
    /** Mines or Mints tab with no account of that kind to show. */
    kindMismatch(): boolean {
      return (
        !this.poolMode &&
        (this.tab === "mines" || this.tab === "mints") &&
        this.activeMintKind !== this.tab
      );
    },
    /** The Pools tab's pages for the selected (else top) card:
     * pending, then accepted. */
    poolPages(): PoolBalance[] {
      const store = usePoolAccountsStore();
      const card = store.shownCard;
      const id = card?.account?.id;
      const stats = id ? store.byId[id]?.stats : undefined;
      const mintUrl = card?.auto?.mintUrl;
      const shares = mintUrl ? useHashpoolStore().pendingShares(mintUrl) : [];
      return poolBalances(card, stats, shares);
    },
    /** The pool page on show: the one picked, else the first. */
    shownPoolPage: {
      get(): string {
        const kinds = this.poolPages.map((b) => b.kind);
        return kinds.includes(this.poolPage) ? this.poolPage : kinds[0];
      },
      set(kind: string) {
        this.poolPage = kind;
      },
    },
    ...mapState(usePriceStore, [
      "bitcoinPrice",
      "bitcoinPrices",
      "currentCurrencyPrice",
      "hashuPrices",
    ]),
    // The picked epoch's price when one is picked, else the mine's.
    msatPerPih: function (): number {
      return usePriceStore().msatPerPihFor(
        this.activeMintUrl,
        this.selectedEpochRow?.epoch
      );
    },
    ...mapState(useSettingsStore, [
      "bitcoinPriceCurrency",
      "hashuUnit",
      "moneyUnit",
    ]),
    /** Monetary unit setting with the rates it needs. */
    money: function () {
      return usePriceStore().money(this.activeMintUrl);
    },
    /** Where the energy figure comes from: the mine's stated J/TH. */
    energyTooltip(): string {
      const eff = usePriceStore().hashuEfficiency[this.activeMintUrl];
      if (!eff) return "";
      return this.$t("BalanceView.energy_tooltip", {
        efficiency: formatJPerTh(eff.jPerTh, navigator.language),
      }) as string;
    },
    hashprice: function (): string {
      return formatHashprice(
        this.msatPerPih,
        this.hashuUnit,
        navigator.language,
        this.money
      );
    },
    ...mapWritableState(useMintsStore, ["activeUnit"]),
    ...mapWritableState(useUiStore, [
      "hideBalance",
      "lastBalanceCached",
      "showRedeemPoolDialog",
      "redeemPoolQuote",
    ]),
    pendingBalance: function () {
      return -this.historyTokens
        .filter((t) => t.status == "pending")
        .filter((t) => t.unit == this.activeUnit)
        .reduce((sum, el) => (sum += el.amount), 0);
    },
    /**
     * The balance pages: one per unit, except that sat and msat at the
     * same mine or pool are one page, "sat".
     */
    balanceUnits: function (): string[] {
      const units = this.mintBalanceUnits;
      if (!this.satsMerged) return units;
      return units.filter((u) => u.toLowerCase() !== "msat");
    },
    /**
     * The page on show. On the sats page of a mine with both, the active
     * unit (what Send spends) is whichever of sat and msat holds more.
     */
    activePage: {
      get(): string {
        return this.satsMerged && isSatOrMsat(this.activeUnit)
          ? "sat"
          : this.activeUnit;
      },
      set(page: string) {
        this.activeUnit =
          this.satsMerged && page === "sat" ? this.primarySat : page;
      },
    },
    /** sat or msat, whichever the active account holds more of. */
    primarySat: function (): string | undefined {
      const mint = this.activeMint();
      return primarySatUnit(this.mintBalanceUnits, (u: string) =>
        mint.unitBalance(u)
      );
    },
    /** True when the active account issues both sat and msat. */
    satsMerged: function (): boolean {
      return hasBothSatUnits(this.mintBalanceUnits);
    },
    mintBalanceUnits: function (): string[] {
      const mint = this.activeMint();
      const nut4Methods = mint.mint.info?.nuts?.[4]?.methods || [];
      const nut5Methods = mint.mint.info?.nuts?.[5]?.methods || [];
      const advertisedUnits = [...nut4Methods, ...nut5Methods]
        .map((method) => method.unit)
        .filter(Boolean);
      // A unit the mint only has retired keysets for (its old "thh") is not
      // a balance the wallet can hold any more, even if still advertised.
      const retired = (unit: string) => {
        const keysets = mint.mint.keysets.filter((k) => k.unit === unit);
        return keysets.length > 0 && !keysets.some((k) => k.active);
      };
      const units = [
        ...mint.units,
        ...advertisedUnits.filter((u) => !retired(u)),
      ].filter(Boolean);
      // A Hashpool mine's ehash is pay still pending: it shows on the
      // stratum's pool card (Pools tab), not as a balance here.
      const uniqueUnits = [...new Set(units)].filter((u) => !isShareUnit(u));
      if (!uniqueUnits.length) {
        return [this.activeUnit || "sat"];
      }
      return uniqueUnits.sort((a, b) => {
        // sat, then msat, first.
        const ma = isSatOrMsat(a);
        const mb = isSatOrMsat(b);
        if (ma !== mb) return ma ? -1 : 1;
        if (ma) return a.toLowerCase() === "sat" ? -1 : 1;
        return a.localeCompare(b);
      });
    },
    hasMultipleBalanceUnits: function () {
      return this.balanceUnits.length > 1;
    },
    balancesOptions: function () {
      return this.balanceUnits.map((unit) => ({
        label: this.unitLabel(unit),
        value: unit,
      }));
    },
    allMintKeysets: function () {
      return [].concat(...this.mints.map((m) => m.keysets));
    },
    /** Every account's balance on the page shown (sat and msat as one,
     * in msat, when the selected account merges them). */
    allAccountsBalance(): number {
      const page = this.activePage;
      if (this.satsMerged && isSatOrMsat(page)) {
        return (
          toMsat(this.unitTotal("sat"), "sat") +
          toMsat(this.unitTotal("msat"), "msat")
        );
      }
      return this.unitTotal(page);
    },
    /** The active mine's open redemptions, newest first. */
    activeRedemptions(): RedemptionEntry[] {
      const same = (u: string) => (u ?? "").replace(/\/+$/, "").toLowerCase();
      const url = same(this.activeMintUrl);
      if (!url) return [];
      return redemptionEntries(
        (useWalletStore().invoiceHistory as any[]) ?? []
      ).filter((e) => e.active && same(e.mint) === url);
    },
    /** "Redeeming 4 PiH at Braiins Pool", or "… at 2 pools". */
    redeemingLabel(): string {
      const list = this.activeRedemptions;
      const tih = list.reduce((a, r) => a + (Number(r.amountTih) || 0), 0);
      const amount = this.hideBalance
        ? "****"
        : useUiStore().formatAmountFit(tih, UNIT_TIH);
      const names = new Set(
        list.map((r) =>
          usePoolAccountsStore().poolNameOf(r.poolUrl, r.workerName)
        )
      );
      if (names.size === 1) {
        return this.$t("BalanceView.redeeming.one", {
          amount,
          pool: [...names][0],
        }) as string;
      }
      return this.$t("BalanceView.redeeming.many", {
        amount,
        count: names.size,
      }) as string;
    },
    /** The future epoch picked on the active mine's card, if any. */
    selectedEpochRow(): EpochBalanceRow | undefined {
      if (!this.activeMintUrl) return undefined;
      return useEpochsStore().selectedRow(this.activeMintUrl);
    },
    /** Other accounts hold some of this unit too. */
    showTotal(): boolean {
      if (this.poolMode || this.kindMismatch) return false;
      if (this.selectedEpochRow) return false;
      return (
        this.allAccountsBalance > this.totalBalanceForUnit(this.activePage)
      );
    },
    /** The active account's kind, so the label reads Mine, Pool or Mint. */
    activeMintKind: function (): AccountKind {
      return mintAccountKind(this.activeMint().mint);
    },
    activeMintLabel: function () {
      const mintClass = this.activeMint();

      // The domain, not the mine's self-reported name (spoofable).
      return mintDomain(mintClass.mint.url || this.activeMintUrl);
    },
    getBalance: function () {
      return sumProofAmounts(this.activeProofs.flat());
    },
  },
  data() {
    return {
      priceLabel: null,
      /** The Pools tab page picked (a PoolBalance kind); "" = first. */
      poolPage: "",
    };
  },
  mounted() {
    this.fetchBitcoinPrice();
    this.fetchHashuPrice(this.activeMintUrl);
  },
  watch: {
    // hashu.me: keep the active mint's epoch index fresh, so vouchers
    // dated to a future epoch stay out of the spendable balance.
    activeMintUrl: {
      immediate: true,
      handler(url: string, previous?: string) {
        if (url) useEpochsStore().refresh(url);
        // A future epoch picked on another mine no longer applies.
        const picked = useEpochsStore().selection;
        if (picked && picked.mintUrl !== url) {
          useEpochsStore().select(picked.mintUrl, null);
        }
        // Hashpool mints: which epochs are mining, waiting or paid.
        if (url) useHashpoolStore().refresh(url);
        // ...and collect this wallet's new shares, converting paid epochs.
        if (url) useHashpoolMinerStore().autoSync(url);
        // The price is fetched on mount; refetch it when the mint changes.
        if (previous !== undefined) this.fetchHashuPrice(url);
      },
    },
    balanceUnits: {
      immediate: true,
      handler(units: string[]) {
        if (units.length && !units.includes(this.activePage)) {
          this.activePage = units[0];
        }
      },
    },
    // On the merged sats page, spend whichever of sat and msat holds more.
    primarySat: {
      immediate: true,
      handler(unit?: string) {
        if (
          unit &&
          this.satsMerged &&
          isSatOrMsat(this.activeUnit) &&
          this.activeUnit !== unit
        ) {
          this.activeUnit = unit;
        }
      },
    },
  },
  methods: {
    ...mapActions(useWalletStore, ["checkPendingTokens"]),
    /** A pool page's big number. */
    poolAmount(b: PoolBalance): string {
      if (b.kind === "pending-sats") return this.formatBalance(b.sats, "sat");
      if (b.kind === "pending-ehash") {
        if (this.hideBalance) return "****";
        return formatShareTotal(b.shares, navigator.language);
      }
      if (b.kind === "accepted") return this.formatBalance(b.tih, UNIT_TIH);
      return "—";
    },
    /** The line under a pool page's number: what it is, and where. */
    poolLabel(b: PoolBalance): string {
      if (b.kind === "none") return this.$t("BalanceView.pool.none");
      if (b.kind === "accepted") {
        return this.$t("BalanceView.pool.accepted", { pool: b.name });
      }
      if (b.kind === "unreadable") {
        return this.$t("BalanceView.pool.unreadable", { pool: b.name });
      }
      if (b.kind === "unreported" && !b.reading) {
        return this.$t("BalanceView.pool.unreported", { pool: b.name });
      }
      const label = this.$t("BalanceView.pool.pending", { pool: b.name });
      if (b.kind === "pending-ehash") {
        const msat = useHashpoolStore().pendingMsat(b.mintUrl, b.shares);
        if (msat > 0) {
          const about = this.hideBalance
            ? "****"
            : formatMsatAmount(msat, this.money, navigator.language);
          return `${label} · ≈ ${about}`;
        }
      }
      return label;
    },
    ...mapActions(usePriceStore, ["fetchBitcoinPrice", "fetchHashuPrice"]),
    setActiveUnit(page: string) {
      this.activePage = page;
    },
    toggleUnit: function () {
      const units = this.activeMint().units;
      this.activeUnit =
        units[(units.indexOf(this.activeUnit) + 1) % units.length];
      return this.activeUnit;
    },
    // hashu.me: long unit labels (e.g. "0.000127 PH/s/Day") shrink the
    // balance so it fits a phone screen instead of overflowing.
    balanceFontStyle(unit: string) {
      const text = String(
        this.formatBalance(
          this.totalBalanceForUnit(unit),
          this.displayUnit(unit)
        ) ?? ""
      );
      if (text.length <= 12) return {};
      return { fontSize: `min(3rem, ${(150 / text.length).toFixed(1)}vw)` };
    },
    formatEpochDate,
    /** Back to now: the wallet's spendable balance. */
    /** Opens the Redeem to pool sheet on the newest open redemption. */
    openRedemption() {
      const r = this.activeRedemptions[0];
      if (!r) return;
      this.redeemPoolQuote = r.quote;
      this.showRedeemPoolDialog = true;
    },
    clearEpoch() {
      useEpochsStore().select(this.activeMintUrl, null);
    },
    toggleHideBalance() {
      this.hideBalance = !this.hideBalance;
    },
    /** The unit a page's amount is in: msat when sat and msat share it. */
    displayUnit(unit: string) {
      return this.satsMerged && isSatOrMsat(unit) ? "msat" : unit;
    },
    unitLabel(unit: string) {
      if (isSatOrMsat(unit)) return "BTC";
      return unitName(unit);
    },
    /** What the selected account holds in `unit` (its spendable vouchers;
     * sat and msat as one, in msat, when it holds both). */
    totalBalanceForUnit(unit: string): number {
      const mint = this.activeMint();
      // A future epoch picked on the mine's card: what it holds there.
      const picked = this.selectedEpochRow;
      if (picked && this.isTihUnit(unit)) return picked.amount;
      if (this.satsMerged && isSatOrMsat(unit)) {
        return (
          toMsat(mint.unitBalance("sat"), "sat") +
          toMsat(mint.unitBalance("msat"), "msat")
        );
      }
      return mint.unitBalance(unit);
    },
    /** What every account holds in `unit`. */
    unitTotal(unit: string): number {
      const normalizedUnit = unit.toLowerCase();
      const keysetIds = new Set(
        this.mints
          .flatMap((mint) => mint.keysets || [])
          .filter((keyset) => keyset.unit.toLowerCase() === normalizedUnit)
          .map((keyset) => keyset.id)
      );
      // Vouchers dated to a future epoch aren't spendable yet; they are
      // listed by epoch on the mint's card instead.
      return sumProofAmounts(
        useEpochsStore().spendable(
          this.proofs.filter(
            (proof) => keysetIds.has(proof.id) && !proof.reserved
          )
        )
      );
    },
    isTihUnit(unit: string) {
      return unit.toLowerCase() === UNIT_TIH;
    },
    formatMsatPerPih() {
      return new Intl.NumberFormat(navigator.language).format(this.msatPerPih);
    },
    /** sat or msat: shown with the fiat value under it. */
    isSatUnit(unit: string) {
      return isSatOrMsat(unit);
    },
    isFiatUnit(unit: string) {
      return ["usd", "eur"].includes(unit.toLowerCase());
    },
    bitcoinPriceForUnit(unit: string) {
      if (this.isFiatUnit(unit)) {
        return (
          this.bitcoinPrices[unit.toUpperCase()] || this.currentCurrencyPrice
        );
      }
      return this.currentCurrencyPrice;
    },
    priceDisplayUnit(unit: string) {
      if (this.isFiatUnit(unit)) {
        return unit.toLowerCase();
      }
      return this.bitcoinPriceCurrency;
    },
    secondaryUnit(unit: string) {
      if (this.isSatUnit(unit)) {
        return this.bitcoinPriceCurrency;
      }
      return "sat";
    },
    /** The balance as energy at the mine's stated J/TH ("≈ 4.2 kWh"),
     * or "" with energy units off, no stated figure, or not TiH. */
    energyText(unit: string): string {
      const family = useSettingsStore().hashuEnergy;
      const eff = usePriceStore().hashuEfficiency[this.activeMintUrl];
      if (!family || !eff || !this.isTihUnit(unit)) return "";
      const tih = this.totalBalanceForUnit(unit);
      if (!(tih > 0)) return "";
      if (this.hideBalance) return "≈ ****";
      return formatEnergy(
        tihToJoules(tih, eff.jPerTh),
        family,
        navigator.language,
        true
      );
    },
    showSecondaryBalance(unit: string) {
      if (this.isTihUnit(unit)) return this.msatPerPih > 0;
      return (
        Boolean(this.bitcoinPriceForUnit(unit)) &&
        (this.isSatUnit(unit) || this.isFiatUnit(unit))
      );
    },
    formatSecondary(val: number, unit: string) {
      // hashu.me: under TiH this is what the vouchers cost at the mint's
      // price, in the Monetary unit setting (sat, ₿, BTC, msat).
      if (this.isTihUnit(unit)) {
        // Derived from the balance, so it hides with it.
        if (this.hideBalance) return "≈ ****";
        return `≈ ${formatSats(
          Math.round(val),
          this.money,
          navigator.language
        )}`;
      }
      return this.formatCurrency(val, this.secondaryUnit(unit));
    },
    secondaryBalanceValue(unit: string) {
      const balance = this.totalBalanceForUnit(unit);
      if (this.isTihUnit(unit)) {
        return Math.round(tihToSats(balance, this.msatPerPih));
      }
      const bitcoinPrice = this.bitcoinPriceForUnit(unit);
      if (!bitcoinPrice) return 0;
      if (this.isSatUnit(unit)) {
        const sats = toMsat(balance, this.displayUnit(unit)) / 1000;
        return (bitcoinPrice / 100000000) * sats;
      }
      return (balance / 100 / bitcoinPrice) * 100000000;
    },
  },
});
</script>
<style scoped>
.balance-redeeming-icon {
  vertical-align: -2px;
}
.animated.pulse {
  animation-duration: 0.5s;
}
.animated.fadeInDown {
  animation-duration: 0.3s;
}
.balance-carousel-shell {
  overflow-x: hidden;
  overscroll-behavior-x: contain;
  position: relative;
  touch-action: pan-y;
}
.balance-lock-spinner {
  left: 50%;
  position: absolute;
  top: -1.5rem;
  transform: translateX(-50%);
  z-index: 1;
}
.balance-carousel {
  overflow: hidden;
  overscroll-behavior-x: contain;
  touch-action: pan-y;
}
.balance-slide {
  align-items: flex-start;
  display: flex;
  justify-content: center;
}
.balance-amount {
  align-items: center;
  display: flex;
  justify-content: center;
  line-height: 1.05;
  min-height: 50px;
  white-space: nowrap;
}
.balance-secondary-line {
  align-items: center;
  display: flex;
  justify-content: center;
  min-height: 24px;
}
.balance-unit-dots {
  align-items: center;
  display: flex;
  height: 18px;
  justify-content: center;
  min-height: 18px;
}
.balance-unit-dots--hidden {
  opacity: 0;
  pointer-events: none;
}
.balance-unit-dot {
  align-items: center;
  background: transparent;
  border: 0;
  color: var(--q-primary);
  cursor: pointer;
  display: flex;
  height: 18px;
  justify-content: center;
  opacity: 0.28;
  padding: 0;
  transition: opacity 0.2s ease, transform 0.2s ease;
  width: 14px;
}
.balance-unit-dot::after {
  background: currentColor;
  border-radius: 50%;
  content: "";
  height: 7px;
  width: 7px;
}
.balance-unit-dot--active {
  opacity: 0.9;
  transform: scale(1.15);
}
.balance-unit-dot:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 4px;
}
</style>
