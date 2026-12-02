<template>
  <div class="column no-wrap full-height" data-testid="main-menu">
    <q-list class="col text-left q-pt-sm">
      <q-item-label
        header
        class="row items-center no-wrap q-pb-sm text-weight-medium"
      >
        <PickaxeIcon class="menu-icon q-mr-sm" />
        {{ $t("RedemptionsMenu.title") }}
      </q-item-label>

      <div
        v-if="!pools.length"
        class="q-px-md q-pb-md text-grey-6 text-body2"
        data-testid="menu-redemptions-empty"
      >
        {{ $t("RedemptionsMenu.empty") }}
      </div>

      <q-expansion-item
        v-for="pool in pools"
        :key="pool.host"
        :default-opened="pool.active > 0"
        expand-separator
        data-testid="menu-pool"
        header-class="q-px-md"
      >
        <template #header>
          <q-item-section avatar style="min-width: 40px">
            <q-avatar size="32px">
              <PickaxeIcon
                class="menu-icon"
                :class="pool.active ? 'text-primary' : 'text-grey-6'"
              />
            </q-avatar>
          </q-item-section>
          <q-item-section>
            <q-item-label class="ellipsis text-weight-medium">
              {{ poolLabel(pool.poolUrl) }}
            </q-item-label>
            <q-item-label caption class="text-grey-6">
              {{ poolCaption(pool) }}
            </q-item-label>
          </q-item-section>
        </template>
        <q-list dense>
          <q-item
            v-for="r in pool.entries"
            :key="r.quote"
            clickable
            v-ripple
            class="q-pl-xl q-pr-md q-py-sm"
            data-testid="menu-redemption"
            @click="open(r.quote)"
          >
            <q-item-section>
              <q-item-label class="ellipsis">
                {{ r.workerName || poolLabel(r.poolUrl) }}
              </q-item-label>
              <q-item-label caption class="text-grey-6">
                <q-badge
                  v-if="r.active"
                  outline
                  color="primary"
                  class="q-mr-xs"
                  :label="$t('RedemptionsMenu.active_badge')"
                />
                {{ shortDate(r.date) }}
              </q-item-label>
            </q-item-section>
            <q-item-section side class="text-weight-medium">
              {{ formatCurrency(amountOf(r), "tih") }}
            </q-item-section>
          </q-item>
        </q-list>
      </q-expansion-item>

      <q-item
        clickable
        v-ripple
        class="q-px-md q-mt-sm"
        data-testid="menu-redeem"
        @click="open('')"
      >
        <q-item-section avatar style="min-width: 40px">
          <q-icon name="add" color="primary" />
        </q-item-section>
        <q-item-section class="text-primary">
          {{ $t("RedemptionsMenu.redeem") }}
        </q-item-section>
      </q-item>
      <q-item
        v-if="pools.length"
        clickable
        v-ripple
        class="q-px-md"
        data-testid="menu-all-redemptions"
        @click="showAll"
      >
        <q-item-section avatar style="min-width: 40px">
          <q-icon name="list" color="grey-6" />
        </q-item-section>
        <q-item-section>
          {{ $t("RedemptionsMenu.all") }}
        </q-item-section>
      </q-item>
    </q-list>

    <q-separator />
    <q-list>
      <q-item
        clickable
        v-ripple
        class="q-px-md q-py-md"
        data-testid="menu-settings"
        @click="goToSettings"
      >
        <q-item-section avatar style="min-width: 40px">
          <q-icon name="settings" color="primary" />
        </q-item-section>
        <q-item-section>
          {{ $t("RedemptionsMenu.settings") }}
        </q-item-section>
      </q-item>
    </q-list>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapState, mapWritableState } from "pinia";
import { Pickaxe as PickaxeIcon } from "lucide-vue-next";
import { useWalletStore } from "src/stores/wallet";
import { useUiStore } from "src/stores/ui";
import {
  redemptionEntries,
  redemptionsByPool,
  poolLabel,
  shortDate,
  type PoolRedemptions,
  type RedemptionEntry,
} from "src/js/hashu-redeem";

/**
 * hashu.me: the burger menu. Redemptions grouped by the pool their hashes
 * go to; a tap opens that redemption's sheet. Settings sits at the foot
 * (it also has its own gear in the header).
 */
export default defineComponent({
  name: "RedemptionsMenu",
  components: { PickaxeIcon },
  mixins: [windowMixin],
  computed: {
    ...mapState(useWalletStore, ["invoiceHistory"]),
    ...mapWritableState(useUiStore, [
      "showMainMenu",
      "showRedeemPoolDialog",
      "redeemPoolQuote",
      "tab",
      "expandHistory",
    ]),
    pools(): PoolRedemptions[] {
      return redemptionsByPool(redemptionEntries(this.invoiceHistory as any[]));
    },
  },
  methods: {
    poolLabel,
    shortDate,
    /** Open ones show what went in; finished ones what they cost. */
    amountOf(r: RedemptionEntry): number {
      return r.active ? r.amountTih : r.chargedTih ?? 0;
    },
    poolCaption(pool: PoolRedemptions): string {
      const sent = this.formatCurrency(pool.sentTih, "tih");
      return pool.active
        ? this.$t("RedemptionsMenu.caption_active", {
            active: pool.active,
            sent,
          })
        : this.$t(
            "RedemptionsMenu.caption",
            { count: pool.entries.length, sent },
            pool.entries.length
          );
    },
    /** A redemption's sheet, or the redeem form when `quote` is empty. */
    open(quote: string) {
      this.showMainMenu = false;
      this.redeemPoolQuote = quote;
      this.showRedeemPoolDialog = true;
    },
    showAll() {
      this.showMainMenu = false;
      this.tab = "redemptions";
      this.expandHistory = true;
    },
    goToSettings() {
      this.showMainMenu = false;
      this.$router.push("/settings");
    },
  },
});
</script>

<style scoped>
.menu-icon {
  width: 20px;
  height: 20px;
}
</style>
