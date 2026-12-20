<template>
  <!-- hashu.me: units get their own page, opened from the burger menu -->
  <SettingsPageShell :title="$t('Settings.menu.units.title')">
    <!-- hashu.me: unit system (like metric/imperial). The speed unit goes
         with it; each system keeps its own unit and Auto scale. -->
    <SettingsSection :title="$t('Settings.appearance.unit_system.title')">
      <q-item
        v-for="sys in unitSystems"
        :key="sys"
        clickable
        data-testid="unit-system"
        :data-unit="sys"
        @click="setUnitSystem(sys)"
        :active="hashuUnitSystem === sys"
        active-class="text-weight-bold text-primary"
      >
        <q-item-section avatar>
          <q-icon
            :color="hashuUnitSystem === sys ? 'primary' : 'grey'"
            :name="
              hashuUnitSystem === sys
                ? 'check_circle'
                : 'radio_button_unchecked'
            "
          />
        </q-item-section>
        <q-item-section>
          <q-item-label>{{
            $t(`Settings.appearance.unit_system.${sys}.label`)
          }}</q-item-label>
          <q-item-label caption>{{
            $t(`Settings.appearance.unit_system.${sys}.caption`)
          }}</q-item-label>
        </q-item-section>
      </q-item>
    </SettingsSection>

    <!-- hashu.me: display unit for TiH vouchers, within the system -->
    <SettingsSection
      :title="$t('Settings.appearance.hashu_unit.title')"
      :caption="$t('Settings.appearance.hashu_unit.description')"
    >
      <q-item tag="label">
        <q-item-section>
          <q-item-label>{{
            $t("Settings.appearance.hashu_unit.auto_scale.toggle")
          }}</q-item-label>
          <q-item-label caption>{{
            $t("Settings.appearance.hashu_unit.auto_scale.description")
          }}</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-toggle
            v-model="hashuAutoScaleUnit"
            color="primary"
            data-testid="hashu-auto-scale"
          />
        </q-item-section>
      </q-item>
      <q-item
        v-for="unit in hashuDisplayUnits"
        :key="unit"
        clickable
        data-testid="hashu-display-unit"
        :data-unit="unit"
        @click="hashuDisplayUnit = unit"
        :active="hashuDisplayUnit === unit"
        active-class="text-weight-bold text-primary"
      >
        <q-item-section avatar>
          <q-icon
            :color="hashuDisplayUnit === unit ? 'primary' : 'grey'"
            :name="
              hashuDisplayUnit === unit
                ? 'check_circle'
                : 'radio_button_unchecked'
            "
          />
        </q-item-section>
        <q-item-section>
          <q-item-label>{{
            $t(`Settings.appearance.hashu_unit.units.${unit}`)
          }}</q-item-label>
          <q-item-label
            caption
            v-if="energyCaption(unit)"
            data-testid="hashu-energy-rate"
            >{{ energyCaption(unit) }}</q-item-label
          >
        </q-item-section>
      </q-item>
      <!-- Each ehash pool defines its own ehash (Hashpool per day), so
           ehash is picked per pool and its size read there, never assumed -->
      <q-item
        v-for="row in hashuUnitSystem === 'binary' ? ehashRows : []"
        :key="row.url || 'none'"
        clickable
        data-testid="hashu-display-unit"
        data-unit="EHASH"
        :data-mint="row.url"
        :disable="!row.url"
        @click="pickEhash(row.url)"
        :active="row.active"
        active-class="text-weight-bold text-primary"
      >
        <q-item-section avatar>
          <q-icon
            :color="row.active ? 'primary' : 'grey'"
            :name="row.active ? 'check_circle' : 'radio_button_unchecked'"
          />
        </q-item-section>
        <q-item-section>
          <q-item-label>{{ row.label }}</q-item-label>
          <q-item-label caption data-testid="hashu-ehash-rate">{{
            row.caption
          }}</q-item-label>
        </q-item-section>
      </q-item>
      <!-- Energy units where a mine states no J/TH: an assumed figure,
           and everything worked out from it is marked "*" -->
      <q-item v-if="hashuUnitSystem === 'energy'">
        <q-item-section>
          <q-input
            v-model="assumedJPerTh"
            type="number"
            inputmode="decimal"
            min="0"
            dense
            outlined
            clearable
            :label="$t('Settings.appearance.hashu_unit.assumed.label')"
            :hint="$t('Settings.appearance.hashu_unit.assumed.hint')"
            suffix="J/TH"
            data-testid="hashu-assumed-efficiency"
          />
        </q-item-section>
      </q-item>
      <q-item dense>
        <q-item-section>
          <q-item-label caption data-testid="speed-now">{{
            $t("Settings.appearance.unit_system.speed", {
              unit: hashuRateUnit,
            })
          }}</q-item-label>
        </q-item-section>
      </q-item>
    </SettingsSection>

    <!-- hashu.me: monetary unit, replaces Cashu.me's ₿ symbol toggle -->
    <SettingsSection
      :title="$t('Settings.appearance.money_unit.title')"
      :caption="$t('Settings.appearance.money_unit.description')"
    >
      <q-item
        v-for="unit in moneyUnits"
        :key="unit"
        clickable
        data-testid="money-unit"
        :data-unit="unit"
        @click="moneyUnit = unit"
        :active="activeMoneyUnit === unit"
        active-class="text-weight-bold text-primary"
      >
        <q-item-section avatar>
          <q-icon
            :color="activeMoneyUnit === unit ? 'primary' : 'grey'"
            :name="
              activeMoneyUnit === unit
                ? 'check_circle'
                : 'radio_button_unchecked'
            "
          />
        </q-item-section>
        <q-item-section>
          <q-item-label>{{
            $t(`Settings.appearance.money_unit.units.${unit}`)
          }}</q-item-label>
          <q-item-label caption>{{ moneyUnitExample(unit) }}</q-item-label>
          <q-item-label caption v-if="unit === 'usd'">{{
            $t("Settings.appearance.money_unit.usd_source")
          }}</q-item-label>
        </q-item-section>
      </q-item>
    </SettingsSection>
  </SettingsPageShell>
