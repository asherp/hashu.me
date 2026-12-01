<template>
  <div
    class="hashpool-shares epoch-balances--embedded"
    data-testid="hashpool-shares"
  >
    <div
      v-if="!rows.length"
      class="text-caption text-grey-6 q-px-md q-py-xs"
      data-testid="hashpool-shares-empty"
    >
      {{ $t("HashpoolShares.empty") }}
    </div>
    <div
      v-for="row in rows"
      :key="row.unit"
      class="row items-center no-wrap q-px-md q-py-xs"
      :data-testid="`hashpool-epoch-${row.stage}`"
    >
      <PickaxeIcon :size="16" class="q-mr-sm text-grey-6" />
      <div class="col text-left">
        <div class="text-weight-medium">{{ row.label }}</div>
        <div class="text-caption text-grey-6">
          {{ $t(`HashpoolShares.stage.${row.stage}`) }}
        </div>
      </div>
      <div class="text-right q-ml-sm">
        <div class="text-weight-bold">
          {{ formatCurrency(row.amount, row.unit) }}
        </div>
        <div v-if="row.msat > 0" class="text-caption text-grey-6">
          ≈ {{ estimate(row.msat) }}
        </div>
        <q-btn
          v-if="row.stage === 'paid'"
          flat
          dense
          no-caps
          size="sm"
          color="primary"
          :loading="converting === row.unit"
          :disable="!!converting"
          :label="$t('HashpoolShares.convert')"
          data-testid="hashpool-convert"
          @click="convert(row.unit)"
        />
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { Pickaxe as PickaxeIcon } from "lucide-vue-next";
import { useMintsStore } from "src/stores/mints";
import { useHashpoolStore } from "src/stores/hashpool";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";
import {
  compareShareUnits,
  epochForUnit,
  epochLabel,
  epochStage,
  isShareUnit,
} from "src/js/hashpool";
import { notifyError, notifySuccess } from "src/js/notify";
import { formatMsatAmount } from "src/js/money";
import { usePriceStore } from "src/stores/price";
import { useUiStore } from "src/stores/ui";

type Row = {
  unit: string;
  label: string;
  stage: "mining" | "waiting" | "paid" | "unknown";
  amount: number;
  msat: number;
};

/** A Hashpool mine's shares, one row per epoch, with paid ones convertible. */
export default defineComponent({
  name: "HashpoolEpochShares",
  mixins: [windowMixin],
  components: { PickaxeIcon },
  props: {
    mintUrl: { type: String, required: true },
  },
  data() {
    return { converting: "" };
  },
  computed: {
    rows(): Row[] {
      const mints = useMintsStore();
      const hashpool = useHashpoolStore();
      const mint = mints.mints.find((m) => m.url === this.mintUrl);
      if (!mint) return [];
      const epochs = hashpool.epochs(this.mintUrl);
      const units = [
        ...new Set(mint.keysets.map((k) => k.unit).filter(isShareUnit)),
      ].sort(compareShareUnits);
      const rows: Row[] = [];
      for (const unit of units) {
        const amount = mints
          .mintUnitProofs(mint, unit)
          .reduce((s: number, p: any) => s + Number(p.amount), 0);
        if (amount <= 0) continue;
        const epoch = epochForUnit(unit, epochs);
        rows.push({
          unit,
          label: epochLabel(unit, epochs, this.$i18n.locale),
          stage: epoch ? epochStage(epoch) : "unknown",
          amount,
          msat: hashpool.estimateMsat(this.mintUrl, unit, amount),
        });
      }
      return rows;
    },
  },
  watch: {
    mintUrl: {
      immediate: true,
      handler(url: string) {
        if (url) useHashpoolStore().refresh(url);
      },
    },
  },
  methods: {
    /** A paid epoch's rough worth, rounded, in the Monetary unit. */
    estimate(msat: number): string {
      if (useUiStore().hideBalance) return "****";
      return formatMsatAmount(
        msat,
        usePriceStore().money(),
        navigator.language
      );
    },
    async convert(unit: string) {
      this.converting = unit;
      try {
        const msat = await useHashpoolMinerStore().convertEpoch(
          this.mintUrl,
          unit
        );
        notifySuccess(
          this.$t("HashpoolShares.converted", {
            amount: this.formatBalance(msat, "msat", true),
          })
        );
      } catch (e: any) {
        notifyError(e?.message || String(e));
      } finally {
        this.converting = "";
      }
    },
  },
});
</script>
