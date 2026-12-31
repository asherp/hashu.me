import { boot } from "quasar/wrappers";
import { watch } from "vue";
import { useMintsStore } from "src/stores/mints";
import { usePriceStore } from "src/stores/price";
import { useSettingsStore } from "src/stores/settings";
import {
  setAssumedEfficiency,
  setEnergyAutoScale,
  setEnergyEfficiency,
} from "src/js/hashu";

/**
 * hashu.me: energy and power units convert at the efficiency the active
 * mine states for its rigs (`efficiency` in /checkout/api/info), or where
 * it states none at the one the user assumes (Settings > Units; only the
 * efficiency itself is marked "*"). A boot file, not App.vue, so the stores load after Pinia.
 */
export function watchEnergyEfficiency(store?: any) {
  const mints = useMintsStore(store);
  const price = usePriceStore(store);
  return watch(
    () => price.hashuEfficiency[mints.activeMintUrl]?.jPerTh ?? null,
    setEnergyEfficiency,
    { immediate: true }
  );
}

/** Energy amounts follow the Auto scale setting, each at its own size. */
export function watchEnergyAutoScale(store?: any) {
  const settings = useSettingsStore(store);
  return watch(() => settings.hashuAutoScaleUnit, setEnergyAutoScale, {
    immediate: true,
  });
}

/** The J/TH the user assumes where a mine states none. */
export function watchAssumedEfficiency(store?: any) {
  const settings = useSettingsStore(store);
  return watch(() => settings.hashuAssumedJPerTh, setAssumedEfficiency, {
    immediate: true,
  });
}

export default boot(({ store }) => {
  watchAssumedEfficiency(store);
  watchEnergyEfficiency(store);
  watchEnergyAutoScale(store);
});
