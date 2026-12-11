<template>
  <q-dialog
    v-model="showPoolMineDialog"
    position="bottom"
    :maximized="$q.screen.lt.sm"
    transition-show="slide-up"
    transition-hide="slide-down"
  >
    <q-card
      class="drawer-card text-white full-width-card q-pb-lg"
      data-testid="pool-mine-dialog"
    >
      <q-card-section class="row items-center q-pb-sm">
        <q-btn flat round dense v-close-popup class="q-ml-sm" color="primary">
          <XIcon />
        </q-btn>
        <div class="col text-center">
          <span class="text-h6">{{ $t("PoolMineDialog.title") }}</span>
        </div>
        <div style="width: 40px" />
      </q-card-section>

      <q-card-section class="q-pa-md q-gutter-y-md">
        <div class="text-grey-5 text-body2">
          {{ $t("PoolMineDialog.intro", { pool: name }) }}
        </div>

        <div v-if="fields.length" class="miner-fields">
          <div
            v-for="f in fields"
            :key="f.id"
            class="row items-center no-wrap q-py-xs"
          >
            <div class="text-grey-5 text-caption miner-label">
              {{ f.label }}
            </div>
            <div
              class="col miner-value text-weight-medium"
              :data-testid="`pool-mine-${f.id}`"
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
        <div
          v-else
          class="text-negative text-caption"
          data-testid="pool-mine-no-url"
        >
          {{ $t("PoolMineDialog.no_url") }}
        </div>

        <div
          v-if="fields.length && !setup.user"
          class="text-grey-5 text-caption"
          data-testid="pool-mine-no-user"
        >
          {{ $t("PoolMineDialog.no_user", { pool: name }) }}
        </div>
        <div
          v-if="setup.parts?.tls"
          class="text-grey-6 text-caption"
          data-testid="pool-mine-tls"
        >
          {{ $t("PoolMineDialog.tls") }}
        </div>
        <div
          v-if="setup.parts?.v2"
          class="text-grey-6 text-caption"
          data-testid="pool-mine-v2"
        >
          {{ $t("PoolMineDialog.v2") }}
        </div>
        <div class="text-grey-6 text-caption">
          {{ $t("PoolMineDialog.not_counted") }}
        </div>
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
import { type MineSetup, cardName, mineSetup } from "src/js/pool-actions";

type Field = { id: string; label: string; value: string | number };

/**
 * hashu.me: Pools tab > Mine, for a pool that isn't a Hashpool mine: the
 * stratum settings to type into a miner so it mines at the pool the
 * balance shows, with the username this wallet redeems there as.
 */
export default defineComponent({
  name: "PoolMineDialog",
  mixins: [windowMixin],
  components: { XIcon },
  computed: {
    ...mapWritableState(useUiStore, ["showPoolMineDialog"]),
    card() {
      return usePoolAccountsStore().shownCard;
    },
    name(): string {
      return cardName(this.card);
    },
    setup(): MineSetup {
      return this.card ? mineSetup(this.card) : { parts: null, user: "" };
    },
    fields(): Field[] {
      const p = this.setup.parts;
      if (!p) return [];
      const t = (k: string) => this.$t(`HashpoolMinerDialog.${k}`);
      const out: Field[] = [
        { id: "url", label: this.$t("PoolMineDialog.url"), value: p.url },
        { id: "host", label: t("host"), value: p.host },
      ];
      if (p.port !== null) {
        out.push({ id: "port", label: t("port"), value: p.port });
      }
      if (this.setup.user) {
        out.push({ id: "user", label: t("user"), value: this.setup.user });
      }
      out.push({ id: "password", label: t("password"), value: "x" });
      return out;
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
