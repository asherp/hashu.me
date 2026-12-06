/**
 * hashu.me: tapping a pool card (or one of its workers) makes it the pool
 * and worker that redemptions go to: the same setting as Settings > Pool
 * and the Redeem to pool dialog.
 */
import { useSettingsStore } from "src/stores/settings";
import { notifySuccess } from "src/js/notify";
import {
  type PoolChoice,
  choiceName,
  setDefaultPool,
} from "src/js/pool-accounts";

type Translate = (key: string, values?: Record<string, unknown>) => string;
type RouterLike = { push: (to: any) => unknown };

/**
 * Saves the choice and says so. Without one (a card that doesn't know
 * its worker name yet, e.g. a Braiins card whose username the pool won't
 * tell a browser), picks the pool and opens Settings > Pool for the
 * worker name.
 */
export function pickDefaultPool(
  c: PoolChoice | null,
  t: Translate,
  router: RouterLike,
  poolIdWithoutWorker = ""
): void {
  const settings = useSettingsStore();
  if (!c) {
    if (poolIdWithoutWorker) {
      setDefaultPool(settings, {
        poolId: poolIdWithoutWorker,
        poolUrl: "",
        workerName: "",
      });
    }
    void router.push("/settings/pool");
    return;
  }
  setDefaultPool(settings, c);
  void notifySuccess(
    t("PoolAccounts.default.set", {
      pool: choiceName(c),
      worker: c.workerName,
    })
  );
}
