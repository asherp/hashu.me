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
      <q-item
        clickable
        v-ripple
        class="q-px-md q-py-md"
        data-testid="menu-units"
        @click="goTo('/settings/units')"
      >
        <q-item-section avatar style="min-width: 40px">
          <RulerIcon class="menu-icon text-primary" />
        </q-item-section>
        <q-item-section>{{ $t("RedemptionsMenu.units") }}</q-item-section>
      </q-item>
    </q-list>
    <q-separator />
    <div class="col" />
    <q-separator />
    <q-list>
      <q-expansion-item
        class="q-px-none"
        header-class="q-px-md q-py-md"
        data-testid="menu-export"
      >
        <template #header>
          <q-item-section avatar style="min-width: 40px">
            <q-icon name="download" color="primary">
              <q-badge
                v-if="backupStale"
                rounded
                floating
                color="red"
                class="backup-dot"
                data-testid="menu-backup-stale"
              />
            </q-icon>
          </q-item-section>
          <q-item-section>
            <q-item-label>{{
              $t("RedemptionsMenu.export.title")
            }}</q-item-label>
            <q-item-label
              caption
              :class="backupStale ? 'text-red-4' : 'text-grey-6'"
              data-testid="menu-backup-age"
              >{{ backupAge }}</q-item-label
            >
          </q-item-section>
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
import { Pickaxe as PickaxeIcon, Ruler as RulerIcon } from "lucide-vue-next";
import AppVersionItem from "components/AppVersionItem.vue";
import { useUiStore } from "src/stores/ui";
import { useRedemptionSharesStore } from "src/stores/redemptionShares";
import { useStorageStore } from "src/stores/storage";
import { downloadText } from "src/js/download";

/** A wallet backup older than this many days gets a red dot. */
const BACKUP_STALE_DAYS = 7;
const DAY_MS = 86_400_000;

/**
 * hashu.me: the burger menu. Redemptions and History (full screen over
 * the wallet), Accounting (which also shows TiH sent to each pool) and Units. Export (shares, wallet backup) and Settings sit
 * at the foot (Settings also has its own gear in the header).
 */
export default defineComponent({
  name: "RedemptionsMenu",
  components: { PickaxeIcon, RulerIcon, AppVersionItem },
  mixins: [windowMixin],
  data() {
    return { now: Date.now() };
  },
  watch: {
    // Re-read the clock each time the menu opens.
    showMainMenu(open: boolean) {
      if (open) this.now = Date.now();
    },
  },
  computed: {
    ...mapWritableState(useUiStore, ["showMainMenu", "listSheet"]),
    ...mapState(useStorageStore, ["lastWalletBackup"]),
    /** Whole days since the last wallet backup, null when never. */
    backupDays(): number | null {
      const at = Number(this.lastWalletBackup) || 0;
      if (!at) return null;
      return Math.max(0, Math.floor((this.now - at) / DAY_MS));
    },
    backupStale(): boolean {
      return this.backupDays === null || this.backupDays >= BACKUP_STALE_DAYS;
    },
    backupAge(): string {
      const d = this.backupDays;
      if (d === null) return this.$t("RedemptionsMenu.export.never");
      if (d === 0) return this.$t("RedemptionsMenu.export.today");
      return this.$t("RedemptionsMenu.export.days_ago", { n: d }, d);
    },
    lists(): { key: "history" | "redemptions" }[] {
      return [{ key: "redemptions" }, { key: "history" }];
    },
  },
  methods: {
    /** Every share this wallet holds, all redemptions in one file. */
    async exportShares() {
      const text = await useRedemptionSharesStore().exportAllJson();
      const day = new Date().toISOString().slice(0, 10);
      downloadText(`hashu-shares-${day}.json`, text);
    },
    /** The wallet backup Settings also offers. */
    async exportWallet() {
      await useStorageStore().exportWalletState();
      this.now = Date.now();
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
.backup-dot {
  min-height: 8px;
  min-width: 8px;
  padding: 0;
  top: -2px;
  right: -4px;
}
.menu-icon {
  width: 20px;
  height: 20px;
}
</style>
