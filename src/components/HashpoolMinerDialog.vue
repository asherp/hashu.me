<template>
  <q-dialog
    v-model="miner.showDialog"
    position="bottom"
    :maximized="$q.screen.lt.sm"
    transition-show="slide-up"
    transition-hide="slide-down"
  >
    <q-card
      class="drawer-card text-white full-width-card q-pb-lg"
      data-testid="hashpool-miner-dialog"
    >
      <q-card-section class="row items-center q-pb-sm">
        <q-btn flat round dense v-close-popup class="q-ml-sm" color="primary">
          <XIcon />
        </q-btn>
        <div class="col text-center">
          <span class="text-h6">{{ $t("HashpoolMinerDialog.title") }}</span>
        </div>
        <div style="width: 40px" />
      </q-card-section>

      <q-card-section class="q-pa-md q-gutter-y-md">
        <div class="text-grey-5 text-body2">
          {{ $t("HashpoolMinerDialog.intro", { mine: host }) }}
        </div>

        <div v-if="fields.length" class="miner-fields">
          <div
            v-for="f in fields"
            :key="f.label"
            class="row items-center no-wrap q-py-xs"
          >
            <div class="text-grey-5 text-caption miner-label">
              {{ f.label }}
            </div>
            <div
              class="col miner-value text-weight-medium"
              :data-testid="`miner-${f.id}`"
            >
              {{ f.value }}
            </div>
            <q-btn
              flat
              dense
              round
              size="sm"
              icon="content_copy"
              :aria-label="$t('HashpoolMinerDialog.copy', { what: f.label })"
              @click="copyText(String(f.value))"
            />
          </div>
        </div>
        <div v-else-if="keyError" class="text-negative text-caption">
          {{ keyError }}
        </div>

        <q-input
          v-model="worker"
          outlined
          rounded
          dense
          :label="$t('HashpoolMinerDialog.worker')"
          :hint="$t('HashpoolMinerDialog.worker_hint')"
          data-testid="miner-worker"
          @change="saveWorker"
        />

        <div class="text-grey-6 text-caption" data-testid="miner-key-note">
          {{
            keyIndex === 0
              ? $t("HashpoolMinerDialog.same_words")
              : $t("HashpoolMinerDialog.rotated_key", { n: keyIndex + 1 })
          }}
        </div>
        <q-btn
          flat
          dense
          no-caps
          color="primary"
          icon="autorenew"
          :label="$t('HashpoolMinerDialog.new_key')"
          :disable="miner.busy || !fields.length"
          data-testid="miner-new-key"
          @click="confirmNewKey"
        />

        <div v-if="summary" class="text-body2" data-testid="miner-summary">
          {{ summary }}
        </div>
        <div
          v-if="miner.error"
          class="text-negative text-caption"
          data-testid="miner-error"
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
          data-testid="miner-collect"
          @click="miner.sync(mintUrl)"
        />
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { X as XIcon } from "lucide-vue-next";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";
import { getShortUrl } from "src/js/wallet-helpers";

type Field = { id: string; label: string; value: string | number };

export default defineComponent({
  name: "HashpoolMinerDialog",
  mixins: [windowMixin],
  components: { XIcon },
  data() {
    return {
      fields: [] as Field[],
      worker: "",
      keyError: "",
    };
  },
  computed: {
    miner() {
      return useHashpoolMinerStore();
    },
    mintUrl(): string {
      return this.miner.dialogMint;
    },
    host(): string {
      return this.mintUrl ? getShortUrl(this.mintUrl) : "";
    },
    /** 0 for the seed's first key (the one Hashpool's wallet uses). */
    keyIndex(): number {
      return this.mintUrl ? this.miner.minerSettings(this.mintUrl).keyIndex : 0;
    },
    summary(): string {
      const c = this.miner.lastCollect;
      const v = this.miner.lastConvert;
      if (!c && !v) return "";
      const parts: string[] = [];
      if (c) {
        parts.push(
          c.minted > 0
            ? this.$t("HashpoolMinerDialog.collected", {
                amount: this.formatCurrency(c.minted, "hash_", true),
              })
            : this.$t("HashpoolMinerDialog.nothing_new")
        );
      }
      if (v && v.msat > 0) {
        parts.push(
          this.$t("HashpoolMinerDialog.converted", {
            amount: this.formatCurrency(v.msat, "msat", true),
          })
        );
      }
      return parts.join(" ");
    },
  },
  watch: {
    "miner.showDialog": {
      immediate: true,
      handler(open: boolean) {
        if (open) this.load();
      },
    },
  },
  methods: {
    async load() {
      if (!this.mintUrl) return;
      this.worker = this.miner.minerSettings(this.mintUrl).worker;
      try {
        const s = await this.miner.stratum(this.mintUrl);
        this.keyError = "";
        this.fields = [
          {
            id: "host",
            label: this.$t("HashpoolMinerDialog.host"),
            value: s.host,
          },
          {
            id: "port",
            label: this.$t("HashpoolMinerDialog.port"),
            value: s.port,
          },
          {
            id: "user",
            label: this.$t("HashpoolMinerDialog.user"),
            value: s.user,
          },
          {
            id: "password",
            label: this.$t("HashpoolMinerDialog.password"),
            value: s.password,
          },
        ];
      } catch (e: any) {
        this.fields = [];
        this.keyError = e?.message || String(e);
      }
    },
    /** Ask, then switch to a fresh mining key. */
    confirmNewKey() {
      this.$q
        .dialog({
          title: this.$t("HashpoolMinerDialog.new_key"),
          message: this.$t("HashpoolMinerDialog.new_key_confirm", {
            mine: this.host,
          }),
          cancel: true,
          persistent: true,
          ok: { label: this.$t("HashpoolMinerDialog.new_key_ok") },
        })
        .onOk(() => this.newKey());
    },
    async newKey() {
      try {
        await this.miner.rotateKey(this.mintUrl);
        await this.load();
        this.notifySuccess(this.$t("HashpoolMinerDialog.new_key_done"));
      } catch (e: any) {
        this.notifyError(e?.message || String(e));
      }
    },
    saveWorker() {
      this.miner.saveSettings(this.mintUrl, { worker: this.worker });
      this.load();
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
