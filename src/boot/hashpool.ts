import { boot } from "quasar/wrappers";
import { watch } from "vue";
import { useHashpoolStore } from "src/stores/hashpool";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";
import { useSettingsStore } from "src/stores/settings";
import { setEhashShareScale } from "src/js/hashu";

/**
 * hashu.me: ehash's size in TiH follows today's Hashpool day, read from the
 * mine's epoch list (kept between visits), never assumed. A boot file, not
 * App.vue, so the stores load after Pinia.
 */
export function watchEhashScale(store?: any) {
  const hashpool = useHashpoolStore(store);
  return watch(() => hashpool.ehashShareScale, setEhashShareScale, {
    immediate: true,
  });
}

/** How often auto-convert looks for newly paid days while the app is open. */
export const AUTO_CONVERT_EVERY_MS = 10 * 60 * 1000;

/**
 * hashu.me: Auto-convert to sats runs whenever the app is open, not only
 * when a Hashpool card or mine is on screen: shortly after start, when the
 * app comes back to the foreground, every 10 minutes, and right away when
 * the toggle is turned on. Returns a stop function (tests).
 */
export function startAutoConvert(store?: any, startDelayMs = 3000) {
  const miner = useHashpoolMinerStore(store);
  const settings = useSettingsStore(store);
  const run = (force = false) =>
    miner.autoConvertAll(force).catch((e) => {
      console.error("hashpool: auto-convert failed", e);
    });
  const stopWatch = watch(
    () => settings.hashpoolAutoConvert,
    (on) => {
      if (on) run(true);
    }
  );
  const onVisible = () => {
    if (document.visibilityState === "visible") run();
  };
  document.addEventListener("visibilitychange", onVisible);
  const first = setTimeout(() => run(), startDelayMs);
  const every = setInterval(() => {
    if (document.visibilityState !== "hidden") run();
  }, AUTO_CONVERT_EVERY_MS);
  return () => {
    stopWatch();
    document.removeEventListener("visibilitychange", onVisible);
    clearTimeout(first);
    clearInterval(every);
  };
}

export default boot(({ store }) => {
  watchEhashScale(store);
  startAutoConvert(store);
});
