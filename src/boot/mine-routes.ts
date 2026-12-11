import { boot } from "quasar/wrappers";
import { watch } from "vue";
import { useMintsStore } from "src/stores/mints";
import { useSettingsStore } from "src/stores/settings";
import {
  dueForCheck,
  installRouting,
  onionUrls,
  setRoutesEnabled,
  verifyRoute,
} from "src/js/mine-routes";

/**
 * hashu.me: reach mines over their .onion address when the browser can
 * (see src/js/mine-routes.ts). Checks each mine that lists an onion when
 * its info arrives, and again after a failure once the retry wait is over.
 */
export function watchMineRoutes(
  store?: any,
  native: typeof fetch = installRouting(),
  now: () => number = Date.now
) {
  const mints = useMintsStore(store);
  const settings = useSettingsStore(store);
  const check = () => {
    if (!settings.mineOnionRoutes) return;
    for (const m of mints.mints) {
      if (onionUrls(m.info).length && dueForCheck(m.url, now())) {
        void verifyRoute(m.url, native, { now: now() });
      }
    }
  };
  const stopEnabled = watch(
    () => settings.mineOnionRoutes,
    (on) => {
      setRoutesEnabled(on);
      check();
    },
    { immediate: true }
  );
  const stopInfo = watch(
    () => mints.mints.map((m) => `${m.url} ${m.lastInfoUpdated ?? ""}`),
    check
  );
  return () => {
    stopEnabled();
    stopInfo();
  };
}

export default boot(({ store }) => {
  watchMineRoutes(store);
});
