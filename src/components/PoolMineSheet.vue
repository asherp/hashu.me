<template>
  <q-dialog
    v-model="showPoolMineSheet"
    position="bottom"
    :maximized="$q.screen.lt.sm"
    transition-show="slide-up"
    transition-hide="slide-down"
  >
    <q-card
      class="drawer-card text-white full-width-card q-pb-lg"
      data-testid="pool-mine-sheet"
    >
      <q-card-section class="row items-center q-pb-sm">
        <q-btn flat round dense v-close-popup class="q-ml-sm" color="primary">
          <XIcon />
        </q-btn>
        <div class="col text-center">
          <span class="text-h6">{{
            $t("PoolMineSheet.title", { pool: name })
          }}</span>
        </div>
        <div style="width: 40px" />
      </q-card-section>

      <q-card-section class="q-pa-md">
        <div class="q-gutter-y-md">
          <div
            class="action-row"
            role="button"
            tabindex="0"
            data-testid="pool-mine-miner"
            @click="pick('miner')"
            @keydown.enter.prevent="pick('miner')"
            @keydown.space.prevent="pick('miner')"
          >
            <div class="row items-center no-wrap">
              <div class="icon-circle">
                <PickaxeIcon :size="24" />
              </div>
              <div class="col q-ml-md">
                <div class="text-body1 text-weight-medium">
                  {{ $t("PoolMineSheet.miner.label") }}
                </div>
                <div class="text-caption text-grey-5">
                  {{ $t("PoolMineSheet.miner.caption") }}
                </div>
              </div>
            </div>
          </div>
          <div
            class="action-row"
            role="button"
            tabindex="0"
            data-testid="pool-mine-redeem"
            @click="pick('redeem')"
            @keydown.enter.prevent="pick('redeem')"
            @keydown.space.prevent="pick('redeem')"
          >
            <div class="row items-center no-wrap">
              <div class="icon-circle">
                <HashuLogoIcon :size="24" />
              </div>
              <div class="col q-ml-md">
                <div class="text-body1 text-weight-medium">
                  {{ $t("PoolMineSheet.redeem.label") }}
                </div>
                <div class="text-caption text-grey-5">
                  {{ $t("PoolMineSheet.redeem.caption", { pool: name }) }}
                </div>
              </div>
            </div>
          </div>
        </div>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapWritableState } from "pinia";
import { X as XIcon, Pickaxe as PickaxeIcon } from "lucide-vue-next";
import HashuLogoIcon from "src/components/icons/HashuLogoIcon.vue";
import { useUiStore } from "src/stores/ui";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { cardName } from "src/js/pool-actions";

/**
 * hashu.me: Pools tab > Mine. Two ways to get hashes to the pool the
 * balance shows: point your own miner there, or redeem hash vouchers
 * from a Hashu mine there. The page does both (it emits the choice).
 */
export default defineComponent({
  name: "PoolMineSheet",
  components: { XIcon, PickaxeIcon, HashuLogoIcon },
  emits: ["miner", "redeem"],
  computed: {
    ...mapWritableState(useUiStore, ["showPoolMineSheet"]),
    name(): string {
      return cardName(usePoolAccountsStore().shownCard);
    },
  },
  methods: {
    pick(what: "miner" | "redeem") {
      this.showPoolMineSheet = false;
      this.$emit(what);
    },
  },
});
</script>

<style lang="scss" scoped>
:deep(.q-dialog__backdrop) {
  backdrop-filter: blur(8px);
  background: rgba(0, 0, 0, 0.4) !important;
}

.q-dialog__inner > div {
  border-top-left-radius: 20px !important;
  border-top-right-radius: 20px !important;
  border-bottom-left-radius: 0px !important;
  border-bottom-right-radius: 0px !important;
}

.drawer-card {
  background: #1a1a1a;
}

.action-row {
  background: rgba(255, 255, 255, 0.06);
  border-radius: 12px;
  padding: 12px 16px;
  cursor: pointer;
  transition: background 0.2s ease;

  &:active {
    background: rgba(255, 255, 255, 0.1);
  }
}

.icon-circle {
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.1);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.lucide {
  width: 24px;
  height: 24px;
  color: white;
}

.qcard {
  border-top-left-radius: 20px;
  border-top-right-radius: 20px;
}
</style>
