<template>
  <q-dialog
    v-model="showPoolPayoutsDialog"
    position="bottom"
    :maximized="$q.screen.lt.sm"
    transition-show="slide-up"
    transition-hide="slide-down"
  >
    <q-card
      class="drawer-card text-white full-width-card q-pb-lg"
      data-testid="pool-receive-dialog"
    >
      <q-card-section class="row items-center q-pb-sm">
        <q-btn flat round dense v-close-popup class="q-ml-sm" color="primary">
          <XIcon />
        </q-btn>
        <div class="col text-center">
          <span class="text-h6">{{
            $t(
              hashpoolMint
                ? "PoolPayoutsDialog.hashpool.title"
                : "PoolPayoutsDialog.title",
              { pool: name }
            )
          }}</span>
        </div>
        <div style="width: 40px" />
      </q-card-section>

      <!-- Hashpool: it pays in ehash to this wallet's key; collect it. -->
      <q-card-section v-if="hashpoolMint" class="q-pa-md q-gutter-y-md">
        <div class="text-grey-5 text-body2">
          {{ $t("PoolPayoutsDialog.hashpool.intro", { pool: name }) }}
        </div>
        <div
          v-if="collected"
          class="text-body2"
          data-testid="pool-receive-collected"
        >
          {{ collected }}
        </div>
        <div
          v-if="miner.error"
          class="text-negative text-caption"
          data-testid="pool-receive-error"
        >
          {{ miner.error }}
        </div>
        <q-btn
          unelevated
          rounded
          color="primary"
          text-color="black"
          class="full-width"
          :loading="miner.busy"
          :label="$t('HashpoolMinerDialog.collect')"
          data-testid="pool-receive-collect"
          @click="collect"
        />
      </q-card-section>

      <!-- Other pools pay their own payout address or account. -->
      <q-card-section v-else class="q-pa-md q-gutter-y-md">
        <div class="text-grey-5 text-body2">
          {{ $t("PoolPayoutsDialog.intro", { pool: name }) }}
        </div>
        <div v-if="user" class="miner-fields">
          <div class="row items-center no-wrap q-py-xs">
            <div class="text-grey-5 text-caption miner-label">
              {{ $t("PoolPayoutsDialog.paid_to") }}
            </div>
            <div
              class="col miner-value text-weight-medium"
              data-testid="pool-receive-user"
            >
              {{ user }}
            </div>
            <q-btn
              flat
              dense
              round
              size="sm"
              icon="content_copy"
              :aria-label="
                $t('HashpoolMinerDialog.copy', {
                  what: $t('PoolPayoutsDialog.paid_to'),
                })
              "
              @click="copyText(user)"
            />
          </div>
        </div>
        <div
          v-else
          class="text-grey-5 text-caption"
          data-testid="pool-receive-no-user"
        >
          {{ $t("PoolPayoutsDialog.no_user", { pool: name }) }}
        </div>
        <q-btn
          v-if="detailsQuery"
          unelevated
          rounded
          color="primary"
          text-color="black"
          class="full-width"
          :label="$t('PoolPayoutsDialog.details', { pool: name })"
          data-testid="pool-receive-details"
          @click="openDetails"
        />
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapWritableState } from "pinia";
import { X as XIcon } from "lucide-vue-next";
import { useUiStore } from "src/stores/ui";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";
import {
  cardDetailsQuery,
  cardHashpoolMint,
  cardName,
  mineSetup,
} from "src/js/pool-actions";

/**
 * hashu.me: Pools tab > Receive > Payouts: what the pool the balance shows pays
 * you. Hashpool pays ehash to this wallet's key, collected here; other
 * pools pay their payout address or account directly (Hashu never pays
 * sats), and their details page shows what the pool reports.
 */
export default defineComponent({
  name: "PoolPayoutsDialog",
  mixins: [windowMixin],
  components: { XIcon },
  data() {
    return { collected: "" };
  },
  computed: {
    ...mapWritableState(useUiStore, ["showPoolPayoutsDialog"]),
    miner() {
      return useHashpoolMinerStore();
    },
    card() {
      return usePoolAccountsStore().shownCard;
    },
    name(): string {
      return cardName(this.card);
    },
    hashpoolMint(): string {
      return cardHashpoolMint(this.card);
    },
    user(): string {
      return this.card ? mineSetup(this.card).user : "";
    },
    detailsQuery(): Record<string, string> | null {
      return cardDetailsQuery(this.card);
    },
  },
  watch: {
    showPoolPayoutsDialog(open: boolean) {
      if (open) this.collected = "";
    },
  },
  methods: {
    async collect() {
      await this.miner.sync(this.hashpoolMint);
      const c = this.miner.lastCollect;
      if (this.miner.error || !c) return;
      this.collected =
        c.minted > 0
          ? this.$t("HashpoolMinerDialog.collected", {
              amount: this.formatCurrency(c.minted, "hash_", true),
            })
          : this.$t("HashpoolMinerDialog.nothing_new");
    },
    openDetails() {
      this.showPoolPayoutsDialog = false;
      this.$router.push({
        path: "/pooldetails",
        query: this.detailsQuery ?? {},
      });
    },
  },
});
</script>

<style scoped>
.miner-label {
  min-width: 5.5rem;
}
.miner-value {
  word-break: break-all;
  font-family: monospace;
  font-size: 0.85rem;
}
.miner-fields {
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 12px;
  padding: 8px 12px;
}
</style>
