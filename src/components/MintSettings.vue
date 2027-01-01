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
        <!-- hashu.me: the wallet tabs (one per kind) group cards as Mines (Hashu, sell
             hash vouchers), Pools (pool cards, incl. Hashpool's stratum)
             and Mints (every other Cashu mint, incl. Hashpool's ehash
             mint). Every section shows, even empty, with its own Add. -->
        <template v-for="group in mintGroups" :key="group.key">
          <div
            v-if="!kind"
            class="mint-group-header text-overline text-grey-6 q-px-md q-pb-xs"
            :class="{ 'q-pt-md': group.key !== 'mines' }"
            :data-testid="`mint-group-${group.key}`"
          >
            {{ $t(`MintSettings.groups.${group.key}`) }}
          </div>
          <div
            v-if="
              !group.mints.length &&
              !(group.key === 'pools' && poolAccountCount)
            "
            class="text-caption text-grey-6 q-px-md q-pb-sm"
            :data-testid="`mint-group-empty-${group.key}`"
          >
            {{ $t(`MintSettings.groups.empty.${group.key}`) }}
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
                <CardMenu
                  testid="mint-details"
                  label="Mint details"
                  :details="{
                    path: '/mintdetails',
                    query: { mintUrl: mint.url },
                  }"
                  :settings="settingsRoute(mint)"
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
                      >
                        <!-- hashu.me: Message follows the mine's domain -->
                        <template #after-domain>
                          <q-btn
                            v-if="messageTargetFor(mint)"
                            flat
                            round
                            dense
                            color="primary"
                            class="q-ml-sm mint-message-btn"
                            size="sm"
                            style="margin-top: -8px; margin-bottom: -8px"
                            :aria-label="$t('MintSettings.message.label')"
                            data-testid="mint-message"
                            @click.stop="openMessages(mint)"
                            @mousedown.stop
                            @touchstart.stop
                          >
                            <MessageCircleIcon :size="20" />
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
                        </template>
                      </MintInfoContainer>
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
                          <q-icon
                            v-if="chip.icon"
                            :name="chip.icon"
                            size="14px"
                            class="q-mr-xs hashrate-icon"
                          />{{ chip.text }}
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
                          />{{ mintHashrateText(mint.url) }}
                        </span>
                        <q-tooltip>
                          {{ $t("MintSettings.hashrate_tooltip") }}
                          <template
                            v-if="availableHashrate(hashuDelivery[mint.url])"
                          >
                            {{ $t("MintSettings.hashrate_available_tooltip") }}
                          </template>
                        </q-tooltip>
                      </div>
                      <!-- The efficiency the mine states for its rigs -->
                      <div
                        v-if="mintEfficiency(mint.url)"
                        class="currency-unit-badge"
                        data-testid="mint-efficiency"
                      >
                        <span class="currency-unit-text">
                          <GaugeIcon
                            :size="14"
                            class="q-mr-xs hashrate-icon"
                          />{{ mintEfficiency(mint.url) }}
                        </span>
                        <!-- Assumed (no stated figure): tap says so -->
                        <q-menu
                          v-if="mineJPerTh(mint.url) === null"
                          anchor="bottom middle"
                          self="top middle"
                          max-width="260px"
                        >
                          <div
                            class="q-pa-md text-body2"
                            data-testid="mint-efficiency-assumed"
                          >
                            {{ $t("MintSettings.efficiency_assumed") }}
                            <a
                              href="#"
                              class="text-primary"
                              data-testid="mint-efficiency-units"
                              v-close-popup
                              @click.prevent="$router.push('/settings/units')"
                              >{{ $t("MintSettings.efficiency_units") }}</a
                            >
                          </div>
                        </q-menu>
                        <q-tooltip v-else>
                          {{ $t("MintSettings.efficiency_tooltip") }}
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
                          {{
                            mintPriceTiered(mint.url)
                              ? $t("MintSettings.price_tiered_tooltip")
                              : $t("MintSettings.price_tooltip")
                          }}
                        </q-tooltip>
                      </div>
                      <!-- With energy units: hashprice ÷ efficiency, per kWh -->
                      <div
                        v-if="mintHashcost(mint.url)"
                        class="currency-unit-badge"
                        data-testid="mint-hashcost"
                      >
                        <span class="currency-unit-text">
                          <ReceiptIcon
                            :size="14"
                            class="q-mr-xs hashrate-icon"
                          />{{ mintHashcost(mint.url) }}
                        </span>
                        <q-tooltip>
                          {{ $t("MintSettings.hashcost_tooltip") }}
                        </q-tooltip>
                      </div>
                      <div
                        v-if="mintOnion(mint.url)"
                        class="currency-unit-badge"
                        data-testid="mint-onion"
                      >
                        <span class="currency-unit-text">
                          <RouteIcon
                            :size="14"
                            class="q-mr-xs hashrate-icon"
                          />{{ $t("MintSettings.onion_chip") }}
                        </span>
                        <q-tooltip>
                          {{ $t("MintSettings.onion_tooltip") }}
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
                    v-if="canRedeemAt(mint) || canAutoMine(mint)"
                    class="col-12 col-sm-auto row no-wrap items-center justify-end mint-card-actions"
                  >
                    <!-- Auto mine sits at the left; the buttons stay right -->
                    <div
                      v-if="canAutoMine(mint)"
                      class="q-mr-auto q-pr-sm"
                      @click.stop
                      @mousedown.stop
                      @touchstart.stop
                    >
                      <q-toggle
                        :model-value="autoMineOn(mint.url)"
                        dense
                        size="sm"
                        color="primary"
                        :label="$t('MintSettings.auto_mine.label')"
                        left-label
                        class="text-caption auto-mine-toggle"
                        data-testid="mint-auto-mine"
                        @update:model-value="setAutoMine(mint.url, $event)"
                      />
                      <q-tooltip>{{
                        $t("MintSettings.auto_mine.tooltip")
                      }}</q-tooltip>
                    </div>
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
                <!-- hashu.me: the mine's open redemptions (live share bars
                   from real shares; a tap opens the Redeem to pool sheet)
                   show whether or not the card is open, as on pool cards,
                   so Auto mine is never invisible -->
                <div
                  v-if="activeAt(mint).length"
                  class="q-px-sm q-pb-sm"
                  data-testid="mint-active-redemptions"
                  @click.stop
                >
                  <ActiveRedemptions
                    :entries="activeAt(mint)"
                    dense
                    omit="mine"
                  />
                </div>
                <!-- hashu.me: the mine's vouchers by difficulty epoch; a
                   click on the card opens and closes them -->
                <template v-if="expandable(mint)">
                  <div
                    v-if="mint.url === expandedMintUrl"
                    class="q-px-sm q-pb-sm"
                    @click.stop
                  >
                    <!-- A Hashpool mine's unconverted ehash is on its
                         stratum's card under Pools: here only sats -->
                    <EpochBalances
                      v-if="hasEpochs(mint)"
                      :mint-url="mint.url"
                      embedded
                    />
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
          <!-- hashu.me: pool cards (OCEAN, public-pool, Braiins) and the
               TiH sent to each pool, after the Hashpool mines -->
          <PoolAccountsSection v-if="group.key === 'pools'" />
          <!-- This section's Add form, opened by its Add button -->
          <div
            v-if="addingKind === group.key"
            class="q-px-md q-pb-sm"
            :ref="(el) => setAddFormRef(group.key, el)"
          >
            <div class="add-mint-container">
              <div
                class="add-mint-description q-mb-md text-left"
                style="color: rgba(255, 255, 255, 0.7)"
              >
                {{
                  group.key === "pools" && poolAddKind !== "hashpool"
                    ? $t("PoolAccounts.add.description")
                    : $t(`MintSettings.add_account.${group.key}.description`)
                }}
              </div>
              <!-- A list, so every pool fits on a phone -->
              <q-select
                v-if="group.key === 'pools'"
                v-model="poolAddKind"
                rounded
                outlined
                dense
                emit-value
                map-options
                class="q-mb-md mint-input"
                data-testid="pool-add-kind"
                :label="$t('MintSettings.add_account.pools.pick')"
                :options="poolAddOptions"
              />
              <!-- Hashpool: added by its mint's URL. The mint (ehash)
                   shows under Mints, its stratum's card here. Custom: any
                   pool by its stratum URL, or another pool's mint. -->
              <template v-if="group.key === 'pools' && byUrlPoolKind">
                <q-input
                  rounded
                  outlined
                  autofocus
                  data-testid="add-pool-url"
                  v-model="otherMintUrl"
                  :placeholder="
                    poolAddKind === 'custom' ? 'stratum+tcp://' : 'https://'
                  "
                  @keydown.enter.prevent="addPoolByUrl"
                  class="mint-input url-input"
                />
                <div
                  class="text-caption text-grey-6 q-mt-xs"
                  data-testid="add-pool-url-hint"
                >
                  {{ $t(`MintSettings.add_account.pools.${poolAddKind}_hint`) }}
                </div>
                <div class="row justify-between items-center q-mt-xs">
                  <q-btn
                    flat
                    no-caps
                    data-testid="add-pool"
                    :disable="otherMintUrl.length === 0"
                    @click="otherMintUrl.length > 0 ? addPoolByUrl() : null"
                    class="text-white"
                    :class="{ 'text-grey-7': otherMintUrl.length === 0 }"
                  >
                    <q-icon name="add" size="20px" class="q-mr-sm" />
                    <span>{{ $t("MintSettings.add_account.pools.add") }}</span>
                  </q-btn>
                  <q-btn
                    flat
                    no-caps
                    class="text-grey-6"
                    data-testid="add-account-cancel"
                    @click="addingKind = ''"
                  >
                    {{ $t("global.actions.cancel.label") }}
                  </q-btn>
                </div>
              </template>
              <template v-else-if="group.key === 'pools'">
                <PoolAddForm :provider="poolAddKind" @added="addingKind = ''" />
                <div class="row justify-end">
                  <q-btn
                    flat
                    no-caps
                    class="text-grey-6"
                    data-testid="add-account-cancel"
                    @click="addingKind = ''"
                  >
                    {{ $t("global.actions.cancel.label") }}
                  </q-btn>
                </div>
              </template>
              <template v-else>
                <template v-if="group.key === 'mines'">
                  <q-input
                    rounded
                    outlined
                    autofocus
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
                    :placeholder="
                      $t('MintSettings.add.inputs.nickname.placeholder')
                    "
                    @keydown.enter.prevent="sanitizeMintUrlAndShowAddDialog"
                    ref="mintNicknameInput"
                    class="mint-input"
                  />
                </template>
                <q-input
                  v-else
                  rounded
                  outlined
                  autofocus
                  :data-testid="
                    group.key === 'pools'
                      ? 'add-pool-url'
                      : 'add-cashu-mint-url'
                  "
                  v-model="otherMintUrl"
                  placeholder="https://"
                  @keydown.enter.prevent="addOtherMint(group.key)"
                  class="mint-input url-input"
                />
                <div class="row justify-between items-center q-mt-xs">
                  <q-btn
                    v-if="group.key === 'mines'"
                    flat
                    no-caps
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
                    <span>{{ $t("MintSettings.add_account.mines.add") }}</span>
                  </q-btn>
                  <q-btn
                    v-else
                    flat
                    no-caps
                    :data-testid="
                      group.key === 'pools' ? 'add-pool' : 'add-cashu-mint'
                    "
                    :disable="otherMintUrl.length === 0"
                    @click="
                      otherMintUrl.length > 0 ? addOtherMint(group.key) : null
                    "
                    class="text-white"
                    :class="{ 'text-grey-7': otherMintUrl.length === 0 }"
                  >
                    <q-icon name="add" size="20px" class="q-mr-sm" />
                    <span>{{
                      $t(`MintSettings.add_account.${group.key}.add`)
                    }}</span>
                  </q-btn>
                  <div>
                    <q-btn
                      v-if="group.key === 'mines'"
                      flat
                      no-caps
                      @click="showCamera"
                      class="text-white"
                    >
                      <q-icon name="qr_code" size="20px" class="q-mr-sm" />
                      <span>{{
                        $t("MintSettings.add.actions.scan.label")
                      }}</span>
                    </q-btn>
                    <q-btn
                      flat
                      no-caps
                      class="text-grey-6"
                      data-testid="add-account-cancel"
                      @click="addingKind = ''"
                    >
                      {{ $t("global.actions.cancel.label") }}
                    </q-btn>
                  </div>
                </div>
              </template>
            </div>
          </div>
          <!-- This section's Add and Discover buttons -->
          <div
            v-else
            class="row no-wrap q-px-md q-pb-sm q-gutter-x-sm"
            :data-testid="`mint-group-actions-${group.key}`"
          >
            <q-btn
              flat
              dense
              no-caps
              color="primary"
              icon="add"
              :label="$t(`MintSettings.add_account.${group.key}.add`)"
              :data-testid="`add-account-${group.key}`"
              @click="openAddForm(group.key)"
            />
            <!-- Pools are pool cards, not mints: nothing to discover -->
            <q-btn
              v-if="group.key !== 'pools'"
              flat
              dense
              no-caps
              color="primary"
              icon="search"
              :label="$t(`MintSettings.add_account.${group.key}.discover`)"
              :data-testid="`discover-account-${group.key}`"
              @click="
                $router.push({
                  path: '/discoverMints',
                  query: { kind: group.key },
                })
              "
            />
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
import { activeOnion } from "src/js/mine-routes";
import {
  ref,
  defineComponent,
  onMounted,
  onBeforeUnmount,
  type PropType,
} from "vue";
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
import { formatEpochDate } from "src/js/hashu-epochs";
import { useHashpoolStore } from "src/stores/hashpool";
import { isHashpoolMintInfo, isShareUnit } from "src/js/hashpool";
import CardMenu from "src/components/CardMenu.vue";
import { mintSettingsRoute } from "src/js/card-settings";
import {
  ACCOUNT_KINDS,
  mintAccountKind,
  type AccountKind,
} from "src/js/account-kind";
import PoolAccountsSection from "src/components/PoolAccountsSection.vue";
import PoolAddForm from "src/components/PoolAddForm.vue";
import ActiveRedemptions from "src/components/ActiveRedemptions.vue";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import {
  HASHPOOL_MINT_URL,
  HASHPOOL_NAME,
  POOL_PROVIDERS,
  poolName,
} from "src/js/pool-accounts";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";
import MintMessagesDialog from "src/components/MintMessagesDialog.vue";
import { useMintMessagesStore } from "src/stores/mintMessages";
import { mintMessageTarget } from "src/js/mint-nostr";
import { usePriceStore } from "src/stores/price";
import {
  balanceRedeemEta,
  formatDuration,
  formatHashrate,
  redemptionEntries,
  type RedemptionEntry,
} from "src/js/hashu-redeem";

