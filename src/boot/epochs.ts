import { boot } from "quasar/wrappers";
import { watch } from "vue";
import {
  AUTO_CLAIM_MS,
  useEpochsStore,
  type AutoClaimResult,
} from "src/stores/epochs";
import { useSettingsStore } from "src/stores/settings";
import { formatTih } from "src/js/hashu";
import { notifySuccess } from "src/js/notify";
import { i18n } from "src/boot/i18n";

const t = (key: string, args?: Record<string, unknown>) =>
  (i18n.global.t as any)(key, args ?? {}) as string;

/** The toast for one automatic claim or conversion. */
export function autoClaimMessage(res: AutoClaimResult): string {
  if (res.kind === "claim") {
    const ehash = Object.values(res.ehash).reduce((a, b) => a + b, 0);
    return t("Epochs.claim.done", {
      ehash: ehash.toLocaleString(),
      epoch: res.epoch,
    });
  }
  const next = res.current != null && res.to > res.current;
  return t(next ? "Epochs.convert.done_next" : "Epochs.convert.done", {
    amount: formatTih(
      res.amount,
      navigator.language,
      useSettingsStore().hashuUnit
    ),
    epoch: res.to,
    current: res.current,
  });
}

/**
 * hashu.me: the expired-epochs choice (claim ehash / roll forward) runs whenever the app is open, not
 * only when a mine's card is open: shortly after start, when the app comes
 * back to the foreground, every 10 minutes, and right away when it is
 * picked. Each claim or conversion gets the same toast as a tap.
 * Returns a stop function (tests).
 */
export function startAutoClaim(store?: any, startDelayMs = 4000) {
  const epochs = useEpochsStore(store);
  const settings = useSettingsStore(store);
  const run = (force = false) =>
    epochs
      .autoClaimAll(force)
      .then((done) => done.forEach((r) => notifySuccess(autoClaimMessage(r))))
      .catch((e) => {
        console.error("epochs: auto-claim failed", e);
      });
  // A mine's choice (or the old app-wide one) just set to an automatic
  // one: run now.
  const stopWatch = watch(
    () => [
      settings.hashuExpiredMode,
      ...Object.values(settings.hashuExpiredModes ?? {}),
    ],
    (modes, old) => {
      if (modes.some((m, i) => m !== "later" && m !== old?.[i])) run(true);
    }
  );
  const onVisible = () => {
    if (document.visibilityState === "visible") run();
  };
  document.addEventListener("visibilitychange", onVisible);
  const first = setTimeout(() => run(), startDelayMs);
  const every = setInterval(() => {
    if (document.visibilityState !== "hidden") run();
  }, AUTO_CLAIM_MS);
  return () => {
    stopWatch();
    document.removeEventListener("visibilitychange", onVisible);
    clearTimeout(first);
    clearInterval(every);
  };
}

export default boot(({ store }) => {
  startAutoClaim(store);
});
