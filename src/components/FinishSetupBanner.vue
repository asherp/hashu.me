<template>
  <q-card
    v-if="show"
    flat
    bordered
    class="q-mx-md q-pa-sm text-left"
    data-testid="finish-setup-banner"
  >
    <q-card-section class="q-pb-sm">
      <div class="row items-center no-wrap">
        <q-icon name="key" color="warning" size="sm" class="q-mr-sm" />
        <div class="text-subtitle1">{{ $t("FinishSetupBanner.title") }}</div>
      </div>
      <div class="text-caption text-grey-5 q-mt-xs">
        {{ $t("FinishSetupBanner.caption") }}
      </div>
    </q-card-section>
    <q-card-actions align="right" class="q-pt-none">
      <q-btn
        flat
        no-caps
        color="primary"
        data-testid="finish-setup"
        :label="$t('FinishSetupBanner.action')"
        @click="finish"
      />
    </q-card-actions>
  </q-card>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapState } from "pinia";
import { useWelcomeStore } from "src/stores/welcome";
import { useUiStore } from "src/stores/ui";
import { useMineTermsStore } from "src/stores/mineTerms";

/**
 * hashu.me: a wallet made at a mine's checkout skipped onboarding. This
 * asks it to back up its seed and pick a pool, once buying is done.
 */
export default defineComponent({
  name: "FinishSetupBanner",
  computed: {
    ...mapState(useWelcomeStore, ["setupDeferred"]),
    ...mapState(useUiStore, ["showCreateInvoiceDialog"]),
    ...mapState(useMineTermsStore, ["asking"]),
    show(): boolean {
      return (
        this.setupDeferred && !this.showCreateInvoiceDialog && !this.asking
      );
    },
  },
  methods: {
    finish() {
      useWelcomeStore().resumeSetup();
      this.$router.push("/welcome");
    },
  },
});
</script>
