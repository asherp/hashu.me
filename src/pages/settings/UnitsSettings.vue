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
          <q-item-label
            caption
            v-if="powerCaption(unit)"
            data-testid="speed-power-rate"
            >{{ powerCaption(unit) }}</q-item-label
          >
          <q-item-label caption v-if="unit === 'auto'">{{
            $t("Settings.appearance.speed_unit.auto_now", {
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
  tihPerEhash,
  isDisplayUnit,
  isEnergyDisplayUnit,
  atEfficiency,
  tihToDisplay,
  displayUnitLabel,
  TIH_PER_PIH,
} from "src/js/hashu";
import { MONEY_UNITS, formatSats, toMoneyUnit } from "src/js/money";
import {
  ALL_SPEED_UNITS,
  formatHashrate,
  isPowerUnit,
  isSpeedUnit,
} from "src/js/hashu-redeem";
import { formatJPerTh } from "src/js/energy";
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
      return ["auto", ...ALL_SPEED_UNITS];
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
    /** The active mine's stated J/TH, and its domain; null if none. */
    activeEfficiency(): { jPerTh: number; mine: string } | null {
      const eff = usePriceStore().hashuEfficiency[this.activeMintUrl];
      return eff
        ? { jPerTh: eff.jPerTh, mine: mintHost(this.activeMintUrl) }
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
      return t("energy_rate", {
        mine: eff.mine,
        // In this very unit, not auto scaled: what one of it is worth.
        amount: atEfficiency(
          eff.jPerTh,
          () =>
            `${new Intl.NumberFormat(navigator.language, {
              maximumSignificantDigits: 4,
            }).format(tihToDisplay(TIH_PER_PIH, unit))} ${displayUnitLabel(
              unit
            )}`
        ),
        efficiency: formatJPerTh(eff.jPerTh, navigator.language),
      });
    },
    /** Under a power unit: what 1 TH/s draws at the active mine, or where
     * it applies. "" otherwise. */
    powerCaption(unit: string): string {
      if (!isPowerUnit(unit)) return "";
      const t = (k: string, v?: any) =>
        this.$t(`Settings.appearance.speed_unit.${k}`, v ?? {}) as string;
      const eff = this.activeEfficiency();
      if (!eff) return t("power_unknown");
      return t("power_rate", {
        mine: eff.mine,
        watts: atEfficiency(eff.jPerTh, () =>
          formatHashrate(1e12, unit, navigator.language)
        ),
        efficiency: formatJPerTh(eff.jPerTh, navigator.language),
      });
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
