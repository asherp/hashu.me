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

/** How often auto collect and auto-convert run while the app is open. */
export const AUTO_SYNC_EVERY_MS = 10 * 60 * 1000;

/**
 * hashu.me: Auto collect and auto-convert to sats run whenever the app is
 * open, not only when a Hashpool mine is the active mine: shortly after
 * start (so the refresh button, which reloads, collects too), when the app
 * comes back to the foreground, every 10 minutes, and right away when a
 * toggle is turned on. Returns a stop function (tests).
 */
export function startAutoSync(store?: any, startDelayMs = 3000) {
  const miner = useHashpoolMinerStore(store);
  const settings = useSettingsStore(store);
  const run = (force = false) =>
    miner.autoSyncAll(force).catch((e) => {
      console.error("hashpool: auto sync failed", e);
    });
  const stopWatch = watch(
    () => [settings.hashpoolAutoCollect, settings.hashpoolAutoConvert],
    (now, before) => {
      if ((now[0] && !before?.[0]) || (now[1] && !before?.[1])) run(true);
    }
  );
  const onVisible = () => {
    if (document.visibilityState === "visible") run();
  };
  document.addEventListener("visibilitychange", onVisible);
  const first = setTimeout(() => run(), startDelayMs);
  const every = setInterval(() => {
    if (document.visibilityState !== "hidden") run();
  }, AUTO_SYNC_EVERY_MS);
  return () => {
    stopWatch();
    document.removeEventListener("visibilitychange", onVisible);
    clearTimeout(first);
    clearInterval(every);
  };
}

/** How often ehash a mine passed on is fetched while the app is open. */
export const SWEEP_EVERY_MS = 60 * 1000;

/**
 * hashu.me: ehash the mines passed on (redemptions mined to a mine's own
 * Hashpool key) is fetched from Hashpool every minute while the app is
 * open and in front, and shortly after start. Returns a stop function.
 */
export function startSweepClaims(store?: any, startDelayMs = 5000) {
  const miner = useHashpoolMinerStore(store);
  const run = () =>
    miner.claimSwept().catch((e) => {
      console.error("hashpool: fetching swept ehash failed", e);
    });
  const first = setTimeout(run, startDelayMs);
  const every = setInterval(() => {
    if (document.visibilityState !== "hidden") run();
  }, SWEEP_EVERY_MS);
  return () => {
    clearTimeout(first);
    clearInterval(every);
  };
}

export default boot(({ store }) => {
  watchEhashScale(store);
  startAutoSync(store);
  startSweepClaims(store);
});
