<template>
  <div class="bg-dark text-white q-pa-md flex flex-center">
    <div class="mint-details-page-content">
      <EditMintDialog
        :mint="mintToEdit"
        :showEditMintDialog="showEditMintDialog"
        @update:showEditMintDialog="showEditMintDialog = $event"
      />
      <RemoveMintDialog
        :mintToRemove="mintToRemove"
        :showRemoveMintDialog="showRemoveMintDialog"
        @update:showRemoveMintDialog="showRemoveMintDialog = $event"
        @remove="removeMint"
      />

      <div class="mint-content-container q-px-md">
        <!-- Mint Header Profile Name Section -->
        <div class="mint-header-container q-mb-lg">
          <div class="mint-header q-pa-md">
            <!-- Mint Profile Name Section -->
            <q-avatar size="56px" class="mint-profile-icon q-mb-sm">
              <img
                v-if="mintData.info?.icon_url"
                :src="mintData.info.icon_url"
                alt="Mine Profile"
              />
              <building-icon v-else size="36" />
            </q-avatar>
            <div class="mint-name q-mb-xs">
              {{ mintDomain(mintData.url) }}
            </div>
            <!-- Self-reported (NUT-06), so it follows the domain. -->
            <div
              v-if="
                mintData.info?.name &&
                mintData.info.name !== mintDomain(mintData.url)
              "
              class="text-grey-6 q-mb-xs"
            >
              {{ mintData.info.name }}
            </div>

            <!-- hashu.me: connected over the mine's .onion right now -->
            <q-chip
              v-if="mintOnionState === 'active'"
              dense
              size="sm"
              color="grey-9"
              text-color="white"
              class="q-mt-xs"
              data-test="mine-onion-chip"
            >
              <route-icon size="14" class="q-mr-xs" />
              {{ $t("MintSettings.onion_chip") }}
            </q-chip>

            <!-- QR Code Icon -->
            <div class="top-icons">
              <qr-code-icon
                size="24"
                class="qr-icon cursor-pointer text-white"
                @click="showQrCode = !showQrCode"
              />
            </div>

            <!-- QR Code Section (toggleable) -->
            <div class="qr-code-container">
              <transition appear name="smooth-slide">
                <div
                  v-if="showQrCode"
                  class="qr-code-section q-my-md"
                  key="qr-code"
                >
                  <vue-qrcode
                    :value="mintData.url"
                    :options="{ width: 300 }"
                    class="rounded-borders"
                  />
                </div>
              </transition>
            </div>
          </div>

          <div class="mint-descriptions q-mt-lg">
            <!-- MOTD Component -->
            <transition
              appear
              enter-active-class="animated pulse"
              name="smooth-slide"
            >
              <mint-motd-message
                v-if="mintData.info?.motd && !mintData.motdDismissed"
                :message="mintData.info.motd"
                :mint-url="mintData.url"
                :dismissed="mintData.motdDismissed"
                @dismiss="motdDismissed = true"
              />
            </transition>

            <div class="mint-description" v-if="mintData.info?.description">
              {{ mintData.info.description }}
            </div>
            <div
              class="mint-description-long q-mt-md"
              v-if="mintData.info?.description_long"
            >
              {{ mintData.info.description_long }}
            </div>
          </div>
          <transition name="smooth-slide">
            <MintMotdMessage
              v-if="mintData.info?.motd && mintData.motdDismissed"
              :message="mintData.info.motd"
              :mintUrl="mintData.url"
              :dismissed="mintData.motdDismissed"
              @dismiss="dismissMotd"
            />
          </transition>
        </div>

        <!-- Section Divider -->
        <div
          class="section-divider q-mb-md"
          v-if="mintData.info?.contact?.length > 0"
        >
          <div class="divider-line"></div>
          <div class="divider-text">
            {{ $t("MintDetailsDialog.contact.title") }}
          </div>
          <div class="divider-line"></div>
        </div>

        <!-- Contact Info Section -->
        <div class="contact-section q-mb-lg">
          <template
            v-for="contactInfo in mintData.info?.contact"
            :key="contactInfo.method + contactInfo.info"
          >
            <div
              class="contact-item q-mb-md"
              :class="{
                'cursor-pointer': isNostrProfileRow(contactInfo),
              }"
              :data-testid="
                isNostrProfileRow(contactInfo) ? 'mint-nostr-row' : undefined
              "
              @click="
                isNostrProfileRow(contactInfo) &&
                  (showNostrProfile = !showNostrProfile)
              "
            >
              <div class="contact-icon-container">
                <mail-icon
                  v-if="contactInfo.method === 'email'"
                  size="20"
                  color="#9E9E9E"
                  class="contact-icon"
                />
                <img
                  v-else-if="contactInfo.method === 'nostr'"
                  src="nostr-icon.svg"
                  class="contact-icon"
                  alt=""
                />
                <img
                  v-else-if="contactInfo.method === 'twitter'"
                  src="/x-logo.svg"
                  class="contact-icon"
                  alt=""
                />
                <img
                  v-else-if="contactInfo.method === 'telegram'"
                  src="/telegram-icon.svg"
                  class="contact-icon"
                  alt=""
                />
                <div v-else class="contact-text q-ml-xs">
                  {{ contactInfo.method }}
                </div>
              </div>
              <div class="contact-text">{{ contactInfo.info }}</div>
              <div
                v-if="isNostrProfileRow(contactInfo) && messageTarget"
                class="message-icon-wrap q-mr-sm cursor-pointer"
                data-testid="mint-message-open"
                @click.stop="showMessages = true"
              >
                <message-circle-icon size="20" color="#9E9E9E" />
                <q-badge
                  v-if="messageUnread"
                  floating
                  rounded
                  color="primary"
                  text-color="black"
                  :label="messageUnread"
                />
                <q-tooltip>{{
                  $t("MintDetailsDialog.contact.nostr.message")
                }}</q-tooltip>
              </div>
              <copy-icon
                @click.stop="copyText(contactInfo.info)"
                size="20"
                color="#9E9E9E"
                class="copy-icon cursor-pointer"
              />
              <chevron-down-icon
                v-if="isNostrProfileRow(contactInfo)"
                size="20"
                color="#9E9E9E"
                class="expand-icon q-ml-sm"
                :class="{ 'expand-icon--open': showNostrProfile }"
              />
            </div>
            <transition
              v-if="isNostrProfileRow(contactInfo)"
              appear
              name="smooth-slide"
            >
              <mint-nostr-profile
                v-if="showNostrProfile"
                :pubkey="mintNostr.pubkey"
                :npub="mintNostr.npub"
                :relays="mintNostrRelays"
                class="q-mb-md"
                :can-message="!!messageTarget"
                @message="showMessages = true"
              />
            </transition>
          </template>
          <mint-messages-dialog
            v-if="messageTarget"
            v-model="showMessages"
            :pubkey="messageTarget.pubkey"
            :npub="messageTarget.npub"
            :relays="messageTarget.relays"
            :mint-url="mintData.url"
            :title="mintData.nickname || mintData.info?.name || ''"
          />
        </div>

        <!-- Section Divider -->
        <div class="section-divider q-mb-md">
          <div class="divider-line"></div>
          <div class="divider-text">
            {{ $t("MintDetailsDialog.details.title") }}
          </div>
          <div class="divider-line"></div>
        </div>

        <!-- Mint Details Section -->
        <div class="mint-details-section q-mb-lg">
          <!-- URL -->
          <div class="detail-item q-mb-md">
            <div class="detail-label">
              <link-icon size="20" color="#9E9E9E" class="detail-icon" />
              <div class="detail-name">
                {{ $t("MintDetailsDialog.details.url.label") }}
              </div>
            </div>
            <div
              class="detail-value items-center"
              @click="copyText(mintData.url)"
            >
              {{ mintData.url }}
            </div>
          </div>

          <!-- Reviews (moved here from the mint card) -->
          <div
            class="detail-item q-mb-md"
            v-if="!excludedFromReviews"
            data-testid="mint-reviews"
          >
            <div class="detail-label">
              <q-icon
                name="star_outline"
                size="20px"
                color="grey-6"
                class="detail-icon"
              />
              <div class="detail-name">
                {{ $t("MintDetailsDialog.details.reviews.label") }}
              </div>
            </div>
            <div class="detail-value" @click="openReviews">
              <template v-if="recommendation?.averageRating != null">
                ⭐ {{ recommendation.averageRating.toFixed(1) }} ·
                {{
                  $t(
                    "MintDetailsDialog.details.reviews.count",
                    { count: recommendation.reviewsCount },
                    recommendation.reviewsCount
                  )
                }}
              </template>
              <template v-else>
                {{ $t("MintSettings.no_reviews_yet") }}
              </template>
            </div>
          </div>

          <!-- Nuts -->
          <div class="detail-item q-mb-md" v-if="mintData.info?.nuts">
            <div class="detail-label">
              <nut-icon size="20" color="#9E9E9E" class="detail-icon" />
              <div class="detail-name">
                {{ $t("MintDetailsDialog.details.nuts.label") }}
              </div>
            </div>
            <div
              class="detail-value"
              v-if="!showAllNuts"
              @click="showAllNuts = true"
            >
              {{ $t("MintDetailsDialog.details.nuts.actions.show.label") }}
            </div>
            <div class="detail-value" v-else @click="showAllNuts = false">
              {{ $t("MintDetailsDialog.details.nuts.actions.hide.label") }}
            </div>
          </div>

          <!-- Expanded Nuts Section (when showAllNuts is true) -->
          <div
            class="nuts-expanded-section"
            v-if="showAllNuts && mintData.info?.nuts"
          >
            <div class="nuts-grid">
              <div
                v-for="(nutName, nutNumber) in visibleNuts"
                :key="nutNumber"
                class="nut-pill"
              >
                <div class="nut-content">
                  <span class="nut-number">{{ nutNumber }}:</span> {{ nutName }}
                </div>
              </div>
            </div>
          </div>

          <!-- Currency (if available) -->
          <div class="detail-item q-mb-md" v-if="mintData.info?.currencies">
            <div class="detail-label">
              <currency-icon size="20" color="#9E9E9E" class="detail-icon" />
              <div class="detail-name">
                {{ $t("MintDetailsDialog.details.currency.label") }}
              </div>
            </div>
            <div class="detail-value">{{ mintData.info.currencies }}</div>
          </div>

          <!-- Currency Units (if available) -->
          <div
            class="detail-item q-mb-md"
            v-if="mintUnits && mintUnits.length > 0"
          >
            <div class="detail-label">
              <banknote-icon size="20" color="#9E9E9E" class="detail-icon" />
              <div class="detail-name">
                {{
                  $t(
                    "MintDetailsDialog.details.currencies.label",
                    mintUnits.length
                  )
                }}
              </div>
            </div>
            <div class="detail-value">
              {{ mintUnits.map(unitName).join(", ") }}
            </div>
          </div>

          <!-- hashu.me: hashrate the mint's rigs deliver right now -->
          <div
            class="detail-item q-mb-md"
            v-if="mintDelivery"
            data-testid="mint-details-hashrate"
          >
            <div class="detail-label">
              <pickaxe-icon size="20" color="#9E9E9E" class="detail-icon" />
              <div class="detail-name">
                {{ $t("MintDetailsDialog.details.hashrate.label") }}
              </div>
            </div>
            <div class="detail-value text-right">
              {{ mintHashrateText }}
              <div
                class="text-caption text-grey-6"
                v-if="mintDelivery.open_redemptions != null"
              >
                {{
                  mintDelivery.open_redemptions > 0
                    ? $t(
                        "MintDetailsDialog.details.hashrate.redeeming",
                        { count: mintDelivery.open_redemptions },
                        mintDelivery.open_redemptions
                      )
                    : $t("MintDetailsDialog.details.hashrate.idle")
                }}
              </div>
            </div>
          </div>

          <!-- hashu.me: power the rigs draw, at their stated efficiency -->
          <div
            class="detail-item q-mb-md"
            v-if="mintPowerText"
            data-testid="mint-details-power"
          >
            <div class="detail-label">
              <plug-icon size="20" color="#9E9E9E" class="detail-icon" />
              <div class="detail-name">
                {{ $t("MintDetailsDialog.details.power.label") }}
              </div>
            </div>
            <div class="detail-value text-right">
              {{ mintPowerText }}
              <div class="text-caption text-grey-6">
                {{
                  $t(
                    `MintDetailsDialog.details.power.${efficiencyCaptionKey}`,
                    {
                      efficiency: mintEfficiencyText,
                    }
                  )
                }}
              </div>
            </div>
          </div>

          <!-- hashu.me: the mint's price, in sats per THd like miners quote it -->
          <div
            class="detail-item q-mb-md"
            v-if="mintMsatPerPih > 0"
            data-testid="mint-details-price"
          >
            <div class="detail-label">
              <tag-icon size="20" color="#9E9E9E" class="detail-icon" />
              <div class="detail-name">
                {{ $t("MintDetailsDialog.details.price.label") }}
              </div>
            </div>
            <div
              v-if="mintPriceTiers.length > 1"
              class="detail-value text-right"
              data-testid="mint-details-price-tiers"
            >
              <div v-for="(t, i) in mintPriceTiers" :key="i">
                <span class="text-grey-6">{{ tierLabel(i) }}</span>
                {{
                  formatHashprice(
                    t.msatPerPih,
                    tierUnit,
                    $i18n.locale,
                    mintMoney,
                    false
                  )
                }}
              </div>
            </div>
            <div v-else class="detail-value text-right">
              {{
                formatHashprice(
                  mintMsatPerPih,
                  settings.hashuUnit,
                  $i18n.locale,
                  mintMoney
                )
              }}
              <div class="text-caption text-grey-6">
                {{
                  $t("MintDetailsDialog.details.price.caption", {
                    msat: mintMsatPerPih.toLocaleString($i18n.locale),
                  })
                }}
              </div>
            </div>
          </div>

          <!-- hashu.me: hashprice ÷ the rigs' stated efficiency, per kWh -->
          <div
            class="detail-item q-mb-md"
            v-if="mintHashcost"
            data-testid="mint-details-hashcost"
          >
            <div class="detail-label">
              <receipt-icon size="20" color="#9E9E9E" class="detail-icon" />
              <div class="detail-name">
                {{ $t("MintDetailsDialog.details.hashcost.label") }}
              </div>
            </div>
            <div class="detail-value text-right">
              {{ mintHashcost }}
              <div class="text-caption text-grey-6">
                {{
                  $t(
                    `MintDetailsDialog.details.hashcost.${efficiencyCaptionKey}`,
                    {
                      efficiency: mintEfficiencyText,
                    }
                  )
                }}
              </div>
            </div>
          </div>

          <!-- hashu.me: time to redeem the wallet's balance here -->
          <div
            class="detail-item q-mb-md"
            v-if="mintDelivery && mintEta.kind !== 'empty'"
            data-testid="mint-details-eta"
          >
            <div class="detail-label">
              <timer-icon size="20" color="#9E9E9E" class="detail-icon" />
              <div class="detail-name">
                {{ $t("MintDetailsDialog.details.eta.label") }}
              </div>
            </div>
            <div class="detail-value text-right">
              <template v-if="mintEta.kind === 'eta'">
                {{ hideBalance ? "****" : formatDuration(mintEta.seconds) }}
                <div class="text-caption text-grey-6">
                  {{
                    $t("MintDetailsDialog.details.eta.caption", {
                      amount: formatCurrency(tihBalance, "tih"),
                    })
                  }}
                </div>
              </template>
              <template v-else-if="mintEta.kind === 'below_min'">
                {{
                  $t("MintDetailsDialog.details.eta.below_min", {
                    min: formatCurrency(mintEta.minTih, "tih"),
                  })
                }}
              </template>
              <template v-else>
                {{ $t("MintDetailsDialog.details.eta.no_hashrate") }}
              </template>
            </div>
          </div>

          <!-- hashu.me: the mine's .onion route (Tor) -->
          <div class="detail-item q-mb-md" v-if="mintOnion">
            <div class="detail-label">
              <route-icon size="20" color="#9E9E9E" class="detail-icon" />
              <div class="detail-name">
                {{ $t("MintDetailsDialog.details.tor.label") }}
              </div>
            </div>
            <div class="detail-value text-right tor-value" data-test="mine-tor">
              {{ $t(`MintDetailsDialog.details.tor.${mintOnionState}.value`) }}
              <div class="text-caption text-grey-6">
                {{
                  $t(
                    `MintDetailsDialog.details.tor.${mintOnionState}.caption`,
                    {
                      onion: shortOnion,
                    }
                  )
                }}
              </div>
            </div>
          </div>

          <!-- Version -->
          <div class="detail-item" v-if="mintData.info?.version">
            <div class="detail-label">
              <info-icon size="20" color="#9E9E9E" class="detail-icon" />
              <div class="detail-name">
                {{ $t("MintDetailsDialog.details.version.label") }}
              </div>
            </div>
            <div class="detail-value">{{ mintData.info.version }}</div>
          </div>
        </div>

        <!-- hashu.me: a Hashu mint's record of delivered work, in place of
             the Cashu auditor (which tests Lightning mint/melt swaps) -->
        <template v-if="isHashuMint">
          <div class="section-divider q-mb-md">
            <div class="divider-line"></div>
            <div class="divider-text">
              {{ $t("MintDetailsDialog.reliability.title") }}
            </div>
            <div class="divider-line"></div>
          </div>
          <div class="detail-section" data-testid="mint-reliability">
            <div
              class="detail-item q-mb-md"
              v-if="mintDelivery && mintDelivery.queue_tih != null"
            >
              <div class="detail-label">
                <hourglass-icon size="20" color="#9E9E9E" class="detail-icon" />
                <div class="detail-name">
                  {{ $t("MintDetailsDialog.reliability.owed.label") }}
                </div>
              </div>
              <div class="detail-value text-right">
                {{ formatCurrency(mintDelivery.queue_tih, "tih") }}
                <div class="text-caption text-grey-6">
                  {{
                    $t(
                      "MintDetailsDialog.reliability.owed.caption",
                      { count: mintDelivery.open_redemptions },
                      mintDelivery.open_redemptions
                    )
                  }}
                </div>
              </div>
            </div>
            <div class="detail-item q-mb-md" data-testid="mint-record">
              <div class="detail-label">
                <shield-check-icon
                  size="20"
                  color="#9E9E9E"
                  class="detail-icon"
                />
                <div class="detail-name">
                  {{ $t("MintDetailsDialog.reliability.record.label") }}
                </div>
              </div>
              <div class="detail-value text-right">
                <template v-if="!reliability">
                  {{ $t("MintDetailsDialog.reliability.record.none") }}
                </template>
                <template v-else-if="reliability.totals.hours_published === 0">
                  {{ $t("MintDetailsDialog.reliability.record.first_hour") }}
                </template>
                <template v-else>
                  {{
                    $t("MintDetailsDialog.reliability.record.hours", {
                      published: reliability.totals.hours_published,
                      expected: Math.max(
                        reliability.totals.hours_since_first,
                        reliability.totals.hours_published
                      ),
                    })
                  }}
                  <div
                    class="text-caption text-grey-6"
                    v-if="reliability.totals.since"
                  >
                    {{
                      $t("MintDetailsDialog.reliability.record.since", {
                        date: formatDate(reliability.totals.since),
                      })
                    }}
                  </div>
                </template>
                <div class="text-caption" v-if="reliability">
                  <a
                    :href="reliabilityPageUrl"
                    target="_blank"
                    rel="noopener"
                    class="text-primary"
                    data-testid="mint-record-check"
                    >{{ $t("MintDetailsDialog.reliability.record.check") }}</a
                  >
                </div>
              </div>
            </div>
            <div
              class="detail-item q-mb-md"
              v-if="reliability && reliability.totals.hours_published > 0"
              data-testid="mint-record-work"
            >
              <div class="detail-label">
                <pickaxe-icon size="20" color="#9E9E9E" class="detail-icon" />
                <div class="detail-name">
                  {{ $t("MintDetailsDialog.reliability.work.label") }}
                </div>
              </div>
              <div class="detail-value text-right">
                {{ formatCurrency(reliability.totals.work_tih, "tih") }}
                <div class="text-caption text-grey-6">
                  {{
                    $t(
                      "MintDetailsDialog.reliability.work.redemptions",
                      { count: reliability.totals.redemptions_completed },
                      reliability.totals.redemptions_completed
                    )
                  }}
                </div>
                <div class="text-caption text-grey-6">
                  {{
                    $t(
                      "MintDetailsDialog.reliability.work.blocks",
                      { count: reliability.totals.blocks },
                      reliability.totals.blocks
                    )
                  }}
                </div>
              </div>
            </div>
            <div
              class="text-caption text-grey-6 q-px-sm q-mb-lg"
              v-if="!reliability"
            >
              {{ $t("MintDetailsDialog.reliability.record.explain") }}
            </div>
          </div>
        </template>

        <!-- Section Divider for Audit Info -->
        <div
          v-if="settings.auditorEnabled && !isHashuMint"
          class="section-divider q-mb-md"
        >
          <div class="divider-line"></div>
          <div class="divider-text">AUDIT INFO</div>
          <div class="divider-line"></div>
        </div>

        <!-- Mint Audit Info Section -->
        <MintAuditInfo
          v-if="settings.auditorEnabled && mintData.url && !isHashuMint"
          :mintUrl="mintData.url"
          @close="() => {}"
        />

        <!-- Section Divider -->
        <div class="section-divider q-mb-md">
          <div class="divider-line"></div>
          <div class="divider-text">
            {{ $t("MintDetailsDialog.actions.title") }}
          </div>
          <div class="divider-line"></div>
        </div>

        <!-- Action Buttons -->
        <div class="action-buttons-section">
          <div class="action-buttons-container">
            <div
              class="action-button cursor-pointer"
              @click="openEditMintDialog"
            >
              <pencil-icon size="20" color="#9E9E9E" class="action-icon" />
              <div class="action-label">
                {{ $t("MintDetailsDialog.actions.edit.label") }}
              </div>
            </div>

            <div
              class="action-button cursor-pointer"
              @click="copyText(mintData.url)"
            >
              <copy-icon size="20" color="#9E9E9E" class="action-icon" />
              <div class="action-label">
                {{ $t("MintDetailsDialog.actions.copy_mint_url.label") }}
              </div>
            </div>

            <div
              class="action-button cursor-pointer"
              @click="openCreateReviewDialog"
            >
              <q-icon name="rate_review" size="20px" class="action-icon" />
              <div class="action-label">Review Mine</div>
            </div>

            <div
              class="action-button delete-button cursor-pointer"
              @click="openRemoveMintDialog"
            >
              <trash-icon size="20" color="#FF453A" class="action-icon" />
              <div class="action-label">
                {{ $t("MintDetailsDialog.actions.delete.label") }}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { mintDomain } from "src/js/wallet-helpers";
