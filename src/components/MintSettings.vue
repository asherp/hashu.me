<template>
  <AddMintDialog
    :addMintData="cashuDialogData || addMintData"
    :showAddMintDialog="showAddMintDialog"
    @update:showAddMintDialog="showAddMintDialog = $event"
    :addMintBlocking="addMintBlocking"
    @add="addMintInternal"
  />

  <div style="max-width: 800px; margin: 0 auto">
    <!-- ////////////////////// SETTINGS ////////////////// -->
    <div class="q-py-md q-px-xs text-left" on-left>
      <q-list padding>
        <!-- <q-item-label header>Your mints</q-item-label> -->
        <!-- MINT CARDS -->
        <!-- hashu.me: the Accounts tab groups cards as Mines (Hashu, sell
             hash vouchers), Pools (Hashpool, pay ehash) and Mints (plain
             Cashu mints); a group with no cards is left out -->
        <template v-for="group in mintGroups" :key="group.key">
          <div
            class="mint-group-header text-overline text-grey-6 q-px-md q-pb-xs"
            :data-testid="`mint-group-${group.key}`"
          >
            {{ $t(`MintSettings.groups.${group.key}`) }}
          </div>
          <div v-for="mint in group.mints" :key="mint.url" class="q-px-md">
            <q-item
              data-testid="mint-card"
              :active="mint.url == activeMintUrl"
              active-class="text-weight-bold text-primary"
              clickable
              @click="onCardClick(mint)"
              class="mint-card q-mb-md cursor-pointer"
              :style="{
                'border-radius': '10px',
                border:
                  mint.url == activeMintUrl
                    ? '1px solid var(--q-primary) !important'
                    : '1px solid rgba(128, 128, 128, 0.2) !important',
                padding: '0px',
                position: 'relative',
              }"
              :loading="mint.url == activatingMintUrl"
            >
              <!-- hourglass spinner if mint is being activated -->
              <transition
                appear
                enter-active-class="animated fadeIn"
                leave-active-class="animated fadeOut"
                name="fade"
              >
                <q-spinner
                  v-if="mint.url == activatingMintUrl"
                  color="white"
                  size="1.3rem"
                  class="mint-loading-spinner"
                />
              </transition>
              <transition
                appear
                enter-active-class="animated fadeIn"
                leave-active-class="animated fadeOut"
                name="fade"
              >
                <div
                  v-if="mint.url != activatingMintUrl && mint.errored"
                  class="error-badge"
                >
                  <q-badge
                    color="red"
                    outline
                    class="q-mr-xs q-mt-sm text-weight-bold"
                  >
                    {{ $t("MintSettings.error_badge") }}
                    <q-icon name="error" class="q-ml-xs" size="xs" />
                  </q-badge>
                </div>
              </transition>

              <!-- Top right more_vert icon -->
              <!-- A 48px button, not a bare 21px icon: near misses used to land
                 on the card, which activates the mint / toggles epochs. -->
              <div class="more-vert-icon">
                <q-btn
                  flat
                  round
                  icon="more_vert"
                  data-testid="mint-details"
                  aria-label="Mint details"
                  color="white"
                  class="more-vert-btn"
                  @click.stop="showMintInfo(mint)"
                  @mousedown.stop
                  @touchstart.stop
                  @keydown.enter.stop
                />
              </div>
              <div class="full-width" style="position: relative">
                <div
                  class="row items-center q-pa-md"
                  style="padding-right: 48px"
                >
                  <div class="col">
                    <div class="row items-center">
                      <MintInfoContainer
                        :iconUrl="getMintIconUrl(mint)"
                        :name="mint.nickname || mint.info?.name"
                        :url="mint.url"
                      />
                    </div>
                  </div>
                </div>

                <div
                  class="row items-center justify-between q-pb-md q-pl-lg q-pr-md"
                >
                  <div class="col-12 col-sm">
                    <!-- Currency units with regular text styling -->
                    <div class="row q-gutter-x-sm">
                      <div
                        v-for="chip in balanceChips(mint)"
                        :key="chip.key"
                        class="currency-unit-badge"
                        :data-testid="`mint-balance-${chip.key}`"
                      >
                        <span class="currency-unit-text">
                          {{ chip.text }}
                        </span>
                        <q-tooltip v-if="chip.tooltip">
                          {{ chip.tooltip }}
                        </q-tooltip>
                      </div>
                      <div
                        v-if="mintHashrate(mint.url) !== null"
                        class="currency-unit-badge"
                        data-testid="mint-hashrate"
                      >
                        <span class="currency-unit-text">
                          <PickaxeIcon
                            :size="14"
                            class="q-mr-xs hashrate-icon"
                          />{{
                            formatHashrate(
                              mintHashrate(mint.url),
                              hashuUnit,
                              $i18n.locale
                            )
                          }}
                        </span>
                        <q-tooltip>
                          {{ $t("MintSettings.hashrate_tooltip") }}
                        </q-tooltip>
                      </div>
                      <div
                        v-if="mintHashprice(mint.url)"
                        class="currency-unit-badge"
                        data-testid="mint-hashprice"
                      >
                        <span class="currency-unit-text">
                          <TagIcon :size="14" class="q-mr-xs hashrate-icon" />{{
                            mintHashprice(mint.url)
                          }}
                        </span>
                        <q-tooltip>
                          {{ $t("MintSettings.price_tooltip") }}
                        </q-tooltip>
                      </div>
                      <div
                        v-if="mintEta(mint).kind === 'eta'"
                        class="currency-unit-badge"
                        data-testid="mint-redeem-eta"
                      >
                        <span class="currency-unit-text">
                          <TimerIcon
                            :size="14"
                            class="q-mr-xs hashrate-icon"
                          />{{ $t("MintSettings.eta_label") }}
                          {{
                            hideBalance
                              ? "****"
                              : formatDuration(mintEta(mint).seconds)
                          }}
                        </span>
                        <q-tooltip>
                          {{ $t("MintSettings.eta_tooltip") }}
                        </q-tooltip>
                      </div>
                    </div>
                  </div>
                  <!-- hashu.me: below the chips on a phone, beside them wider -->
                  <div
                    v-if="messageTargetFor(mint) || canRedeemAt(mint)"
                    class="col-12 col-sm-auto row no-wrap items-center justify-end mint-card-actions"
                  >
                    <q-btn
                      v-if="messageTargetFor(mint)"
                      rounded
                      outline
                      dense
                      no-caps
                      color="primary"
                      class="q-px-sm q-mr-sm"
                      data-testid="mint-message"
                      @click.stop="openMessages(mint)"
                    >
                      <MessageCircleIcon :size="18" class="q-mr-xs" />
                      <span>{{ $t("MintSettings.message.label") }}</span>
                      <q-badge
                        v-if="messageUnread(mint)"
                        floating
                        rounded
                        color="primary"
                        text-color="black"
                        data-testid="mint-message-unread"
                        >{{ messageUnread(mint) }}</q-badge
                      >
                      <q-tooltip>{{
                        $t("MintSettings.message.tooltip")
                      }}</q-tooltip>
                    </q-btn>
                    <q-btn
                      v-if="canRedeemAt(mint)"
                      rounded
                      outline
                      dense
                      no-caps
                      color="primary"
                      class="q-px-sm q-mr-sm"
                      data-testid="mint-redeem"
                      @click.stop="redeemAt(mint)"
                    >
                      <PickaxeIcon :size="18" class="q-mr-xs" />
                      <span>{{ $t("MintSettings.redeem.label") }}</span>
                      <q-tooltip>{{
                        $t("MintSettings.redeem.tooltip")
                      }}</q-tooltip>
                    </q-btn>
                  </div>
                </div>
                <!-- hashu.me: the mint's vouchers by difficulty epoch; a
                   click on the card opens and closes them -->
                <template v-if="hasEpochs(mint)">
                  <div
                    v-if="mint.url === expandedMintUrl"
                    class="q-px-sm q-pb-sm"
                    @click.stop
                  >
                    <HashpoolEpochShares
                      v-if="isHashpool(mint)"
                      :mint-url="mint.url"
                    />
                    <EpochBalances v-else :mint-url="mint.url" embedded />
                  </div>
                  <div class="row justify-center mint-card-expand">
                    <q-icon
                      :name="
                        mint.url === expandedMintUrl
                          ? 'expand_less'
                          : 'expand_more'
                      "
                      size="sm"
                      color="grey-6"
                      data-testid="mint-epochs-toggle"
                    />
                  </div>
                </template>
              </div>
            </q-item>
          </div>
        </template>
      </q-list>
      <!-- hashu.me: private messages (NIP-17) with the mint picked above -->
      <mint-messages-dialog
        v-if="messageMint && messageTargetFor(messageMint)"
        :key="messageMint.url"
        v-model="showMessages"
        :pubkey="messageTargetFor(messageMint).pubkey"
        :npub="messageTargetFor(messageMint).npub"
        :relays="messageTargetFor(messageMint).relays"
        :mint-url="messageMint.url"
        :title="messageMint.nickname || messageMint.info?.name || ''"
      />

      <!-- Mint discovery -->
      <div class="q-px-md q-mb-md row justify-center">
        <q-btn
          color="primary"
          rounded
          @click="$router.push('/discoverMints')"
          style="width: 100%"
        >
          <q-icon name="search" size="20px" class="q-mr-sm" />
          <span>{{ $t("MintSettings.discover_mints_button") }}</span>
        </q-btn>
      </div>
    </div>

    <!-- Add mint section -->
    <div class="q-pt-xs q-px-md" ref="addMintDiv">
      <div class="add-mint-container">
        <div class="section-divider q-mb-md">
          <div class="divider-line"></div>
          <div class="divider-text">
            {{ $t("MintSettings.add.title") }}
          </div>
          <div class="divider-line"></div>
        </div>

        <div
          class="add-mint-description q-mb-lg text-left"
          style="color: rgba(255, 255, 255, 0.7)"
        >
          {{ $t("MintSettings.add.description") }}
        </div>

        <div class="add-mint-inputs">
          <q-input
            rounded
            outlined
            data-testid="add-mint-url"
            v-model="addMintData.url"
            placeholder="https://"
            @keydown.enter.prevent="sanitizeMintUrlAndShowAddDialog"
            ref="mintInput"
            class="q-mb-md mint-input url-input"
          />

          <q-input
            rounded
            outlined
            data-testid="add-mint-nickname"
            v-model="addMintData.nickname"
            :placeholder="$t('MintSettings.add.inputs.nickname.placeholder')"
            @keydown.enter.prevent="sanitizeMintUrlAndShowAddDialog"
            ref="mintNicknameInput"
            class="mint-input"
          />
        </div>

        <div class="add-mint-actions">
          <div class="row justify-between items-center q-mt-xs">
            <q-btn
              flat
              :disable="addMintData.url.length === 0"
              @click="
                addMintData.url.length > 0
                  ? sanitizeMintUrlAndShowAddDialog()
                  : null
              "
              class="text-white"
              :class="{ 'text-grey-7': addMintData.url.length === 0 }"
            >
              <q-icon name="add" size="20px" class="q-mr-sm" />
              <span>{{ $t("MintSettings.add.actions.add_mint.label") }}</span>
            </q-btn>

            <q-btn flat @click="showCamera" class="text-white">
              <q-icon name="qr_code" size="20px" class="q-mr-sm" />
              <span>{{ $t("MintSettings.add.actions.scan.label") }}</span>
            </q-btn>
          </div>
        </div>
      </div>
    </div>

    <!-- hashu.me: a regular Cashu mint (sats or other units), added
         separately from Hashu mines so the two read as different things. -->
    <div class="q-pt-lg q-px-md" ref="addCashuMintDiv">
      <div class="add-mint-container">
        <div class="section-divider q-mb-md">
          <div class="divider-line"></div>
          <div class="divider-text">
            {{ $t("MintSettings.add_cashu.title") }}
          </div>
          <div class="divider-line"></div>
        </div>

        <div
          class="add-mint-description q-mb-lg text-left"
          style="color: rgba(255, 255, 255, 0.7)"
        >
          {{ $t("MintSettings.add_cashu.description") }}
        </div>

        <div class="add-mint-inputs">
          <q-input
            rounded
            outlined
            data-testid="add-cashu-mint-url"
            v-model="cashuMintUrl"
            placeholder="https://"
            @keydown.enter.prevent="addCashuMint"
            class="q-mb-md mint-input url-input"
          />
        </div>

        <div class="add-mint-actions">
          <div class="row justify-between items-center q-mt-xs">
            <q-btn
              flat
              data-testid="add-cashu-mint"
              :disable="cashuMintUrl.length === 0"
              @click="cashuMintUrl.length > 0 ? addCashuMint() : null"
              class="text-white"
              :class="{ 'text-grey-7': cashuMintUrl.length === 0 }"
            >
              <q-icon name="add" size="20px" class="q-mr-sm" />
              <span>{{ $t("MintSettings.add_cashu.actions.add.label") }}</span>
            </q-btn>
          </div>
        </div>
      </div>
    </div>

    <!-- Swap section (hidden on Hashu, see MULTI_MINT_SWAPS_ENABLED) -->

    <div v-if="multiMintSwaps" class="section-divider q-mb-md q-px-md">
      <div class="divider-line"></div>
      <div class="divider-text">
        {{ $t("MintSettings.swap.title") }}
      </div>
      <div class="divider-line"></div>
    </div>
    <div v-if="multiMintSwaps" class="q-px-xs text-left" on-left>
      <q-list padding>
        <q-item>
          <q-item-section>
            <q-item-label overline>
              {{ $t("MintSettings.swap.overline") }}</q-item-label
            >
            <q-item-label caption>
              {{ $t("MintSettings.swap.caption") }}
            </q-item-label>
          </q-item-section>
        </q-item>
        <q-item class="q-pt-sm">
          <q-select
            clearable
            rounded
            outlined
            dense
            color="primary"
            v-model="swapData.fromUrl"
            :options="swapAmountDataOptions()"
            option-value="url"
            option-label="optionLabel"
            :label="$t('MintSettings.swap.inputs.from.label')"
            style="
              min-width: 200px;
              width: 100%;
              font-family: monospace;
              font-size: 0.9em;
            "
            :disable="swapBlocking"
          />
        </q-item>
        <q-item>
          <q-select
            clearable
            rounded
            outlined
            dense
            color="primary"
            v-model="swapData.toUrl"
            :options="swapAmountDataOptions()"
            option-value="url"
            option-label="optionLabel"
            :label="$t('MintSettings.swap.inputs.to.label')"
            style="
              min-width: 200px;
              width: 100%;
              font-family: monospace;
              font-size: 0.9em;
            "
            :disable="swapBlocking"
          />
        </q-item>
        <q-item>
          <q-input
            rounded
            outlined
            dense
            v-model.number="swapData.amount"
            type="number"
            :label="
              $t('MintSettings.swap.inputs.amount.label', {
                ticker: tickerShort,
              })
            "
            style="min-width: 200px"
            @keydown.enter.prevent="extractAndMintAmountSwap(swapAmountData)"
            :disable="
              !swapData.fromUrl ||
              !swapData.toUrl ||
              swapData.fromUrl == swapData.toUrl ||
              swapBlocking
            "
          ></q-input>
          <q-btn
            class="q-ml-sm q-px-md"
            color="primary"
            rounded
            @click="extractAndMintAmountSwap(swapAmountData)"
            :disable="
              !swapData.fromUrl ||
              !swapData.toUrl ||
              !(swapData.amount > 0) ||
              swapData.fromUrl == swapData.toUrl
            "
            :loading="swapBlocking"
          >
            <q-icon size="xs" name="swap_horiz" class="q-pr-xs" />
            {{ $t("MintSettings.swap.actions.swap.label") }}
            <template v-slot:loading>
              <q-spinner size="xs" />
              {{ $t("MintSettings.swap.actions.swap.in_progress") }}
            </template>
          </q-btn>
        </q-item>
      </q-list>
    </div>
  </div>
