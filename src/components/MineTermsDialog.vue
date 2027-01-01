<template>
  <q-dialog
    :model-value="!!store.asking"
    @update:model-value="(v: boolean) => !v && store.cancel()"
  >
    <q-card
      class="mine-terms-dialog text-white"
      data-testid="mine-terms-dialog"
    >
      <q-card-section class="q-pb-sm">
        <div class="text-h6">{{ host }}</div>
      </q-card-section>
      <q-card-section class="q-py-none">
        <div
          v-if="loading"
          class="terms-box row items-center justify-center"
          data-testid="mine-terms-loading"
        >
          <q-spinner size="24px" color="grey-6" />
        </div>
        <div
          v-else-if="text"
          class="terms-box"
          tabindex="0"
          data-testid="mine-terms-text"
        >
          {{ text }}
        </div>
        <MineTermsCheck v-model="ticked" :mint-url="mintUrl" class="q-mt-md" />
      </q-card-section>
      <q-card-actions align="right" class="q-pa-md">
        <q-btn flat rounded label="Cancel" @click="store.cancel()" />
        <q-btn
          unelevated
          rounded
          color="primary"
          text-color="black"
          label="Continue"
          :disable="!ticked"
          data-testid="mine-terms-continue"
          @click="store.confirm()"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import axios from "axios";
import MineTermsCheck from "src/components/MineTermsCheck.vue";
import { useMineTermsStore } from "src/stores/mineTerms";
import { getShortUrl } from "src/js/wallet-helpers";
import { plainTerms, termsTextUrl } from "src/js/hashu";

/**
 * hashu.me: before a first buy at a mine, its terms in a scroll box and
 * the box to agree to them. Without the text (another host's terms, or
 * a mine that doesn't serve it) the link alone opens them.
 */
export default defineComponent({
  name: "MineTermsDialog",
  components: { MineTermsCheck },
  data() {
    return { ticked: false, loading: false, text: "" };
  },
  computed: {
    store() {
      return useMineTermsStore();
    },
    mintUrl(): string {
      return this.store.asking?.mintUrl || "";
    },
    host(): string {
      return this.mintUrl ? getShortUrl(this.mintUrl) : "";
    },
  },
  watch: {
    mintUrl: {
      handler(url: string) {
        this.ticked = false;
        this.text = "";
        if (url) this.loadText(url);
      },
      immediate: true,
    },
  },
  methods: {
    async loadText(mintUrl: string) {
      const terms = this.store.termsDue(mintUrl);
      const src = terms ? termsTextUrl(terms, mintUrl) : null;
      if (!src) return;
      this.loading = true;
      try {
        const { data } = await axios.get(src, {
          timeout: 5000,
          responseType: "text",
          transformResponse: (d) => d,
        });
        if (this.mintUrl === mintUrl && typeof data === "string")
          this.text = plainTerms(data);
      } catch (e) {
        console.debug(`No terms text from ${mintUrl}:`, e);
      } finally {
        if (this.mintUrl === mintUrl) this.loading = false;
      }
    },
  },
});
</script>

<style scoped>
.mine-terms-dialog {
  width: 100%;
  max-width: 560px;
}
.terms-box {
  max-height: 45vh;
  min-height: 80px;
  overflow-y: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: 13px;
  line-height: 1.45;
  color: var(--q-color-grey-6, #aaa);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 8px;
  padding: 12px;
}
</style>
