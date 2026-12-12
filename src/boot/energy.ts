import { boot } from "quasar/wrappers";
import { watch } from "vue";
import { useMintsStore } from "src/stores/mints";
import { usePriceStore } from "src/stores/price";
import { setEnergyEfficiency } from "src/js/hashu";

/**
 * hashu.me: energy and power units convert at the efficiency the active
 * mine states for its rigs (`efficiency` in /checkout/api/info), never at
 * an assumed one. A boot file, not App.vue, so the stores load after Pinia.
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

export default boot(({ store }) => {
  watchEnergyEfficiency(store);
});
