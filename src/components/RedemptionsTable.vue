<template>
  <div class="q-pa-xs" style="max-width: 500px; margin: 0 auto">
    <div
      v-if="!entries.length"
      class="text-center q-py-lg q-px-md"
      data-testid="redemptions-empty"
    >
      <div class="text-body1">{{ $t("RedemptionsTable.empty_text") }}</div>
      <div class="text-grey-6 text-body2 q-mt-sm">
        {{ $t("RedemptionsTable.empty_hint") }}
      </div>
    </div>

    <q-list v-else class="text-left">
      <ActiveRedemptions
        v-if="unplaced.length"
        :entries="unplaced"
        :header="$t('RedemptionsTable.active')"
      />
      <template v-if="cardLinks.length">
        <q-item-label v-if="!unplaced.length" header class="q-px-md q-pb-xs">
          {{ $t("RedemptionsTable.active") }}
        </q-item-label>
        <q-item
          v-for="c in cardLinks"
          :key="c.key"
          clickable
          v-ripple
          class="q-px-md"
          data-testid="redemptions-on-card"
          @click="openCard(c.query)"
        >
          <q-item-section avatar class="q-pr-md" style="min-width: 40px">
            <q-avatar size="32px">
              <PickaxeIcon class="redemption-icon" />
            </q-avatar>
          </q-item-section>
          <q-item-section>
            <q-item-label class="text-grey-5">
              {{
                $t("RedemptionsTable.on_pool_card", { n: c.n, pool: c.name })
              }}
            </q-item-label>
          </q-item-section>
          <q-item-section side>
            <q-icon name="chevron_right" color="grey-6" />
          </q-item-section>
        </q-item>
      </template>

      <template v-if="past.length">
        <q-item-label header class="q-px-md q-pb-xs">
          {{ $t("RedemptionsTable.past") }}
        </q-item-label>
        <q-item
          v-for="r in shownPast"
          :key="r.quote"
          clickable
          v-ripple
          class="q-px-md q-py-md"
          data-testid="redemption-past"
          @click="open(r)"
        >
          <q-item-section avatar class="q-pr-md" style="min-width: 40px">
            <q-avatar size="32px">
              <PickaxeIcon class="redemption-icon text-grey-6" />
            </q-avatar>
          </q-item-section>
          <q-item-section>
            <q-item-label class="row items-center justify-between no-wrap">
              <div class="col ellipsis text-weight-medium">
                {{ r.workerName || poolLabel(r.poolUrl) }}
              </div>
              <div class="text-weight-bold q-ml-sm">
                -{{ formatCurrency(r.chargedTih ?? 0, "tih") }}
              </div>
            </q-item-label>
            <q-item-label caption class="ellipsis text-grey-6">
              {{ pastPools(r) }} · {{ mintHost(r.mint) }}
            </q-item-label>
            <q-item-label caption class="text-grey-6">
              {{
                $t("RedemptionsTable.charged", {
                  spent: formatCurrency(r.chargedTih ?? 0, "tih"),
                  change: formatCurrency(r.changeTih ?? 0, "tih"),
                })
              }}
            </q-item-label>
            <q-item-label caption class="text-grey-6">
              {{
                r.paidDate
                  ? $t("RedemptionsTable.finished", {
                      start: shortDate(r.date),
                      end: shortDate(r.paidDate),
                    })
                  : shortDate(r.date)
              }}
            </q-item-label>
          </q-item-section>
        </q-item>
        <div v-if="past.length > shownPast.length" class="text-center q-py-sm">
          <q-btn
            flat
            rounded
            no-caps
            color="primary"
            :label="$t('RedemptionsTable.show_more')"
            @click="pastLimit += PAGE"
          />
        </div>
      </template>
    </q-list>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapState, mapWritableState } from "pinia";
import { Pickaxe as PickaxeIcon } from "lucide-vue-next";
import { useWalletStore } from "src/stores/wallet";
import ActiveRedemptions from "src/components/ActiveRedemptions.vue";
import { useUiStore } from "src/stores/ui";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import {
  redemptionEntries,
  poolLabel,
  shortDate,
  type RedemptionEntry,
} from "src/js/hashu-redeem";
import {
  autoPoolCards,
  poolCardForRedemption,
  poolName,
  tihSentByPool,
} from "src/js/pool-accounts";

