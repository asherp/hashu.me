<template>
  <div class="q-pa-md flex flex-center">
    <div class="text-center">
      <q-icon name="gavel" size="4em" color="primary" />
      <h2 class="text-center q-mt-xl">{{ $t("WelcomeSlide4.title") }}</h2>
      <q-expansion-item
        :label="$t('WelcomeSlide4.actions.more.label')"
        class="q-mt-sm"
      >
        <div
          class="text-left q-mt-sm"
          style="
            max-height: 350px;
            max-width: 90%;
            overflow-y: auto;
            margin: 0 auto;
          "
        >
          <WalletTermsText />
        </div>
      </q-expansion-item>
      <q-checkbox
        v-model="welcomeStore.termsAccepted"
        :label="$t('WelcomeSlide4.inputs.checkbox.label')"
        class="q-mt-md"
      />
    </div>
  </div>
</template>

<script lang="ts">
import { useWelcomeStore } from "src/stores/welcome";
import { useQuasar } from "quasar";
import WalletTermsText from "src/components/WalletTermsText.vue";

export default {
  name: "WelcomeSlide4",
  components: { WalletTermsText },
  setup() {
    const welcomeStore = useWelcomeStore();
    const $q = useQuasar();

    const acceptTerms = () => {
      welcomeStore.acceptTerms();
      welcomeStore.closeWelcome();
    };

    return {
      welcomeStore,
      acceptTerms,
    };
  },
};
</script>

<style scoped>
h2 {
  font-weight: bold;
}
p {
  font-size: 0.82rem;
  color: #c6c6c6;
}

/* Unified content width for consistency with other slides */
.q-pa-md .text-center,
.q-pa-md .q-expansion-item,
.q-pa-md .q-checkbox {
  max-width: 500px;
  width: 100%;
  margin-left: auto;
  margin-right: auto;
}
</style>
