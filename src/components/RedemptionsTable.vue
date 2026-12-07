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
        v-if="active.length"
        :entries="active"
        :header="$t('RedemptionsTable.active')"
      />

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
import {
  redemptionEntries,
  poolLabel,
  shortDate,
  type RedemptionEntry,
} from "src/js/hashu-redeem";

const PAGE = 10;

export default defineComponent({
  name: "RedemptionsTable",
  components: { ActiveRedemptions, PickaxeIcon },
  mixins: [windowMixin],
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