const PAGE = 10;

export default defineComponent({
  name: "RedemptionsTable",
  components: { ActiveRedemptions, PickaxeIcon },
  mixins: [windowMixin],
  setup() {
    return { pools: usePoolAccountsStore() };
  },
  data() {
    return {
      PAGE,
      pastLimit: PAGE,
    };
  },
  computed: {
    ...mapState(useWalletStore, ["invoiceHistory"]),
    ...mapWritableState(useUiStore, [
      "showRedeemPoolDialog",
      "redeemPoolQuote",
    ]),
    entries(): RedemptionEntry[] {
      return redemptionEntries(this.invoiceHistory as any[]);
    },
    active(): RedemptionEntry[] {
      return this.entries.filter((e) => e.active);
    },
    /** Account names the pools reported, for cards read by token. */
    usernames(): Record<string, string | undefined> {
      const names: Record<string, string | undefined> = {};
      for (const a of this.pools.accounts) {
        names[a.id] = this.pools.byId[a.id]?.stats?.username;
      }
      return names;
    },
    /** Open redemptions a pool card shows (in its details view). */
    onCards(): RedemptionEntry[] {
      const accounts = this.pools.accounts;
      const auto = autoPoolCards(
        tihSentByPool(this.entries),
        accounts,
        this.pools.hiddenAuto
      );
      return this.active.filter(
        (e) => poolCardForRedemption(e, accounts, auto, this.usernames) !== null
      );
    },
    /** One link per pool card that shows open redemptions. */
    cardLinks(): {
      key: string;
      name: string;
      n: number;
      query: Record<string, string>;
    }[] {
      const accounts = this.pools.accounts;
      const auto = autoPoolCards(
        tihSentByPool(this.entries),
        accounts,
        this.pools.hiddenAuto
      );
      const byKey = new Map<string, any>();
      for (const e of this.active) {
        const q = poolCardForRedemption(e, accounts, auto, this.usernames);
        if (!q) continue;
        const key = "id" in q ? `id:${q.id}` : `auto:${q.auto}`;
        const link = byKey.get(key) ?? {
          key,
          n: 0,
          query: q,
          name:
            "id" in q
              ? poolName(accounts.find((a) => a.id === q.id)!.provider)
              : auto.find((c) => c.key === q.auto)!.name,
        };
        link.n += 1;
        byKey.set(key, link);
      }
      return [...byKey.values()];
    },
    /** Open redemptions no pool card covers: they stay listed here. */
    unplaced(): RedemptionEntry[] {
      const on = new Set(this.onCards);
      return this.active.filter((e) => !on.has(e));
    },
    past(): RedemptionEntry[] {
      return this.entries.filter((e) => !e.active);
    },
    shownPast(): RedemptionEntry[] {
      return this.past.slice(0, this.pastLimit);
    },
  },
  methods: {
    poolLabel,
    mintHost(url: string): string {
      try {
        return new URL(url).host;
      } catch {
        return url;
      }
    },
    shortDate,
    /** Where a finished redemption's hashes went, from the totals saved
     * with it: "pool", or "last pool and N more" after a pool change or
     * failover. */
    pastPools(r: RedemptionEntry): string {
      const p = r.poolTih;
      if (p.length > 1) {
        return this.$t("RedemptionsTable.more_pools", {
          pool: poolLabel(p[p.length - 1].pool_url),
          count: p.length - 1,
        });
      }
      return poolLabel(p[0]?.pool_url || r.poolUrl);
    },
    /** Open the pool card's details, where its open redemptions show.
     * The list stays in the URL (?list=), so Back comes back to it. */
    openCard(query: Record<string, string>) {
      this.$router.push({ path: "/pooldetails", query });
    },
    open(r: RedemptionEntry) {
      this.redeemPoolQuote = r.quote;
      this.showRedeemPoolDialog = true;
    },
  },
});
</script>

<style scoped>
.redemption-icon {
  width: 22px;
  height: 22px;
}
</style>
