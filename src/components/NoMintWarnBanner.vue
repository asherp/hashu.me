<template>
  <q-card class="q-ma-lg bg-dark q-pa-md">
    <q-card-section>
      <div class="row items-center justify-center">
        <PickaxeIcon :size="50" class="text-primary q-mb-md" />
      </div>
      <div class="row items-center justify-center">
        <div class="text-h6">{{ $t("NoMintWarnBanner.title") }}</div>
      </div>
      <div class="row items-center justify-center">
        <div class="text-subtitle2">
          {{ $t("NoMintWarnBanner.subtitle") }}
        </div>
      </div>
      <div class="row items-center justify-center q-pt-lg">
        <q-btn
          rounded
          color="primary"
          class="q-px-md"
          :label="$t('NoMintWarnBanner.actions.add_mint.label')"
          @click="handleAddMintClick"
        />
      </div>
      <div class="row items-center justify-center q-pt-sm">
        <q-btn
          flat
          rounded
          no-caps
          color="grey-5"
          size="sm"
          data-testid="connect-cashu-mint"
          :label="$t('NoMintWarnBanner.actions.add_cashu_mint.label')"
          @click="handleAddCashuMintClick"
        />
      </div>
      <div class="row items-center justify-center q-pt-sm">
        <q-btn
          outline
          rounded
          color="primary"
          class="q-px-md"
          :label="$t('NoMintWarnBanner.actions.receive.label')"
          @click="handleReceiveEcash"
        />
      </div>
    </q-card-section>
  </q-card>
</template>
<script lang="ts">
import { defineComponent, ref } from "vue";
import { getShortUrl } from "src/js/wallet-helpers";
import { useUiStore } from "src/stores/ui";
import { mapWritableState } from "pinia";
import { useReceiveTokensStore } from "src/stores/receiveTokensStore";
import { EventBus } from "../js/eventBus";
import { sumProofAmounts } from "src/js/proofs";
import { Pickaxe as PickaxeIcon } from "lucide-vue-next";

export default defineComponent({
  name: "NoMintWarnBanner",
  components: { PickaxeIcon },
  mixins: [windowMixin],
  props: {
    proofs: Array,
    activeProofs: Array,
    mints: Array,
    tickerShort: String,
    activeMintUrl: String,
  },
  computed: {
    ...mapWritableState(useUiStore, [
      "tab",
      "expandHistory",
      "showReceiveEcashDrawer",
    ]),
    ...mapWritableState(useReceiveTokensStore, [
      "showReceiveTokens",
      "receiveData",
    ]),
    balance: function () {
      return sumProofAmounts(this.activeProofs.flat());
    },
    getActiveMintUrlShort: function () {
      return getShortUrl(this.activeMintUrl);
    },
    getBalance: function () {
      return sumProofAmounts(this.activeProofs.flat());
    },
  },
  methods: {
    // showReceiveTokensDialog: function () {
    //   this.receiveData.tokensBase64 = "";
    //   this.showReceiveTokens = true;
    // },
    handleReceiveEcash: function () {
      this.showReceiveEcashDrawer = true;
    },
    handleAddMintClick: function () {
      this.expandHistory = true;
      this.tab = "mines";
      EventBus.emit("scrollToAddMintDiv");
    },
    handleAddCashuMintClick: function () {
      this.expandHistory = true;
      this.tab = "mints";
      EventBus.emit("scrollToAddCashuMintDiv");
    },
  },
});
</script>
<style scoped>
.q-dialog__inner {
  height: 100%;
  width: 100%;
  margin: 0; /* Align dialog to cover the entire viewport */
}

.q-card {
  border-radius: 20px;
  display: flex;
  flex-direction: column;
  border: 2px solid var(--q-primary);
}
</style>
