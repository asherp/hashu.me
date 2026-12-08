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
        :disable="unit === 'EHASH' && ehashTihNow === null"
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
          <!-- Hashpool sets ehash's size per day: read, never assumed -->
          <q-item-label
            v-if="unit === 'EHASH'"
            caption
            data-testid="hashu-ehash-rate"
            >{{ ehashCaption }}</q-item-label
          >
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
  ehashTih,
  formatHashprice,
  formatTih,
  isDisplayUnit,
} from "src/js/hashu";
import { MONEY_UNITS, formatSats, toMoneyUnit } from "src/js/money";
import { SPEED_UNITS, isSpeedUnit } from "src/js/hashu-redeem";
import { defineComponent } from "vue";
import { mapState, mapWritableState } from "pinia";
import { useSettingsStore } from "src/stores/settings";
import { useMintsStore } from "src/stores/mints";
import { usePriceStore } from "src/stores/price";
import SettingsPageShell from "./SettingsPageShell.vue";
import SettingsSection from "./SettingsSection.vue";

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
      return ALL_DISPLAY_UNITS;
    },
    /** TiH in one ehash today, null while no Hashpool day says. */
    ehashTihNow(): number | null {
      return ehashTih();
    },
    ehashCaption(): string {
      const tih = this.ehashTihNow;
      if (tih === null) {
        return this.$t("Settings.appearance.hashu_unit.ehash_unknown");
      }
      return this.$t("Settings.appearance.hashu_unit.ehash_rate", {
        tih: formatTih(tih, navigator.language, "TiH"),
      });
    },
    speedUnits(): string[] {
      return ["auto", ...Object.keys(SPEED_UNITS)];
    },
    activeSpeedUnit(): string {
      return isSpeedUnit(this.hashuSpeedUnit) ? this.hashuSpeedUnit : "auto";
    },
  },
  methods: {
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
