<template>
  <div class="column no-wrap full-height" data-testid="main-menu">
    <!-- History and Redemptions, full screen over the wallet -->
    <q-list class="q-pt-sm">
      <q-item
        v-for="item in lists"
        :key="item.key"
        clickable
        v-ripple
        class="q-px-md q-py-md"
        :data-testid="`menu-${item.key}`"
        @click="openList(item.key)"
      >
        <q-item-section avatar style="min-width: 40px">
          <PickaxeIcon
            v-if="item.key === 'redemptions'"
            class="menu-icon text-primary"
          />
          <q-icon v-else name="history" color="primary" />
        </q-item-section>
        <q-item-section>
          {{ $t(`WalletPage.tabs.${item.key}.label`) }}
        </q-item-section>
      </q-item>
      <q-item
        clickable
        v-ripple
        class="q-px-md q-py-md"
        data-testid="menu-accounting"
        @click="goTo('/accounting')"
      >
        <q-item-section avatar style="min-width: 40px">
          <q-icon name="receipt_long" color="primary" />
        </q-item-section>
        <q-item-section>{{ $t("RedemptionsMenu.accounting") }}</q-item-section>
      </q-item>
    </q-list>
    <q-separator />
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

      <q-item
        v-for="pool in pools"
        :key="pool.host"
        class="q-px-md"
        data-testid="menu-pool"
      >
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
            {{ pool.host }}
          </q-item-label>
          <q-item-label caption class="text-grey-6">
            {{ poolCaption(pool) }}
          </q-item-label>
        </q-item-section>
        <q-item-section side class="text-weight-medium">
          {{ formatCurrency(pool.sentTih, "tih") }}
        </q-item-section>
      </q-item>
    </q-list>

    <q-separator />
    <q-list>
      <q-expansion-item
        class="q-px-none"
        header-class="q-px-md q-py-md"
        data-testid="menu-export"
      >
        <template #header>
          <q-item-section avatar style="min-width: 40px">
            <q-icon name="download" color="primary" />
          </q-item-section>
          <q-item-section>{{
            $t("RedemptionsMenu.export.title")
          }}</q-item-section>
        </template>
        <q-item
          clickable
          v-ripple
          class="q-pl-xl"
          data-testid="menu-export-shares"
          @click="exportShares"
        >
          <q-item-section>
            <q-item-label>{{
              $t("RedemptionsMenu.export.shares")
            }}</q-item-label>
            <q-item-label caption class="text-grey-6">
              {{ $t("RedemptionsMenu.export.shares_caption") }}
            </q-item-label>
          </q-item-section>
        </q-item>
        <q-item
          clickable
          v-ripple
          class="q-pl-xl"
          data-testid="menu-export-wallet"
          @click="exportWallet"
        >
          <q-item-section>
            <q-item-label>{{
              $t("RedemptionsMenu.export.wallet")
            }}</q-item-label>
            <q-item-label caption class="text-grey-6">
              {{ $t("RedemptionsMenu.export.wallet_caption") }}
            </q-item-label>
          </q-item-section>
        </q-item>
      </q-expansion-item>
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
      <AppVersionItem compact class="q-px-md" />
    </q-list>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapState, mapWritableState } from "pinia";
import { Pickaxe as PickaxeIcon } from "lucide-vue-next";
import AppVersionItem from "components/AppVersionItem.vue";
import { useWalletStore } from "src/stores/wallet";
import { useUiStore } from "src/stores/ui";
import { useRedemptionSharesStore } from "src/stores/redemptionShares";
import { useStorageStore } from "src/stores/storage";
import { downloadText } from "src/js/download";
import {
  redemptionEntries,
  redemptionsByPool,
  type PoolRedemptions,
} from "src/js/hashu-redeem";

/**
 * hashu.me: the burger menu. History and Redemptions (full screen over
 * the wallet) and Accounting, then TiH sent to each pool, totalled over the
 * wallet's redemptions. Export (shares, wallet backup) and Settings sit
 * at the foot (Settings also has its own gear in the header).
 */
export default defineComponent({
  name: "RedemptionsMenu",
  components: { PickaxeIcon, AppVersionItem },
  mixins: [windowMixin],
  computed: {
    ...mapState(useWalletStore, ["invoiceHistory"]),
    ...mapWritableState(useUiStore, ["showMainMenu", "listSheet"]),
    lists(): { key: "history" | "redemptions" }[] {
      return [{ key: "history" }, { key: "redemptions" }];
    },
    pools(): PoolRedemptions[] {
      return redemptionsByPool(redemptionEntries(this.invoiceHistory as any[]));
    },
  },
  methods: {
    poolCaption(pool: PoolRedemptions): string {
      return pool.active
        ? this.$t(
            "RedemptionsMenu.caption_active",
            { active: pool.active, count: pool.entries.length },
            pool.entries.length
          )
        : this.$t(
            "RedemptionsMenu.caption",
            { count: pool.entries.length },
            pool.entries.length
          );
    },
    /** Every share this wallet holds, all redemptions in one file. */
    async exportShares() {
      const text = await useRedemptionSharesStore().exportAllJson();
      const day = new Date().toISOString().slice(0, 10);
      downloadText(`hashu-shares-${day}.json`, text);
    },
    /** The wallet backup Settings also offers. */
    async exportWallet() {
      await useStorageStore().exportWalletState();
    },
    /** Opens History or Redemptions over the wallet page. */
    openList(key: "history" | "redemptions") {
      this.showMainMenu = false;
      this.listSheet = key;
      this.$router.push({ path: "/", query: { list: key } });
    },
    goToSettings() {
      this.goTo("/settings");
    },
    goTo(path: string) {
      this.showMainMenu = false;
      this.$router.push(path);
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
