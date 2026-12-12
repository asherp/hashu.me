<template>
  <!-- hashu.me: units get their own page, next to Pool on the Settings menu -->
  <SettingsPageShell :title="$t('Settings.menu.units.title')">
    <!-- hashu.me: display unit for TiH vouchers -->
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
        </q-item-section>
      </q-item>
      <!-- Each ehash pool defines its own ehash (Hashpool per day), so
           ehash is picked per pool and its size read there, never assumed -->
      <q-item
        v-for="row in ehashRows"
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
    </SettingsSection>

    <!-- hashu.me: speed unit for hashrates; Auto follows the hash unit -->
    <SettingsSection
      :title="$t('Settings.appearance.speed_unit.title')"
      :caption="$t('Settings.appearance.speed_unit.description')"
    >
      <q-item tag="label">
        <q-item-section>
          <q-item-label>{{
            $t("Settings.appearance.speed_unit.auto_scale.toggle")
          }}</q-item-label>
          <q-item-label caption>{{
            $t("Settings.appearance.speed_unit.auto_scale.description")
          }}</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-toggle
            v-model="hashuAutoScaleSpeed"
            color="primary"
            data-testid="speed-auto-scale"
          />
        </q-item-section>
      </q-item>
      <q-item
        v-for="unit in speedUnits"
        :key="unit"
        clickable
        data-testid="speed-unit"
        :data-unit="unit"
        @click="hashuSpeedUnit = unit"
        :active="activeSpeedUnit === unit"
        active-class="text-weight-bold text-primary"
      >
        <q-item-section avatar>
          <q-icon
            :color="activeSpeedUnit === unit ? 'primary' : 'grey'"
            :name="
              activeSpeedUnit === unit
                ? 'check_circle'
                : 'radio_button_unchecked'
            "
          />
        </q-item-section>
        <q-item-section>
          <q-item-label>{{
            $t(`Settings.appearance.speed_unit.units.${unitKey(unit)}`)
          }}</q-item-label>
          <q-item-label caption v-if="unit === 'auto'">{{
            $t("Settings.appearance.speed_unit.auto_now", {
              unit: hashuRateUnit,
            })
          }}</q-item-label>
        </q-item-section>
      </q-item>
    </SettingsSection>

    <!-- hashu.me: energy (J, Wh) and power (W), only where a mine
         states its rigs' efficiency -->
    <SettingsSection
      :title="$t('Settings.appearance.energy_unit.title')"
      :caption="$t('Settings.appearance.energy_unit.description')"
    >
      <q-item
        v-for="unit in energyUnits"
        :key="unit"
        clickable
        data-testid="energy-unit"
        :data-unit="unit"
        @click="hashuEnergyUnit = unit"
        :active="activeEnergyUnit === unit"
        active-class="text-weight-bold text-primary"
      >
        <q-item-section avatar>
          <q-icon
            :color="activeEnergyUnit === unit ? 'primary' : 'grey'"
            :name="
              activeEnergyUnit === unit
                ? 'check_circle'
                : 'radio_button_unchecked'
            "
          />
        </q-item-section>
        <q-item-section>
          <q-item-label>{{
            $t(`Settings.appearance.energy_unit.units.${unit}`)
          }}</q-item-label>
          <q-item-label caption v-if="unit !== 'off'">{{
            energyExample(unit)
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
  tihPerEhash,
  isDisplayUnit,
  TIH_PER_PIH,
} from "src/js/hashu";
import {
  ENERGY_UNITS,
  formatEnergy,
  isEnergyUnit,
  tihToJoules,
  type EnergyUnit,
} from "src/js/energy";
import { MONEY_UNITS, formatSats, toMoneyUnit } from "src/js/money";
import { SPEED_UNITS, isSpeedUnit } from "src/js/hashu-redeem";
import { defineComponent } from "vue";
import { mapState, mapWritableState } from "pinia";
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
      "hashuSpeedUnit",
      "hashuAutoScaleSpeed",
      "hashuEnergyUnit",
    ]),
    ...mapState(useSettingsStore, ["hashuRateUnit"]),
    ...mapState(useMintsStore, ["activeMintUrl"]),
    ...mapState(usePriceStore, ["hashuPrices"]),
    moneyUnits() {
      return MONEY_UNITS;
    },
    activeMoneyUnit() {
      return toMoneyUnit(this.moneyUnit);
    },
    hashuDisplayUnits() {
      return ALL_DISPLAY_UNITS.filter((u) => u !== "EHASH");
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
    speedUnits(): string[] {
      return ["auto", ...Object.keys(SPEED_UNITS)];
    },
    energyUnits(): EnergyUnit[] {
      return ENERGY_UNITS;
    },
    activeEnergyUnit(): EnergyUnit {
      return isEnergyUnit(this.hashuEnergyUnit) ? this.hashuEnergyUnit : "off";
    },
    activeSpeedUnit(): string {
      return isSpeedUnit(this.hashuSpeedUnit) ? this.hashuSpeedUnit : "auto";
    },
  },
  methods: {
    /** Count in ehash as this pool defines it. */
    pickEhash(url: string) {
      if (!url) return;
      this.hashuEhashMint = url;
      this.hashuDisplayUnit = "EHASH";
      useHashpoolStore()
        .refresh(url)
        .catch(() => {});
    },
    /** A worked example: 1 EiH at 20 J/TH in the family. */
    energyExample(unit: "J" | "Wh"): string {
      return this.$t("Settings.appearance.energy_unit.example", {
        amount: formatEnergy(
          tihToJoules(TIH_PER_PIH * TIH_PER_PIH, 20),
          unit,
          navigator.language
        ),
      }) as string;
    },
    /** i18n key of a speed unit ("TiH/s" -> "TiH"). */
    unitKey(unit: string): string {
      return unit.replace("/s", "");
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