</template>
<script lang="ts">
import { ref, defineComponent, onMounted, onBeforeUnmount } from "vue";
import { getShortUrl } from "src/js/wallet-helpers";
import { mapActions, mapState, mapWritableState } from "pinia";
import { useMintsStore, MintClass } from "src/stores/mints";
import { useWalletStore } from "src/stores/wallet";
import { useCameraStore } from "src/stores/camera";
import { map } from "underscore";
import { currentDateStr } from "src/js/utils";
import { useSettingsStore } from "src/stores/settings";
import { useNostrStore } from "src/stores/nostr";
import { useP2PKStore } from "src/stores/p2pk";
import { useWorkersStore } from "src/stores/workers";
import { useSwapStore } from "src/stores/swap";
import { MULTI_MINT_SWAPS_ENABLED } from "src/js/hashu";
import { useUiStore } from "src/stores/ui";
import { notifyError, notifyWarning } from "src/js/notify";
import { EventBus } from "../js/eventBus";
import AddMintDialog from "src/components/AddMintDialog.vue";
import { useMintRecommendationsStore } from "src/stores/mintRecommendations";
import MintInfoContainer from "./MintInfoContainer.vue";
import EpochBalances from "src/components/EpochBalances.vue";
import { useEpochsStore } from "src/stores/epochs";
import { useHashpoolStore } from "src/stores/hashpool";
import { isHashpoolMintInfo, isShareUnit } from "src/js/hashpool";
import HashpoolEpochShares from "src/components/HashpoolEpochShares.vue";
import MintMessagesDialog from "src/components/MintMessagesDialog.vue";
import { useMintMessagesStore } from "src/stores/mintMessages";
import { mintMessageTarget } from "src/js/mint-nostr";
import { usePriceStore } from "src/stores/price";
import {
  balanceRedeemEta,
  formatDuration,
  formatHashrate,
} from "src/js/hashu-redeem";
import { UNIT_TIH, formatHashprice } from "src/js/hashu";
import { mintSupportsPaymentMethod } from "src/js/mint-payment-methods";
import { PaymentMethod } from "src/stores/walletTypes";
import {
  MessageCircle as MessageCircleIcon,
  Pickaxe as PickaxeIcon,
  Tag as TagIcon,
  Timer as TimerIcon,
} from "lucide-vue-next";