</template>

<script lang="ts">
import {
  DEFAULT_DISPLAY_UNIT,
  ALL_DISPLAY_UNITS,
  formatHashprice,
  formatTih,
  ASSUMED_MARK,
  tihPerEhash,
  isDisplayUnit,
  isEnergyDisplayUnit,
  atEfficiency,
  tihToDisplay,
  displayUnitLabel,
  TIH_PER_PIH,
  ALL_UNIT_SYSTEMS,
  UNIT_SYSTEMS,
} from "src/js/hashu";
import { MONEY_UNITS, formatSats, toMoneyUnit } from "src/js/money";
import { formatJPerTh } from "src/js/energy";
import { defineComponent } from "vue";
import { mapActions, mapState, mapWritableState } from "pinia";
import { useSettingsStore } from "src/stores/settings";
import { useMintsStore } from "src/stores/mints";
import { useHashpoolStore } from "src/stores/hashpool";
import { usePriceStore } from "src/stores/price";
import SettingsPageShell from "./SettingsPageShell.vue";
import SettingsSection from "./SettingsSection.vue";

/** A mint named by its domain (mint.hashpool.dev), as the wallet does. */
function mintHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export default defineComponent({
  name: "UnitsSettings",
  components: {
    SettingsPageShell,
    SettingsSection,
  },
  computed: {
    ...mapWritableState(useSettingsStore, [
      "moneyUnit",
      "hashuDisplayUnit",
      "hashuEhashMint",
      "hashuAutoScaleUnit",
    ]),
    ...mapState(useSettingsStore, ["hashuRateUnit", "hashuUnitSystem"]),
    /** J/TH assumed where a mine states none; "" for none. */
    assumedJPerTh: {
      get(): string {
        return useSettingsStore().hashuAssumedJPerTh;
      },
      set(v: string | number | null) {
        const n = Number(v);
        useSettingsStore().hashuAssumedJPerTh =
          v != null && v !== "" && Number.isFinite(n) && n > 0 ? String(n) : "";
      },
    },
    ...mapState(useMintsStore, ["activeMintUrl"]),
    ...mapState(usePriceStore, ["hashuPrices"]),
    moneyUnits() {
      return MONEY_UNITS;
    },
    activeMoneyUnit() {
      return toMoneyUnit(this.moneyUnit);
    },
    unitSystems() {
      return ALL_UNIT_SYSTEMS;
    },
    /** The hash units of the system in use. */
    hashuDisplayUnits() {
      return UNIT_SYSTEMS[this.hashuUnitSystem];
    },
    /**
     * One ehash row per ehash pool in the wallet, named by its domain,
     * with that pool's size today; a single disabled row when there is
     * none.
     */
    ehashRows(): {
      url: string;
      label: string;
      caption: string;
      active: boolean;
    }[] {
      const hashpool = useHashpoolStore();
      const t = (k: string, v?: any) =>
        this.$t(`Settings.appearance.hashu_unit.${k}`, v ?? {});
      if (!hashpool.ehashMints.length) {
        return [
          {
            url: "",
            label: t("units.EHASH"),
            caption: t("ehash_unknown"),
            active: false,
          },
        ];
      }
      return hashpool.ehashMints.map((url) => {
        const per = tihPerEhash(hashpool.ehashShareScaleAt(url));
        return {
          url,
          label: t("ehash_at", { pool: mintHost(url) }),
          caption:
            per === null
              ? t("ehash_not_known")
              : t("ehash_rate", {
                  tih: formatTih(per, navigator.language, "TiH"),
                }),
          active:
            this.hashuDisplayUnit === "EHASH" && hashpool.ehashMint === url,
        };
      });
    },
  },
  methods: {
    ...mapActions(useSettingsStore, ["setUnitSystem"]),
    /** Count in ehash as this pool defines it. */
    pickEhash(url: string) {
      if (!url) return;
      this.hashuEhashMint = url;
      this.hashuDisplayUnit = "EHASH";
      useHashpoolStore()
        .refresh(url)
        .catch(() => {});
    },
    /** The active mine's stated J/TH (else the assumed one, `assumed`),
     * and its domain; null if neither. */
    activeEfficiency(): {
      jPerTh: number;
      mine: string;
      assumed: boolean;
    } | null {
      const mine = mintHost(this.activeMintUrl);
      const eff = usePriceStore().hashuEfficiency[this.activeMintUrl];
      if (eff) return { jPerTh: eff.jPerTh, mine, assumed: false };
      const n = Number(this.assumedJPerTh);
      return this.assumedJPerTh && n > 0
        ? { jPerTh: n, mine, assumed: true }
        : null;
    },
    /** Under an energy unit: what 1 PiH is at the active mine, or where
     * it applies when that mine states no efficiency. "" otherwise. */
    energyCaption(unit: string): string {
      if (!isEnergyDisplayUnit(unit)) return "";
      const t = (k: string, v?: any) =>
        this.$t(`Settings.appearance.hashu_unit.${k}`, v ?? {}) as string;
      const eff = this.activeEfficiency();
      if (!eff) return t("energy_unknown");
      return t(eff.assumed ? "energy_rate_assumed" : "energy_rate", {
        mine: eff.mine,
        // In this very unit, not auto scaled: what one of it is worth.
        amount: atEfficiency(
          eff.jPerTh,
          () =>
            `${new Intl.NumberFormat(navigator.language, {
              maximumSignificantDigits: 4,
            }).format(tihToDisplay(TIH_PER_PIH, unit))} ${displayUnitLabel(
              unit
            )}${eff.assumed ? ASSUMED_MARK : ""}`
        ),
        efficiency: formatJPerTh(eff.jPerTh, navigator.language),
      });
    },
    /** "1,234 sat · 46 sats/THd": an amount, and the active mint's price if known. */
    moneyUnitExample(unit) {
      const money = {
        ...usePriceStore().money(this.activeMintUrl),
        unit,
      };
      const amount = formatSats(1234, money, navigator.language);
      const msat = this.hashuPrices[this.activeMintUrl]?.msatPerPih;
      if (!msat) return amount;
      const hashUnit = isDisplayUnit(this.hashuDisplayUnit)
        ? this.hashuDisplayUnit
        : DEFAULT_DISPLAY_UNIT;
      return `${amount} · ${formatHashprice(
        msat,
        hashUnit,
        navigator.language,
        money
      )}`;
    },
  },
});
</script>