import { defineComponent } from "vue";
import { mapActions, mapState, mapWritableState } from "pinia";
import VueQrcode from "@chenfengyuan/vue-qrcode";
import { useMintsStore, MintClass } from "src/stores/mints";
import { useSettingsStore } from "src/stores/settings";
import EditMintDialog from "src/components/EditMintDialog.vue";
import RemoveMintDialog from "src/components/RemoveMintDialog.vue";
import MintMotdMessage from "src/components/MintMotdMessage.vue";
import MintAuditInfo from "src/components/MintAuditInfo.vue";
import {
  QrCode as QrCodeIcon,
  Link as LinkIcon,
  Nut as NutIcon,
  DollarSign as CurrencyIcon,
  Info as InfoIcon,
  Mail as MailIcon,
  Copy as CopyIcon,
  Pencil as PencilIcon,
  Trash as TrashIcon,
  Building as BuildingIcon,
  Banknote as BanknoteIcon,
  Pickaxe as PickaxeIcon,
  Timer as TimerIcon,
  Tag as TagIcon,
  Plug as PlugIcon,
  Receipt as ReceiptIcon,
  Hourglass as HourglassIcon,
  ShieldCheck as ShieldCheckIcon,
  ChevronDown as ChevronDownIcon,
  MessageCircle as MessageCircleIcon,
  Route as RouteIcon,
} from "lucide-vue-next";
import { activeOnion, onionUrls } from "src/js/mine-routes";
import MintNostrProfile from "src/components/MintNostrProfile.vue";
import MintMessagesDialog from "src/components/MintMessagesDialog.vue";
import { useMintMessagesStore } from "src/stores/mintMessages";
import { mintMessageTarget, parseMintNostrContact } from "src/js/mint-nostr";
import { usePriceStore } from "src/stores/price";
import { useUiStore } from "src/stores/ui";
import { useMintRecommendationsStore } from "src/stores/mintRecommendations";