/** A mine URL compared without trailing slashes or case. */
const sameMintUrl = (u: string) => (u ?? "").replace(/\/+$/, "").toLowerCase();
import {
  UNIT_TIH,
  atEfficiency,
  assumedEnergyJPerTh,
  ASSUMED_MARK,
  formatHashcost,
  formatHashprice,
  isEnergyDisplayUnit,
  availableHashrate,
  tierRange,
} from "src/js/hashu";
import { isSatUnit as isSatOrMsat, toMsat } from "src/js/sat-units";
import { knownMintLogo } from "src/js/pool-logos";
import { mintSupportsPaymentMethod } from "src/js/mint-payment-methods";
import { canAutoMine, useAutoMineStore } from "src/stores/autoMine";
import { PaymentMethod } from "src/stores/walletTypes";
import {
  MessageCircle as MessageCircleIcon,
  Pickaxe as PickaxeIcon,
  Tag as TagIcon,
  Route as RouteIcon,
  Timer as TimerIcon,
  Gauge as GaugeIcon,
  Receipt as ReceiptIcon,
} from "lucide-vue-next";
import { formatEfficiency } from "src/js/energy";

export default defineComponent({
  name: "MintSettings",
  mixins: [windowMixin],
  components: {
    ActiveRedemptions,
    CardMenu,
    AddMintDialog,
    MintInfoContainer,
    MintMessagesDialog,
    EpochBalances,
    PoolAccountsSection,
    PoolAddForm,
    MessageCircleIcon,
    PickaxeIcon,
    GaugeIcon,
    ReceiptIcon,
    TagIcon,
    RouteIcon,
    TimerIcon,
  },
  props: {
    /** hashu.me: one kind of account (its wallet tab); empty shows all. */
    kind: { type: String as PropType<AccountKind | "">, default: "" },
  },
  setup() {
    // hashu.me: each Accounts section's Add form, by kind, to scroll to.
    const addFormRefs: Record<string, any> = {};
    const setAddFormRef = (kind: string, el: any) => {
      if (el) addFormRefs[kind] = el;
      else delete addFormRefs[kind];
    };
    const scrollToAddForm = (kind: string) => {
      const el = addFormRefs[kind];
      if (!el) return;
      const rect = el.getBoundingClientRect();
      window.scrollTo({ top: window.scrollY + rect.top, behavior: "smooth" });
    };

    // hashu.me: keep each Hashu mint's hashrate fresh while the list shows.
    const priceStore = usePriceStore();
    const mintsStore = useMintsStore();
    const refreshHashrates = () =>
      mintsStore.mints.forEach((m) => priceStore.fetchHashuInfo(m.url));
    let hashrateTimer: ReturnType<typeof setInterval> | undefined;

    onMounted(() => {
      refreshHashrates();
      hashrateTimer = setInterval(refreshHashrates, 60_000);
    });

    onBeforeUnmount(() => {
      clearInterval(hashrateTimer);
    });
    return { setAddFormRef, scrollToAddForm };
  },
  data: function () {
    return {
      discoveringMints: false,
      // hashu.me: the Accounts section whose Add form is open ("" = none)
      addingKind: "" as "" | AccountKind,
      // the URL typed in the Pools or Mints Add form
      otherMintUrl: "",
      // hashu.me: what the Pools Add form adds: a Hashpool mine by URL, or
      // a pool card (ocean, public-pool, braiins)
      poolAddKind: "hashpool" as string,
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
    ...mapState(useSettingsStore, [
      "hashuUnit",
      "hashuRateUnit",
      "hashuAutoScaleSpeed",
      "moneyUnit",
    ]),
    /** The wallet's mints by kind, in order, empty kinds included. */
    mintGroups(): { key: AccountKind; mints: any[] }[] {
      const groups: Record<AccountKind, any[]> = {
        mines: [],
        pools: [],
        mints: [],
      };
      for (const m of this.mints as any[]) groups[mintAccountKind(m)].push(m);
      return ACCOUNT_KINDS.filter((key) => !this.kind || key === this.kind).map(
        (key) => ({ key, mints: groups[key] })
      );
    },
    ...mapState(useP2PKStore, ["p2pkKeys"]),
    /** Pool cards under Pools: added by the user, and added by the
     * wallet for pools its redemptions sent hashes to. */
    poolAccountCount(): number {
      const store = usePoolAccountsStore();
      return store.accounts.length + store.autoCards.length;
    },
    redemptions(): RedemptionEntry[] {
      return redemptionEntries(
        (useWalletStore().invoiceHistory as any[]) ?? []
      );
    },
    poolAddOptions(): { label: string; value: string }[] {
      return [
        { label: HASHPOOL_NAME, value: "hashpool" },
        ...POOL_PROVIDERS.map((p) => ({ label: poolName(p), value: p })),
        {
          label: this.$t("MintSettings.add_account.pools.custom"),
          value: "custom",
        },
      ];
    },
    /** The Pools Add form takes a URL (Hashpool, Custom), not an account. */
    byUrlPoolKind(): boolean {
      return this.poolAddKind === "hashpool" || this.poolAddKind === "custom";
    },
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
    ...mapState(usePriceStore, [
      "hashuDelivery",
      "hashuPrices",
      "hashuEfficiency",
    ]),
    ...mapWritableState(useSwapStore, ["swapBlocking"]),
    discoverList() {
      return this.recommendations.filter((r) => !this.isExistingMint(r.url));
    },
  },
  watch: {
    // Hashpool's field starts on its hosted mint; Custom starts empty.
    poolAddKind(kind) {
      if (kind === "hashpool") this.otherMintUrl = HASHPOOL_MINT_URL;
      else if (kind === "custom" && this.otherMintUrl === HASHPOOL_MINT_URL)
        this.otherMintUrl = "";
    },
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
    /** hashu.me: the wallet reaches this mine over its .onion right now. */
    mintOnion(url: string) {
      return !!activeOnion(url);
    },
    formatHashrate,
    isShareUnit,
    /**
     * The card's balance chips: units that hold something (a mine with
     * nothing shows its first unit at 0). A Hashpool mine's ehash is left
     * out: it is pending pay, shown on its stratum's pool card. msat shows
     * in the Monetary unit setting, like sat.
     */
    balanceChips(mint) {
      // Energy units convert at this mine's own stated efficiency.
      return atEfficiency(this.mineJPerTh(mint.url), () =>
        this.balanceChipsHere(mint)
      );
    },
    /** J/TH a mine states for its rigs now; null if none. */
    mineJPerTh(url: string): number | null {
      return this.hashuEfficiency[url]?.jPerTh ?? null;
    },
    /** The J/TH a mine states for its rigs, per TiH or TH and in J or
     * Wh as the hash unit goes; the assumed one marked "*" when it
     * states none; "" with neither. */
    mintEfficiency(url: string): string {
      const stated = this.mineJPerTh(url);
      // None stated: the assumed figure (Settings > Units), marked "*".
      const j = stated ?? assumedEnergyJPerTh();
      if (j === null) return "";
      return (
        formatEfficiency(
          j,
          useSettingsStore().hashuDisplayUnit,
          this.$i18n.locale
        ) + (stated === null ? ASSUMED_MARK : "")
      );
    },
    availableHashrate,
    /** A mine's hashrate in the speed unit (power at its own J/TH). */
    mintHashrateText(url: string): string {
      const fmt = (hs: number) =>
        atEfficiency(this.mineJPerTh(url), () =>
          formatHashrate(
            hs,
            this.hashuRateUnit,
            this.$i18n.locale,
            this.hashuAutoScaleSpeed
          )
        );
      const rate = fmt(this.mintHashrate(url) ?? 0);
      const avail = availableHashrate(this.hashuDelivery[url]);
      return avail == null
        ? rate
        : this.$t("MintSettings.hashrate_available", {
            rate,
            available: fmt(avail),
          });
    },
    balanceChipsHere(mint) {
      const mc = this.mintClass(mint);
      const chips: {
        key: string;
        text: string;
        tooltip?: string;
        icon?: string;
      }[] = [];
      // A Hashpool mine's ehash shows on its stratum's pool card.
      const plain = (mc.units as string[]).filter((u) => !isShareUnit(u));
      // sat and msat are one balance, in msat (exact) when both hold some.
      const sats = plain.filter((u) => isSatOrMsat(u) && mc.unitBalance(u) > 0);
      for (const unit of plain) {
        const amount = mc.unitBalance(unit);
        if (amount <= 0) continue;
        if (sats.length > 1 && isSatOrMsat(unit)) {
          if (unit !== sats[0]) continue;
          const msat = sats.reduce(
            (sum, u) => sum + toMsat(mc.unitBalance(u), u),
            0
          );
          chips.push({ key: unit, text: this.formatBalance(msat, "msat") });
          continue;
        }
        chips.push({
          key: unit,
          text: this.formatBalance(amount, unit),
        });
      }
      if (!chips.length && plain.length) {
        chips.push({ key: plain[0], text: this.formatCurrency(0, plain[0]) });
      }
      // Vouchers dated to an epoch that hasn't started: held, but not
      // spendable yet, so outside the balance above. One chip per epoch.
      for (const row of useEpochsStore().balances(mint.url)) {
        if (row.status !== "future" || !(row.amount > 0)) continue;
        chips.push({
          key: `future-${row.epoch}`,
          text: this.formatBalance(row.amount, UNIT_TIH),
          icon: "schedule",
          tooltip: this.$t("MintSettings.future_epoch_tooltip", {
            epoch: row.epoch,
            date: formatEpochDate(row.at),
          }) as string,
        });
      }
      return chips;
    },
    formatDuration,
    /** A Hashu mint (redeems TiH as hashrate, NUT-05 method "hashrate")
     * where the wallet holds TiH it can spend now. unitBalance leaves out
     * reserved and future-epoch vouchers. */
    canAutoMine(mint): boolean {
      return canAutoMine(mint);
    },
    autoMineOn(url: string): boolean {
      return useAutoMineStore().isOn(url);
    },
    async setAutoMine(url: string, on: boolean) {
      await useAutoMineStore().setOn(url, on);
    },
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
    /** The card's settings page (expired epochs, Hashpool's auto-convert),
     * or null when the mint has nothing to set. */
    settingsRoute(mint) {
      return mintSettingsRoute(mint.url, {
        epochs: this.hasEpochs(mint),
        hashpool: isHashpoolMintInfo(mint.info),
      });
    },
    /** A Hashu mint with difficulty epochs (it serves an epoch index). */
    hasEpochs(mint): boolean {
      return !!useEpochsStore().index(mint.url);
    },
    /** This mine's open redemptions, newest first. */
    activeAt(mint): RedemptionEntry[] {
      const url = sameMintUrl(mint.url);
      return this.redemptions.filter(
        (e) => e.active && sameMintUrl(e.mint) === url
      );
    },
    /** The card opens to show epochs (open redemptions always show). */
    expandable(mint): boolean {
      return this.hasEpochs(mint);
    },
    /** A click on a card makes it the active mint, and opens or closes
     * its epoch breakdown (switching mints opens the new one's). */
    async onCardClick(mint) {
      const wasActive = mint.url === this.activeMintUrl;
      if (!wasActive) await this.activateMintUrlInternal(mint.url);
      if (!this.expandable(mint)) return;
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
      const p = this.hashuPrices[url];
      if (!p?.msatPerPih) return "";
      // Priced by size: the cheapest tier, "from ...".
      const range = tierRange(p.tiers);
      const text = atEfficiency(this.mineJPerTh(url), () =>
        formatHashprice(
          range ? range.min : p.msatPerPih,
          this.hashuUnit,
          navigator.language,
          usePriceStore().money(url)
        )
      );
      return range ? this.$t("MintSettings.price_from", { price: text }) : text;
    },
    /** Whether a Hashu mint prices by purchase size. */
    mintPriceTiered(url: string): boolean {
      return !!tierRange(this.hashuPrices[url]?.tiers);
    },
    /** With an energy hash unit chosen: the mine's hashcost (hashprice ÷
     * its stated efficiency), "78 sats/kWh"; "" otherwise. */
    mintHashcost(url: string): string {
      if (!isEnergyDisplayUnit(useSettingsStore().hashuDisplayUnit)) return "";
      const msat = this.hashuPrices[url]?.msatPerPih;
      if (!msat) return "";
      return atEfficiency(this.mineJPerTh(url), () =>
        formatHashcost(msat, this.$i18n.locale)
      );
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
    /** Opens one Accounts section's Add form and scrolls to it. */
    openAddForm: function (kind: AccountKind) {
      this.addingKind = kind;
      // Pools opens on Hashpool, its hosted mint filled in (editable).
      this.otherMintUrl =
        kind === "pools" && this.poolAddKind === "hashpool"
          ? HASHPOOL_MINT_URL
          : "";
      this.$nextTick(() => this.scrollToAddForm(kind));
    },
    openMinesForm: function () {
      this.openAddForm("mines");
    },
    openMintsForm: function () {
      this.openAddForm("mints");
    },
    /** A pool or plain mint, through the shared trust dialog with its own
     * data, so the Add mine fields stay as they were. */
    addOtherMint: function (kind: AccountKind) {
      let url = this.otherMintUrl.trim();
      if (!url.match(/^[a-zA-Z]+:\/\//)) url = "https://" + url;
      if (!this.validateMintUrl(url)) {
        notifyError(
          this.$i18n.t("MintSettings.add.actions.add_mint.error_invalid_url")
        );
        return;
      }
      const urlObj = new URL(url);
      urlObj.hostname = urlObj.hostname.toLowerCase();
      const clean = urlObj.toString().replace(/\/$/, "");
      // A pool mint the wallet already has: show its stratum's card again
      // if it was hidden, instead of adding the mint twice.
      if (
        kind === "pools" &&
        (this.mints as any[]).some((m) => m.url === clean)
      ) {
        this.showPoolCardOf(clean);
        this.otherMintUrl = "";
        this.addingKind = "";
        return;
      }
      this.cashuDialogData = {
        url: clean,
        nickname: "",
        kind: kind === "pools" ? "pool" : "cashu",
      };
      this.otherMintUrl = "";
      this.showAddMintDialog = true;
    },
    /** Pools Add by URL: a stratum URL adds a card for that pool; any
     * other URL is a pool's mint (Hashpool or another ehash pool). */
    addPoolByUrl() {
      const url = this.otherMintUrl.trim();
      if (/^stratum/i.test(url)) {
        if (usePoolAccountsStore().addCustomPool(url) === "invalid") {
          notifyError(
            this.$i18n.t("MintSettings.add_account.pools.invalid_stratum")
          );
          return;
        }
        this.otherMintUrl = "";
        this.addingKind = "";
        return;
      }
      this.addOtherMint("pools");
    },
    /** Unhides the pool card of a pool mint's stratum. */
    showPoolCardOf(mintUrl: string) {
      const host = useHashpoolMinerStore().minerSettings(mintUrl).stratumHost;
      usePoolAccountsStore().unhideAuto(`host:${host}`);
    },
    addMintInternal: function (mintToAdd, verbose) {
      this.addingMint = true;
      try {
        this.addMint(mintToAdd, verbose);
        if (mintToAdd?.kind === "pool") this.showPoolCardOf(mintToAdd.url);
        if (mintToAdd?.kind !== "cashu" && mintToAdd?.kind !== "pool")
          this.addMintData = { url: "", nickname: "" };
        this.addingKind = "";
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
    getMintIconUrl: function (mint) {
      // hashu.me: a known mine's bundled logo (Hashpool) when its info has
      // no icon.
      return mint.info?.icon_url || knownMintLogo(mint.url) || undefined;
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
  // hashu.me: the no-mine banner's buttons open the Mines or Mints Add form.
  mounted: function () {
    EventBus.on("scrollToAddMintDiv", this.openMinesForm);
    EventBus.on("scrollToAddCashuMintDiv", this.openMintsForm);
  },
  beforeUnmount: function () {
    EventBus.off("scrollToAddMintDiv", this.openMinesForm);
    EventBus.off("scrollToAddCashuMintDiv", this.openMintsForm);
  },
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
