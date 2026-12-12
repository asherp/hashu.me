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
        <q-btn
          v-if="row.swapTih && swapMine"
          flat
          dense
          no-caps
          size="sm"
          color="primary"
          :loading="swapping === row.unit"
          :disable="
            !!swapping ||
            !!converting ||
            !swapTih(row) ||
            swapTih(row) < swapMin
          "
          :label="$t('HashpoolShares.swap')"
          data-testid="hashpool-swap"
          @click="confirmSwap(row)"
        />
        <div
          v-if="row.swapTih && swapMine && swapTih(row) < row.swapTih"
          class="text-caption text-grey-6 q-ml-auto"
          style="max-width: 180px"
          data-testid="hashpool-swap-stock"
        >
          {{
            $t("HashpoolShares.swap_stock", {
              tih: tihLabel(swapStock?.availableTih || 0),
              mine: host(swapMine),
            })
          }}
        </div>
        <div
          v-else-if="row.swapTih && swapMine && row.swapTih < swapMin"
          class="text-caption text-grey-6 q-ml-auto"
          style="max-width: 180px"
          data-testid="hashpool-swap-min"
        >
          {{
            $t("HashpoolShares.swap_below_min", {
              min: tihLabel(swapMin),
              mine: host(swapMine),
            })
          }}
        </div>
      </div>
    </div>
    <!-- Auto-convert to sats: the same setting as Settings > Pool's auto-convert -->
    <q-item
      tag="label"
      dense
      class="q-px-md q-py-xs"
      data-testid="hashpool-autoswap"
    >
      <q-item-section class="text-left">
        <q-item-label>{{ $t("HashpoolShares.autoswap.label") }}</q-item-label>
        <q-item-label caption class="text-grey-6">{{
          $t("HashpoolShares.autoswap.caption")
        }}</q-item-label>
      </q-item-section>
      <q-item-section side>
        <q-toggle
          v-model="hashpoolAutoConvert"
          color="primary"
          dense
          data-testid="hashpool-autoswap-toggle"
        />
      </q-item-section>
    </q-item>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapWritableState } from "pinia";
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
import { formatTih, UNIT_TIH } from "src/js/hashu";
import { minesTaking, swappableEhash, tihForEhash } from "src/js/ehash-swap";
import { useSettingsStore } from "src/stores/settings";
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
  /** TiH a Hashu mine gives for it (1:1 by work), null: no scale. */
  swapTih: number | null;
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
    return { converting: "", swapping: "" };
  },
  computed: {
    ...mapWritableState(useSettingsStore, ["hashpoolAutoConvert"]),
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
          swapTih: tihForEhash(amount, epoch?.share_scale),
        });
      }
      return rows;
    },
    /** The Hashu mine in this wallet that takes this pool's ehash: the
     * active one if it does, else the first. Empty: none does. */
    swapMine(): string {
      const price = usePriceStore();
      const mines = minesTaking(price.hashuEhashMints, this.mintUrl);
      const active = useMintsStore().activeMintUrl;
      return mines.includes(active) ? active : mines[0] || "";
    },
    /** That mine's smallest purchase, which a swap must reach. */
    swapMin(): number {
      return this.swapStock?.minBuyTih || 0;
    },
    /** What that mine has for sale now (its published stock). */
    swapStock(): {
      availableTih: number | null;
      maxTih?: number;
      minBuyTih?: number;
    } | null {
      return usePriceStore().hashuStock[this.swapMine] || null;
    },
  },
  watch: {
    mintUrl: {
      immediate: true,
      handler(url: string) {
        if (!url) return;
        useHashpoolStore().refresh(url);
        // Seeing the pool card is enough for auto-convert to run: it used
        // to wait for this pool to become the wallet's active mine.
        useHashpoolMinerStore().autoSync(url);
      },
    },
    /** Turned on here or in Settings: convert what is already paid now. */
    hashpoolAutoConvert(on: boolean) {
      if (on && this.mintUrl)
        useHashpoolMinerStore().autoSync(this.mintUrl, true);
    },
  },
  mounted() {
    // Which Hashu mines in this wallet take ehash (their published info).
    const price = usePriceStore();
    for (const m of useMintsStore().mints) {
      if (m.url === this.mintUrl) continue;
      if (m.keysets?.some((k: any) => k.unit === UNIT_TIH)) {
        price.fetchHashuInfo(m.url);
      }
    }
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
    host(url: string): string {
      return url.replace(/^https?:\/\//, "").replace(/\/+$/, "");
    },
    /** Ehash of `row` the mine can take now: no more than its stock. */
    swapEhash(row: Row): number {
      if (!row.swapTih) return 0;
      const s = this.swapStock;
      return swappableEhash(
        row.amount,
        row.swapTih / row.amount,
        s?.availableTih,
        s?.maxTih
      );
    },
    /** The TiH that swap buys. */
    swapTih(row: Row): number {
      if (!row.swapTih) return 0;
      return this.swapEhash(row) * (row.swapTih / row.amount);
    },
    tihLabel(tih: number): string {
      return formatTih(tih, this.$i18n.locale, useSettingsStore().hashuUnit);
    },
    confirmSwap(row: Row) {
      const mine = this.swapMine;
      const tih = this.swapTih(row);
      if (!mine || !tih) return;
      this.$q
        .dialog({
          title: this.$t("HashpoolShares.swap_title"),
          message: this.$t("HashpoolShares.swap_message", {
            ehash: this.swapEhash(row).toLocaleString(this.$i18n.locale),
            day: row.label,
            tih: this.tihLabel(tih),
            mine: this.host(mine),
            pool: this.host(this.mintUrl),
          }),
          cancel: { flat: true, noCaps: true },
          ok: {
            label: this.$t("HashpoolShares.swap_ok"),
            flat: true,
            noCaps: true,
          },
        })
        .onOk(() => this.swap(row.unit, mine));
    },
    async swap(unit: string, mine: string) {
      this.swapping = unit;
      try {
        const tih = await useHashpoolMinerStore().swapForTih(
          this.mintUrl,
          unit,
          mine
        );
        notifySuccess(
          this.$t("HashpoolShares.swapped", {
            tih: this.tihLabel(tih),
            mine: this.host(mine),
          })
        );
      } catch (e: any) {
        notifyError(e?.message || String(e));
      } finally {
        this.swapping = "";
      }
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