// Mints that get no reviews row (local and test mints).
const EXCLUDED_FROM_REVIEWS = ["http://localhost*", "https://*cashu.space"];
import {
  balanceRedeemEta,
  formatDuration,
  formatHashrate,
  isPowerUnit,
} from "src/js/hashu-redeem";
import {
  UNIT_TIH,
  atEfficiency,
  assumedEnergyJPerTh,
  ASSUMED_MARK,
  formatHashcost,
  formatHashprice,
  formatTih,
  hashpriceUnit,
  unitName,
  availableHashrate,
  type DisplayUnit,
  type PriceTier,
} from "src/js/hashu";
import { formatJPerTh } from "src/js/energy";

export default defineComponent({
  name: "MintDetailsPage",
  mixins: [windowMixin],
  components: {
    VueQrcode,
    MintNostrProfile,
    MintMessagesDialog,
    MessageCircleIcon,
    RouteIcon,
    ChevronDownIcon,
    QrCodeIcon,
    LinkIcon,
    NutIcon,
    CurrencyIcon,
    InfoIcon,
    MailIcon,
    CopyIcon,
    PencilIcon,
    TrashIcon,
    BuildingIcon,
    BanknoteIcon,
    PickaxeIcon,
    TimerIcon,
    TagIcon,
    PlugIcon,
    ReceiptIcon,
    HourglassIcon,
    ShieldCheckIcon,
    EditMintDialog,
    RemoveMintDialog,
    MintMotdMessage,
    MintAuditInfo,
  },
  data: function () {
    return {
      contactIcons: {
        email: "mail",
      },
      contactMethods: {
        twitter: "X",
        nostr: "Nostr",
      },
      showQrCode: false,
      showNostrProfile: false,
      showMessages: false,
      showAllNuts: false,
      nutNames: {
        7: "Token state check",
        8: "Overpaid Lightning fees",
        9: "Signature restore",
        10: "Spending conditions",
        11: "Pay-To-Pubkey (P2PK)",
        12: "DLEQ proofs",
        13: "Deterministic secrets",
        14: "Hashed Timelock Contracts",
        15: "Partial multi-path payments",
        16: "Animated QR codes",
        17: "WebSocket subscriptions",
        18: "Payment requests",
        19: "Cached Responses",
        20: "Signature on purchase quote",
        21: "Clear authentication",
        22: "Blind authentication",
      },
      motdDismissed: false,
      // hashu.me: the mint's published reliability record, or null
      reliability: null,
      settings: useSettingsStore(),
      mintData: {},
      mintToEdit: {},
      mintToRemove: {},
    };
  },
  computed: {
    /** hashu.me: the .onion this mine lists in its info, if any. */
    mintOnion() {
      return onionUrls(this.mintData?.info)[0] ?? "";
    },
    /** in use / listed but not reachable here / turned off in Settings. */
    mintOnionState() {
      if (!this.settings.mineOnionRoutes) return "off";
      return activeOnion(this.mintData?.url ?? "") ? "active" : "clearnet";
    },
    shortOnion() {
      const onion = activeOnion(this.mintData?.url ?? "") || this.mintOnion;
      const host = onion.replace(/^https?:\/\//, "").replace(/\.onion.*$/, "");
      return `${host.slice(0, 8)}…${host.slice(-6)}.onion`;
    },
    // hashu.me: the mint's Nostr key from its NUT-06 contact, if any
    mintNostr() {
      const c = (this.mintData?.info?.contact || []).find(
        (c) => c.method === "nostr"
      );
      return c ? parseMintNostrContact(c.info) : null;
    },
    // hashu.me: whom "Message" writes to (NIP-17). A Hashu mint names it
    // in its reliability index: the operator mint's own key, or a supplier's
    // own npub (null = it takes no messages, e.g. a supplier without one).
    // Any other mint: its Nostr contact.
    messageTarget() {
      return mintMessageTarget(this.mintData?.info, this.reliability);
    },
    messageUnread() {
      return this.messageTarget
        ? useMintMessagesStore().unread(this.messageTarget.pubkey)
        : 0;
    },
    mintNostrRelays() {
      const announced = this.reliability?.announcement?.relays;
      return [
        ...(this.mintNostr?.relays || []),
        ...(Array.isArray(announced) ? announced : []),
      ];
    },
    ...mapWritableState(useMintsStore, [
      "showEditMintDialog",
      "showRemoveMintDialog",
    ]),
    filteredNutNames() {
      // Only include nuts 7 and above
      const filteredNuts = {};
      Object.keys(this.nutNames).forEach((nutNumber) => {
        if (parseInt(nutNumber) >= 7) {
          filteredNuts[nutNumber] = this.nutNames[nutNumber];
        }
      });
      return filteredNuts;
    },
    visibleNuts() {
      // Return only the nuts that are both in our filtered list and supported by the mint
      const result = {};
      if (this.mintData && this.mintData.info && this.mintData.info.nuts) {
        Object.keys(this.filteredNutNames).forEach((nutNumber) => {
          if (this.mintData.info.nuts[nutNumber]) {
            result[nutNumber] = this.filteredNutNames[nutNumber];
          }
        });
      }
      return result;
    },
    ...mapState(usePriceStore, [
      "hashuDelivery",
      "hashuEfficiency",
      "hashuPrices",
    ]),
    ...mapState(useUiStore, ["hideBalance"]),
    ...mapState(useMintRecommendationsStore, ["recommendations"]),
    recommendation() {
      return (this.recommendations as any[]).find(
        (r) => r.url === this.mintData?.url
      );
    },
    /** Local and test mints have no reviews worth showing. */
    excludedFromReviews(): boolean {
      const url = this.mintData?.url || "";
      return EXCLUDED_FROM_REVIEWS.some((pattern) =>
        new RegExp("^" + pattern.replace(/\*/g, ".*") + "$").test(url)
      );
    },
    tihBalance() {
      return this.mintData?.url
        ? new MintClass(this.mintData).unitBalance(UNIT_TIH)
        : 0;
    },
    mintEta() {
      if (!this.mintDelivery) return { kind: "empty" };
      return balanceRedeemEta(
        this.tihBalance,
        this.mintDelivery,
        this.hashuPrices[this.mintData.url]?.minRedeemTih
      );
    },
    /** A Hashu mint answers /checkout/api/info with a price or delivery. */
    reliabilityPageUrl() {
      return `${(this.mintData?.url || "").replace(/\/+$/, "")}/reliability/`;
    },
    isHashuMint() {
      return !!this.mintDelivery || this.mintMsatPerPih > 0;
    },
    /** Monetary unit with rates for this mint's price (USD via its USDT price). */
    mintMoney() {
      return usePriceStore().money(this.mintData?.url);
    },
    /** The mine's price by purchase size ([] or one tier: one price). */
    mintPriceTiers(): PriceTier[] {
      const url = this.mintData?.url;
      return (url && this.hashuPrices[url]?.tiers) || [];
    },
    /** One unit for every tier row: the one the cheapest tier reads in. */
    tierUnit(): DisplayUnit {
      const min = Math.min(...this.mintPriceTiers.map((t) => t.msatPerPih));
      return hashpriceUnit(min, this.settings.hashuUnit, this.mintMoney);
    },
    mintMsatPerPih() {
      return this.mintData?.url
        ? this.hashuPrices[this.mintData.url]?.msatPerPih || 0
        : 0;
    },
    /** J/TH this mine states for its rigs; null if none. */
    mintStatedJPerTh(): number | null {
      const url = this.mintData?.url;
      return (url && this.hashuEfficiency[url]?.jPerTh) || null;
    },
    /** True when this mine states none and the assumed J/TH stands in. */
    mintEfficiencyAssumed(): boolean {
      return this.mintStatedJPerTh === null && !!assumedEnergyJPerTh();
    },
    /** Stated J/TH, else the assumed one (Settings > Units); null. */
    mintJPerTh(): number | null {
      return this.mintStatedJPerTh ?? assumedEnergyJPerTh();
    },
    mintEfficiencyText(): string {
      return this.mintJPerTh
        ? formatJPerTh(this.mintJPerTh, this.$i18n.locale) +
            (this.mintEfficiencyAssumed ? ASSUMED_MARK : "")
        : "";
    },
    /** "power" or "hashcost" row caption: stated or assumed. */
    efficiencyCaptionKey(): string {
      return this.mintEfficiencyAssumed ? "caption_assumed" : "caption";
    },
    /** Hashrate in hashes: a power speed unit reads in base 10 (TH/s)
     * here, since power has its own row. */
    mintHashrateText(): string {
      if (!this.mintDelivery) return "";
      const unit = this.settings.hashuRateUnit;
      const power = isPowerUnit(unit);
      const fmt = (hs: number) =>
        atEfficiency(this.mintStatedJPerTh, () =>
          formatHashrate(
            hs,
            power ? "TH/s" : unit,
            this.$i18n.locale,
            power || this.settings.hashuAutoScaleSpeed
          )
        );
      const rate = fmt(this.mintDelivery.hashrate_hs);
      const avail = availableHashrate(this.mintDelivery);
      return avail == null
        ? rate
        : this.$t("MintSettings.hashrate_available", {
            rate,
            available: fmt(avail),
          });
    },
    /** Power the rigs draw now, at the stated J/TH; "" with none stated. */
    mintPowerText(): string {
      if (!this.mintDelivery || !this.mintJPerTh) return "";
      return atEfficiency(this.mintStatedJPerTh, () =>
        formatHashrate(
          this.mintDelivery.hashrate_hs,
          "W",
          this.$i18n.locale,
          true
        )
      );
    },
    /** Hashprice ÷ stated efficiency, "78 sats/kWh"; "" with none stated. */
    mintHashcost(): string {
      return atEfficiency(this.mintStatedJPerTh, () =>
        formatHashcost(this.mintMsatPerPih, this.$i18n.locale)
      );
    },
    mintDelivery() {
      return this.mintData?.url ? this.hashuDelivery[this.mintData.url] : null;
    },
    mintUnits() {
      // No mint yet (the page is redirecting away): no units.
      if (this.mintData?.keysets) {
        const mintClassInstance = new MintClass(this.mintData);
        return mintClassInstance.units;
      }
      return [];
    },
  },
  methods: {
    mintDomain,
    isNostrProfileRow(contactInfo) {
      return (
        contactInfo.method === "nostr" &&
        !!this.mintNostr &&
        parseMintNostrContact(contactInfo.info)?.pubkey ===
          this.mintNostr.pubkey
      );
    },
    formatHashrate,
    formatDuration,
    formatHashprice,
    unitName,
    /** "Up to 64 PiH" / "Above 16,384 PiH" for price tier `i`. */
    tierLabel(i: number): string {
      const t = this.mintPriceTiers;
      const fmt = (tih: number) =>
        formatTih(tih, this.$i18n.locale, this.settings.hashuUnit);
      const up = t[i].upToTih;
      if (up != null)
        return this.$t("MintDetailsDialog.details.price.up_to", {
          amount: fmt(up),
        });
      return this.$t("MintDetailsDialog.details.price.above", {
        amount: fmt(t[i - 1]?.upToTih ?? 0),
      });
    },
    ...mapActions(usePriceStore, ["fetchHashuInfo"]),
    /**
     * Load the mint's hourly reliability record (asherp/hashu#109). A 404
     * means the mint predates it; keep "Not published yet".
     */
    async fetchReliability(url) {
      try {
        const base = url.replace(/\/+$/, "");
        const res = await fetch(`${base}/v1/hashu/reliability?limit=24`);
        if (!res.ok) return;
        const data = await res.json();
        if (data?.totals) this.reliability = data;
      } catch (e) {
        // Offline or not a Hashu mint: leave the record unpublished.
      }
    },
    formatDate(unixSeconds) {
      return new Date(unixSeconds * 1000).toLocaleDateString(
        this.$i18n.locale,
        { year: "numeric", month: "short", day: "numeric" }
      );
    },
    ...mapActions(useMintsStore, [
      "removeMint",
      "fetchMintInfo",
      "triggerMintInfoMotdChanged",
    ]),
    shortenText: function (text, maxLength) {
      if (text.length > maxLength) {
        return text.substring(0, maxLength) + "...";
      }
      return text;
    },
    copyText(text) {
      navigator.clipboard.writeText(text);
      this.$q.notify({
        message: this.$i18n.t("global.copy_to_clipboard.success"),
        color: "positive",
        position: "top",
        timeout: 1000,
      });
    },
    openEditMintDialog() {
      this.mintToEdit = Object.assign({}, this.mintData);
      this.showEditMintDialog = true;
    },
    openRemoveMintDialog() {
      this.mintToRemove = Object.assign({}, this.mintData);
      this.showRemoveMintDialog = true;
    },
    openReviews() {
      this.$router.push({
        path: "/mintratings",
        query: { mintUrl: this.mintData.url, allowCreateReview: "true" },
      });
    },
    openCreateReviewDialog() {
      // Navigate to create review page
      this.$router.push({
        path: "/createreview",
        query: {
          mintUrl: this.mintData.url,
        },
      });
    },
    dismissMotd() {
      // Handle MOTD dismissal
      this.motdDismissed = true;
    },
    async refreshMintInfo() {
      try {
        console.log("Refreshing mint info for:", this.mintData.url);
        const newMintInfo = await this.fetchMintInfo(this.mintData);
        this.triggerMintInfoMotdChanged(newMintInfo, this.mintData, false);
        const mintsStore = useMintsStore();
        const target = mintsStore.mints.find(
          (m) => m.url === this.mintData.url
        );
        if (target) {
          target.info = newMintInfo;
        }
        if (this.mintData) {
          this.mintData.info = newMintInfo;
        }
      } catch (error) {
        console.log("Failed to fetch mint info:", error);
      }
    },
  },
  created() {
    // Get mint data from query params or store
    if (this.$route.query.mintUrl) {
      const mintsStore = useMintsStore();
      const mint = mintsStore.mints.find(
        (m) => m.url === this.$route.query.mintUrl
      );
      if (mint) {
        this.mintData = mint;
        this.refreshMintInfo();
        this.fetchHashuInfo(mint.url);
        this.fetchReliability(mint.url);
      } else {
        // Mint not found, redirect back
        this.$router.push("/");
      }
    } else {
      // No mint URL provided, redirect back
      this.$router.push("/");
    }
  },
});
</script>

<style scoped>
.mint-details-page-content {
  max-width: 600px;
  margin: 0 auto;
  color: white;
  height: 100%;
  overflow-y: auto;
  position: absolute;
  top: 0;
  width: 100%;
}

.mint-content-container {
  max-width: 600px;
  margin: 0 auto;
  color: white;
  height: 100%;
  overflow-y: auto;
  position: relative;
}

/* Top Icons */
.top-icons {
  padding-top: 10px;
  position: relative;
  width: 100%;
  display: flex;
  justify-content: center;
}

/* Mint Header */
.mint-header-container {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 100%;
  margin-top: 50px;
}

.mint-header {
  width: 100%;
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  background-color: rgba(255, 255, 255, 0.05);
}

.mint-name {
  font-size: 24px;
  font-weight: 600;
  text-align: center;
}

.mint-balance {
  font-size: 20px;
  font-weight: 600;
  text-align: center;
}

.mint-descriptions {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}

.mint-description {
  font-size: 16px;
  font-weight: 600;
  line-height: 24px;
  width: 100%;
}

.mint-description-long {
  align-self: stretch;
  position: relative;
  font-size: 14px;
  line-height: 20px;
  color: #9e9e9e;
  width: 100%;
  font-weight: 500;
}

/* Section Divider */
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
  color: #ffffff;
  text-transform: uppercase;
}