export default defineComponent({
  name: "MintSettings",
  mixins: [windowMixin],
  components: {
    AddMintDialog,
    MintInfoContainer,
    MintMessagesDialog,
    EpochBalances,
    HashpoolEpochShares,
    MessageCircleIcon,
    PickaxeIcon,
    TagIcon,
    TimerIcon,
  },
  props: {},
  setup() {
    const addMintDiv = ref(null);
    const addCashuMintDiv = ref(null);

    const scrollToAddMintDiv = () => {
      if (addMintDiv.value) {
        // addMintDiv.value.scrollIntoView({ behavior: "smooth" });
        // const top = addMintDiv.value.offsetTop;
        const rect = addMintDiv.value.getBoundingClientRect();
        window.scrollTo({
          top: window.scrollY + rect.top,
          behavior: "smooth",
        });
      }
    };

    // hashu.me: keep each Hashu mint's hashrate fresh while the list shows.
    const priceStore = usePriceStore();
    const mintsStore = useMintsStore();
    const refreshHashrates = () =>
      mintsStore.mints.forEach((m) => priceStore.fetchHashuInfo(m.url));
    let hashrateTimer: ReturnType<typeof setInterval> | undefined;

    const scrollToAddCashuMintDiv = () => {
      if (addCashuMintDiv.value) {
        const rect = addCashuMintDiv.value.getBoundingClientRect();
        window.scrollTo({
          top: window.scrollY + rect.top,
          behavior: "smooth",
        });
      }
    };

    onMounted(() => {
      EventBus.on("scrollToAddMintDiv", scrollToAddMintDiv);
      EventBus.on("scrollToAddCashuMintDiv", scrollToAddCashuMintDiv);
      refreshHashrates();
      hashrateTimer = setInterval(refreshHashrates, 60_000);
    });

    onBeforeUnmount(() => {
      EventBus.off("scrollToAddMintDiv", scrollToAddMintDiv);
      EventBus.off("scrollToAddCashuMintDiv", scrollToAddCashuMintDiv);
      clearInterval(hashrateTimer);
    });
    return {
      addMintDiv,
      addCashuMintDiv,
    };
  },
  data: function () {
    return {
      discoveringMints: false,
      cashuMintUrl: "",
      cashuDialogData: null,
      addingMint: false,
      multiMintSwaps: MULTI_MINT_SWAPS_ENABLED,
      swapData: {
        fromUrl: {
          url: "",
          optionLabel: "",
        },
        toUrl: {
          url: "",
          optionLabel: "",
        },
        amount: undefined,
      },
      activatingMintUrl: "",
      mintInfoCache: new Map(),
      fetchingMintInfo: new Set(),
      // hashu.me: each mint's reliability index (null = not a Hashu mint or
      // offline), loaded once per mint for whom "Message" writes to.
      reliabilityByUrl: {} as Record<string, any>,
      messageMint: null as any,
      // hashu.me: the mint card showing its epoch breakdown ("" = none)
      expandedMintUrl: "",
      showMessages: false,
    };
  },
  computed: {
    ...mapWritableState(useSettingsStore, ["getBitcoinPrice"]),
    ...mapState(useSettingsStore, ["hashuUnit", "moneyUnit"]),
    /** The wallet's mints by kind, in order, without empty kinds. */
    mintGroups(): { key: string; mints: any[] }[] {
      const groups: Record<string, any[]> = { mines: [], pools: [], mints: [] };
      for (const m of this.mints as any[]) {
        if (isHashpoolMintInfo(m.info)) groups.pools.push(m);
        else if (m.keysets?.some((k: any) => k.unit === UNIT_TIH)) {
          groups.mines.push(m);
        } else groups.mints.push(m);
      }
      return (["mines", "pools", "mints"] as const)
        .map((key) => ({ key, mints: groups[key] }))
        .filter((g) => g.mints.length > 0);
    },
    ...mapState(useP2PKStore, ["p2pkKeys"]),
    ...mapState(useMintsStore, [
      "activeMintUrl",
      "activeUnit",
      "mints",
      "activeProofs",
      "addMintBlocking",
    ]),
    ...mapState(useNostrStore, ["pubkey"]),
    ...mapState(useMintRecommendationsStore, ["recommendations"]),
    ...mapState(useWorkersStore, ["invoiceWorkerRunning"]),
    ...mapWritableState(useMintsStore, ["addMintData", "showAddMintDialog"]),
    ...mapState(useUiStore, ["tickerShort", "hideBalance"]),
    ...mapState(useSwapStore, ["swapAmountData"]),
    ...mapState(usePriceStore, ["hashuDelivery", "hashuPrices"]),
    ...mapWritableState(useSwapStore, ["swapBlocking"]),
    discoverList() {
      return this.recommendations.filter((r) => !this.isExistingMint(r.url));
    },
  },
  watch: {
    // The Cashu mint form's dialog data lives only while the dialog is open.
    showAddMintDialog(open) {
      if (!open) this.cashuDialogData = null;
    },
    mints: {
      immediate: true,
      handler(mints) {
        (mints || []).forEach((m) => {
          this.loadReliability(m.url);
          useEpochsStore().refresh(m.url);
          useHashpoolStore().refresh(m.url);
        });
      },
    },
    // if swapBlocking is true and invoiceWorkerRunning changes to false, then swapBlocking should be set to false
    invoiceWorkerRunning: function (val) {
      if (this.swapBlocking && !val) {
        this.swapBlocking = false;
      }
    },
  },
  methods: {
    formatHashrate,
    isShareUnit,
    /**
     * The card's balance chips: units that hold something (a mine with
     * nothing shows its first unit at 0), a mine's Hashpool shares as one
     * total (the epochs are in the card's breakdown). msat shows in the
     * Monetary unit setting, like sat.
     */
    balanceChips(mint) {
      const mc = this.mintClass(mint);
      const chips: {
        key: string;
        text: string;
        tooltip?: string;
      }[] = [];
      let shares = 0;
      const plain: string[] = [];
      for (const unit of mc.units) {
        if (isShareUnit(unit)) shares += mc.unitBalance(unit);
        else plain.push(unit);
      }
      for (const unit of plain) {
        const amount = mc.unitBalance(unit);
        if (amount <= 0) continue;
        chips.push({
          key: unit,
          text: this.formatBalance(amount, unit),
        });
      }
      if (shares > 0) {
        chips.push({
          key: "shares",
          text: this.formatCurrency(shares, "hash_"),
          tooltip: this.$t("MintSettings.shares_tooltip"),
        });
      }
      if (!chips.length && plain.length) {
        chips.push({ key: plain[0], text: this.formatCurrency(0, plain[0]) });
      }
      return chips;
    },
    formatDuration,
    /** A Hashu mint (redeems TiH as hashrate, NUT-05 method "hashrate")
     * where the wallet holds TiH it can spend now. unitBalance leaves out
     * reserved and future-epoch vouchers. */
    canRedeemAt(mint): boolean {
      return (
        mintSupportsPaymentMethod(
          mint,
          PaymentMethod.Hashrate,
          "melt",
          UNIT_TIH
        ) && this.mintClass(mint).unitBalance(UNIT_TIH) > 0
      );
    },
    /** Open "Redeem to pool" on this mint, switching to it (and TiH) first. */
    async redeemAt(mint) {
      if (mint.url !== this.activeMintUrl) {
        await this.activateMintUrlInternal(mint.url);
      }
      if (this.activeMintUrl !== mint.url) return;
      useMintsStore().activeUnit = UNIT_TIH;
      const ui = useUiStore();
      ui.redeemPoolQuote = "";
      ui.showRedeemPoolDialog = true;
    },
    /** Load a mint's reliability index once: a Hashu mint names its DM
     * target there (or none). Other mints answer 404 and fall back to their
     * NUT-06 Nostr contact. */
    async loadReliability(url: string) {
      if (url in this.reliabilityByUrl) return;
      this.reliabilityByUrl[url] = undefined;
      let data = null;
      try {
        const res = await fetch(
          `${url.replace(/\/+$/, "")}/v1/hashu/reliability?limit=1`
        );
        if (res.ok) {
          const json = await res.json();
          if (json?.totals) data = json;
        }
      } catch (e) {
        // Offline or not a Hashu mint: use the Nostr contact.
      }
      this.reliabilityByUrl[url] = data;
    },
    /** Whom "Message" writes to for this mint; null hides the button
     * (also while its reliability index is still loading). */
    messageTargetFor(mint) {
      const r = this.reliabilityByUrl[mint.url];
      if (r === undefined) return null;
      return mintMessageTarget(mint.info, r);
    },
    /** A Hashu mint with difficulty epochs (it serves an epoch index). */
    hasEpochs(mint): boolean {
      return !!useEpochsStore().index(mint.url) || this.isHashpool(mint);
    },
    isHashpool(mint): boolean {
      return isHashpoolMintInfo(mint?.info);
    },
    /** A click on a card makes it the active mint, and opens or closes
     * its epoch breakdown (switching mints opens the new one's). */
    async onCardClick(mint) {
      const wasActive = mint.url === this.activeMintUrl;
      if (!wasActive) await this.activateMintUrlInternal(mint.url);
      if (!this.hasEpochs(mint)) return;
      this.expandedMintUrl =
        wasActive && this.expandedMintUrl === mint.url ? "" : mint.url;
    },
    messageUnread(mint): number {
      const t = this.messageTargetFor(mint);
      return t ? useMintMessagesStore().unread(t.pubkey) : 0;
    },
    openMessages(mint) {
      this.messageMint = mint;
      this.showMessages = false;
      this.$nextTick(() => (this.showMessages = true));
    },
    /** How long redeeming the wallet's whole TiH balance here would take now. */
    mintEta(mint) {
      const d = this.hashuDelivery[mint.url];
      if (!d) return { kind: "empty" };
      return balanceRedeemEta(
        this.mintClass(mint).unitBalance(UNIT_TIH),
        d,
        this.hashuPrices[mint.url]?.minRedeemTih
      );
    },
    /** A Hashu mint's hashprice in the display unit, e.g. "46 sats/THd"; "" if none. */
    mintHashprice(url: string): string {
      const msat = this.hashuPrices[url]?.msatPerPih;
      return msat
        ? formatHashprice(
            msat,
            this.hashuUnit,
            navigator.language,
            usePriceStore().money(url)
          )
        : "";
    },
    /** What a Hashu mint's rigs deliver right now, in H/s; null if it doesn't say. */
    mintHashrate(url: string): number | null {
      const d = this.hashuDelivery[url];
      return d ? d.hashrate_hs : null;
    },
    ...mapActions(useNostrStore, [
      "init",
      "initNdkReadOnly",
      "getUserPubkey",
      "fetchEventsFromUser",
    ]),
    ...mapActions(useMintRecommendationsStore, [
      "discover",
      "startSubscriptions",
    ]),
    ...mapActions(useP2PKStore, ["generateKeypair", "showKeyDetails"]),
    ...mapActions(useMintsStore, [
      "addMint",
      "removeMint",
      "activateMintUrl",
      "updateMint",
      "triggerMintInfoMotdChanged",
      "fetchMintInfo",
    ]),
    ...mapActions(useWalletStore, ["decodeRequest", "mintOnPaid"]),
    ...mapActions(useWorkersStore, ["clearAllWorkers"]),
    ...mapActions(useCameraStore, ["closeCamera", "showCamera"]),
    ...mapActions(useSwapStore, ["mintAmountSwap"]),
    activateMintUrlInternal: async function (mintUrl) {
      this.activatingMintUrl = mintUrl;
      console.log(`Activating mint ${this.activatingMintUrl}`);
      try {
        await this.activateMintUrl(mintUrl, false, true);
      } catch (e) {
        console.log("#### Error activating mint:", e);
      } finally {
        this.activatingMintUrl = "";
      }
    },
    validateMintUrl: function (url) {
      try {
        new URL(url);
        return true;
      } catch (e) {
        return false;
      }
    },
    sanitizeMintUrlAndShowAddDialog: function () {
      // if no protocol is given, add https
      if (!this.addMintData.url.match(/^[a-zA-Z]+:\/\//)) {
        this.addMintData.url = "https://" + this.addMintData.url;
      }
      if (!this.validateMintUrl(this.addMintData.url)) {
        notifyError(
          this.$i18n.t("MintSettings.add.actions.add_mint.error_invalid_url")
        );
        return;
      }
      const urlObj = new URL(this.addMintData.url);
      urlObj.hostname = urlObj.hostname.toLowerCase();
      this.addMintData.url = urlObj.toString();
      this.addMintData.url = this.addMintData.url.replace(/\/$/, "");
      this.showAddMintDialog = true;
    },
    addCashuMint: function () {
      // Its own data for the shared trust dialog, so the Add mine field
      // above stays as it was.
      let url = this.cashuMintUrl.trim();
      if (!url.match(/^[a-zA-Z]+:\/\//)) url = "https://" + url;
      if (!this.validateMintUrl(url)) {
        notifyError(
          this.$i18n.t("MintSettings.add.actions.add_mint.error_invalid_url")
        );
        return;
      }
      const urlObj = new URL(url);
      urlObj.hostname = urlObj.hostname.toLowerCase();
      this.cashuDialogData = {
        url: urlObj.toString().replace(/\/$/, ""),
        nickname: "",
        kind: "cashu",
      };
      this.cashuMintUrl = "";
      this.showAddMintDialog = true;
    },
    addMintInternal: function (mintToAdd, verbose) {
      this.addingMint = true;
      try {
        this.addMint(mintToAdd, verbose);
        if (mintToAdd?.kind !== "cashu")
          this.addMintData = { url: "", nickname: "" };
      } finally {
        this.addingMint = false;
      }
    },
    mintClass(mint) {
      return new MintClass(mint);
    },
    swapAmountDataOptions: function () {
      const options = [];
      for (const [i, m] of Object.entries(this.mints)) {
        const unitStr = "sat";
        const unitBalance = this.mintClass(m).unitBalance(unitStr);
        const balanceStr = useUiStore().formatCurrency(unitBalance, unitStr);
        options.push({
          url: m.url,
          optionLabel:
            (m.nickname || getShortUrl(m.url)) + " (" + balanceStr + ")",
        });
      }
      return options;
    },
    clearSwapData: function () {
      this.swapData.fromUrl = "";
      this.swapData.toUrl = "";
      this.swapData.amount = undefined;
    },
    extractAndMintAmountSwap: async function (swapAmountData) {
      swapAmountData.fromUrl = this.swapData.fromUrl.url;
      swapAmountData.toUrl = this.swapData.toUrl.url;
      swapAmountData.amount = this.swapData.amount;
      await this.mintAmountSwap(swapAmountData);
      this.clearSwapData();
    },
    fetchMintsFromNdk: async function () {
      this.discoveringMints = true;
      try {
        const recs = await this.discover();
        if (!recs || recs.length === 0) {
          this.notifyError(
            this.$i18n.t(
              "MintSettings.discover.actions.discover.error_no_mints"
            )
          );
        } else {
          this.notifySuccess(
            this.$i18n.t("MintSettings.discover.actions.discover.success", {
              length: recs.length,
            })
          );
        }
        this.startSubscriptions();
      } finally {
        this.discoveringMints = false;
      }
    },
    showMintInfo: async function (mint) {
      // Navigate to mint details page with mint URL as query parameter
      this.$router.push({
        path: "/mintdetails",
        query: { mintUrl: mint.url },
      });
    },
    getMintIconUrl: function (mint) {
      if (mint.info) {
        if (mint.info.icon_url) {
          return mint.info.icon_url;
        } else {
          return undefined;
        }
      } else {
        return undefined;
      }
    },
    // Discovery helpers
    isExistingMint(url) {
      return this.mints.some((m) => m.url === url);
    },
    async addDiscoveredMint(url) {
      try {
        await this.addMint({ url }, true);
      } catch (e) {
        console.error(e);
      }
    },
    getMintInfoFromCache(url) {
      return this.mintInfoCache.get(url);
    },
    getMintIconUrlUrl(url) {
      const info = this.getMintInfoFromCache(url);
      return info && info.icon_url ? info.icon_url : null;
    },
    getMintDisplayName(url) {
      const info = this.getMintInfoFromCache(url);
      return info && info.name ? info.name : url.replace(/^https?:\/\//, "");
    },
    isFetchingMintInfo(url) {
      return this.fetchingMintInfo.has(url);
    },
    async fetchMintInfoForUrl(url) {
      try {
        const tempMint = { url, keys: [], keysets: [] };
        const info = await new MintClass(tempMint).api.getInfo();
        this.mintInfoCache.set(url, info);
      } catch (e) {
        this.mintInfoCache.set(url, null);
      } finally {
        this.fetchingMintInfo.delete(url);
      }
    },
    fetchMintInfoForDiscoverList() {
      this.discoverList.forEach((rec) => {
        if (
          !this.mintInfoCache.has(rec.url) &&
          !this.fetchingMintInfo.has(rec.url)
        ) {
          this.fetchingMintInfo.add(rec.url);
          this.fetchMintInfoForUrl(rec.url);
        }
      });
    },
  },
  created: function () {},
});
</script>

<style>
@import "src/css/mintlist.css";
.mint-card-expand {
  margin-top: -12px;
  padding-bottom: 2px;
}
@media (max-width: 599.98px) {
  .mint-card-actions {
    padding-top: 8px;
  }
}
.hashrate-icon {
  vertical-align: -2px;
}

/* Add Mint Section Styles */
.add-mint-container {
  width: 100%;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  margin-bottom: 32px;
}

.add-mint-description {
  font-size: 14px;
  line-height: 24px;
  font-weight: 500;
  text-align: left;
  margin-bottom: 24px;
}

.add-mint-inputs {
  width: 100%;
  display: flex;
  flex-direction: column;
}

.mint-input {
  width: 100%;
  font-family: "Inter", sans-serif;
}

.mint-input .q-field__control {
  height: 54px;
  border-radius: 100px;
}

.mint-input .q-field__native,
.mint-input .q-field__input,
.mint-input .q-placeholder {
  font-family: "Inter", sans-serif;
}

.add-mint-actions {
  width: 100%;
  margin-top: 16px;
}

/* Section Divider */
.section-divider {
  display: flex;
  align-items: center;
  width: 100%;
  margin-bottom: 24px;
}

.divider-line {
  flex: 1;
  height: 1px;
  background-color: #48484a;
}

.divider-text {
  padding: 0 10px;
  font-size: 14px;
  font-weight: 600;
  color: #ffffff;
  text-transform: uppercase;
}

/* More vert icon positioning */
.more-vert-icon {
  position: absolute;
  top: 0;
  right: 0;
  z-index: 10;
}
.more-vert-btn {
  width: 48px;
  height: 48px;
  min-width: 48px;
  min-height: 48px;
  font-size: 0.95rem;
}
</style>
