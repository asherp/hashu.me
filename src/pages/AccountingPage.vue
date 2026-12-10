<template>
  <!-- hashu.me: Accounting, from the burger menu. Realized hash price per
       pool this wallet redeemed to: what the pool paid for those hashes,
       as the pool reports it. Then TiH sent to each pool. -->
  <SettingsPageShell :title="$t('Accounting.title')">
    <SettingsSection
      :title="$t('Accounting.realized.title')"
      :caption="$t('Accounting.realized.caption')"
    >
      <q-item
        v-if="!rows.length"
        class="text-grey-6"
        data-testid="accounting-empty"
      >
        <q-item-section>{{ $t("Accounting.realized.empty") }}</q-item-section>
      </q-item>
      <q-item v-for="r in rows" :key="r.key" data-testid="accounting-realized">
        <q-item-section avatar style="min-width: 40px">
          <BitcoinIcon :size="20" class="text-grey-6" />
        </q-item-section>
        <q-item-section>
          <q-item-label class="text-weight-medium">{{ r.name }}</q-item-label>
          <q-item-label caption class="text-grey-6 ellipsis">{{
            r.who
          }}</q-item-label>
          <q-item-label
            caption
            class="text-grey-6"
            data-testid="accounting-realized-note"
            >{{ note(r) }}</q-item-label
          >
        </q-item-section>
        <q-item-section side class="text-right">
          <q-spinner v-if="r.loading" size="1rem" color="grey-6" />
          <span
            v-else
            class="text-weight-bold text-white"
            data-testid="accounting-realized-price"
            >{{ price(r) }}</span
          >
        </q-item-section>
      </q-item>
    </SettingsSection>
    <SettingsSection
      :title="$t('Accounting.sent.title')"
      :caption="$t('Accounting.sent.caption')"
    >
      <q-item
        v-if="!pools.length"
        class="text-grey-6"
        data-testid="accounting-sent-empty"
      >
        <q-item-section>{{ $t("Accounting.sent.empty") }}</q-item-section>
      </q-item>
      <q-item
        v-for="pool in pools"
        :key="pool.host"
        data-testid="accounting-pool"
      >
        <q-item-section avatar style="min-width: 40px">
          <PickaxeIcon
            :size="20"
            :class="pool.active ? 'text-primary' : 'text-grey-6'"
          />
        </q-item-section>
        <q-item-section>
          <q-item-label class="ellipsis text-weight-medium">
            {{ pool.host }}
          </q-item-label>
          <q-item-label caption class="text-grey-6">
            {{ poolCaption(pool) }}
          </q-item-label>
        </q-item-section>
        <q-item-section side class="text-weight-medium text-white">
          {{ formatCurrency(pool.sentTih, "tih") }}
        </q-item-section>
      </q-item>
    </SettingsSection>
  </SettingsPageShell>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapState } from "pinia";
import {
  Bitcoin as BitcoinIcon,
  Pickaxe as PickaxeIcon,
} from "lucide-vue-next";
import { date } from "quasar";
import SettingsPageShell from "src/pages/settings/SettingsPageShell.vue";
import SettingsSection from "src/pages/settings/SettingsSection.vue";
import {
  hashpoolRealizedRows,
  oceanRealizedRows,
  type RealizedRow,
} from "src/js/accounting";
import { isHashpoolMintInfo } from "src/js/hashpool";
import {
  redemptionEntries,
  redemptionsByPool,
  type PoolRedemptions,
} from "src/js/hashu-redeem";
import { sentSince, sentSpans, sentToAccount } from "src/js/pool-accounts";
import { formatHashprice, formatTih } from "src/js/hashu";
import { formatMsatAmount } from "src/js/money";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";
import { useMintsStore } from "src/stores/mints";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { usePriceStore } from "src/stores/price";
import { useSettingsStore } from "src/stores/settings";
import { useUiStore } from "src/stores/ui";
import { useWalletStore } from "src/stores/wallet";

export default defineComponent({
  name: "AccountingPage",
  mixins: [windowMixin],
  components: { BitcoinIcon, PickaxeIcon, SettingsPageShell, SettingsSection },
  computed: {
    ...mapState(useUiStore, ["hideBalance"]),
    ...mapState(useSettingsStore, ["hashuUnit"]),
    /** TiH sent to each pool, totalled over the wallet's redemptions. */
    pools(): PoolRedemptions[] {
      return redemptionsByPool(
        redemptionEntries((useWalletStore().invoiceHistory as any[]) ?? []),
      );
    },
    rows(): RealizedRow[] {
      const pools = usePoolAccountsStore();
      const miner = useHashpoolMinerStore();
      const entries = redemptionEntries(
        (useWalletStore().invoiceHistory as any[]) ?? [],
      );
      const hashpools = (useMintsStore().mints as any[])
        .filter((m) => isHashpoolMintInfo(m?.info))
        .map((m) => ({
          mintUrl: m.url as string,
          conversions: miner.conversions[m.url] ?? [],
          spans: sentSpans(entries, miner.minerSettings(m.url).stratumHost),
        }));
      return [
        ...oceanRealizedRows(pools.accounts, pools.byId, pools.sentRows),
        ...hashpoolRealizedRows(hashpools),
      ];
    },
  },
  mounted() {
    // OCEAN's earnings since this wallet's first redemption there.
    const pools = usePoolAccountsStore();
    void pools.refreshAll(false, (a) =>
      sentSince(sentToAccount(pools.sentRows, a)),
    );
  },
  methods: {
    poolCaption(pool: PoolRedemptions): string {
      const count = pool.entries.length;
      return pool.active
        ? this.$t(
            "Accounting.sent.caption_active",
            { active: pool.active, count },
            count,
          )
        : this.$t("Accounting.sent.count", { count }, count);
    },
    price(r: RealizedRow): string {
      if (r.msatPerPih === null) return this.$t("Accounting.realized.none");
      if (this.hideBalance) return "****";
      return formatHashprice(
        r.msatPerPih,
        this.hashuUnit,
        this.$i18n.locale,
        usePriceStore().money(),
      );
    },
    note(r: RealizedRow): string {
      const tih = formatTih(
        Math.round(r.tih),
        this.$i18n.locale,
        this.hashuUnit,
      );
      if (r.msatPerPih === null) {
        return this.$t("Accounting.realized.sent", { tih });
      }
      const money = (msat: number) =>
        this.hideBalance
          ? "****"
          : formatMsatAmount(msat, usePriceStore().money(), navigator.language);
      const sats = money(r.msat);
      if (r.epochs > 0) {
        return this.$t(
          "Accounting.realized.epochs",
          { sats, tih, n: r.epochs },
          r.epochs,
        );
      }
      return this.$t("Accounting.realized.since", {
        sats,
        tih,
        paid: money(r.paidMsat),
        date: date.formatDate(new Date(r.since * 1000), "MMM D"),
      });
    },
  },
});
</script>