/* Contact Section */
.contact-section {
  width: 100%;
}

.contact-item {
  display: flex;
  align-items: center;
  width: 100%;
}

.contact-icon-container {
  width: 24px;
  display: flex;
  justify-content: center;
  margin-right: 10px;
}

.contact-icon {
  width: 20px;
  height: 20px;
  color: #636366;
}

.contact-text {
  flex: 1;
  font-size: 16px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.expand-icon {
  flex-shrink: 0;
  transition: transform 0.2s ease;
}

.expand-icon--open {
  transform: rotate(180deg);
}

.message-icon-wrap {
  position: relative;
  display: inline-flex;
  flex-shrink: 0;
}
.copy-icon {
  color: #636366;
  margin-left: 10px;
}

/* Mint Details Section */
.mint-details-section {
  width: 100%;
}

.detail-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
}

.detail-label {
  display: flex;
  align-items: center;
}

.detail-icon {
  margin-right: 10px;
}

.detail-name {
  font-size: 16px;
  font-weight: 600;
  color: #9e9e9e;
}

.detail-value {
  font-size: 16px;
  font-weight: 600;
  color: white;
  text-align: right;
  max-width: 60%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Action Buttons */
.action-buttons-section {
  width: 100%;
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  margin-top: 16px;
  margin-bottom: 32px;
}

.action-buttons-container {
  align-self: stretch;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  width: 100%;
}

.action-button {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: flex-start;
  gap: 16px;
  padding: 8px;
  border-radius: 8px;
  transition: background-color 0.3s;
  width: 100%;
  margin-bottom: 16px;
}

.action-button:last-child {
  margin-bottom: 0;
}

.action-button:hover {
  background-color: rgba(255, 255, 255, 0.1);
}

.action-icon {
  min-width: 20px;
}

.action-label {
  position: relative;
  line-height: 24px;
  font-weight: 500;
  font-size: 16px;
}

.delete-button {
  color: #ff453a;
}

/* QR Code Container and Animation */
.qr-code-container {
  min-height: 0;
  display: flex;
  justify-content: center;
  width: 100%;
  overflow: hidden;
}

.qr-code-section {
  width: 100%;
  display: flex;
  justify-content: center;
}

.smooth-slide-enter-active {
  transition: all 0.5s cubic-bezier(0.34, 1.56, 0.64, 1);
  max-height: 350px;
  margin-bottom: 16px;
  opacity: 1;
  pointer-events: auto;
}

.smooth-slide-leave-active {
  transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
  max-height: 350px;
  margin-bottom: 16px;
  opacity: 1;
}

.smooth-slide-enter-from,
.smooth-slide-leave-to {
  max-height: 0;
  margin-bottom: 0;
  opacity: 0;
  transform: translateY(-10px);
  pointer-events: none;
}

.nuts-expanded-section {
  width: 100%;
  margin-bottom: 16px;
}

.nuts-grid {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
}

.nut-pill {
  border-radius: 4px;
  padding: 8px;
  width: 100%;
}

.nut-content {
  font-size: 14px;
  font-weight: 600;
  line-height: 24px;
  color: white;
}

.nut-number {
  color: #9e9e9e;
}

/* Make "View all" and "Hide" text clickable */
.tor-value {
  white-space: normal;
  max-width: 65%;
}

.detail-value[v-if="!showAllNuts"],
.detail-value[v-else] {
  cursor: pointer;
  color: white;
  font-weight: 600;
}

/* Currency Units */
.currency-units-container {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: flex-end;
}

.currency-unit-pill {
  border-radius: 4px;
  background-color: #1d1d1d;
  padding: 4px 8px;
  font-size: 14px;
  font-weight: 600;
  color: white;
  display: inline-block;
}
</style>
