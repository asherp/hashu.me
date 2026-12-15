<template>
  <q-dialog
    v-model="showPoolSwapDialog"
    position="bottom"
    :maximized="$q.screen.lt.sm"
    transition-show="slide-up"
    transition-hide="slide-down"
  >
    <q-card
      class="drawer-card text-white full-width-card q-pb-lg"
      data-testid="pool-swap-dialog"
    >
      <q-card-section class="row items-center q-pb-sm">
        <q-btn flat round dense v-close-popup class="q-ml-sm" color="primary">
          <XIcon />
        </q-btn>
        <div class="col text-center">
          <span class="text-h6">{{ $t("PoolSwapDialog.title") }}</span>
        </div>
        <div style="width: 40px" />
      </q-card-section>
      <q-card-section class="q-pa-md q-gutter-y-md">
        <div class="text-grey-5 text-body2">
          {{ $t("PoolSwapDialog.intro", { pool: name }) }}
        </div>
        <div
          v-if="!mines.length"
          class="text-grey-5 text-caption"
          data-testid="pool-swap-no-mine"
        >
          {{ $t("PoolSwapDialog.no_mine", { pool: name }) }}
        </div>
        <HashpoolEpochShares
          v-if="mintUrl"
          :mint-url="mintUrl"
          :pool-name="name"
          autoswap
        />
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapWritableState } from "pinia";
import { X as XIcon } from "lucide-vue-next";
import HashpoolEpochShares from "src/components/HashpoolEpochShares.vue";
import { useUiStore } from "src/stores/ui";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { usePriceStore } from "src/stores/price";
import { minesTaking } from "src/js/ehash-swap";
import { cardHashpoolMint, cardName } from "src/js/pool-actions";

/**
 * hashu.me: Pools tab > Send > Swap for hashes: a Hashpool card's ehash
 * per day, each with its Swap button (a Hashu mine that takes this
 * pool's ehash sells hash vouchers for it).
 */
export default defineComponent({
  name: "PoolSwapDialog",
  components: { XIcon, HashpoolEpochShares },
  computed: {
    ...mapWritableState(useUiStore, ["showPoolSwapDialog"]),
    card() {
      return usePoolAccountsStore().shownCard;
    },
    name(): string {
      return cardName(this.card);
    },
    mintUrl(): string {
      return cardHashpoolMint(this.card);
    },
    /** Hashu mines in this wallet that take this pool's ehash. */
    mines(): string[] {
      return this.mintUrl
        ? minesTaking(usePriceStore().hashuEhashMints, this.mintUrl)
        : [];
    },
  },
});
</script>
