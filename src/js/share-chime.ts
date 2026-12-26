/**
 * When a redemption finishes, its luckiest shares play as a short run of
 * notes (src/js/share-notes.ts chimeTones), if share sounds are on. Once
 * per redemption, and only for one that just finished: a redemption the
 * wallet only learns has finished long after its last share stays quiet.
 */
import { chimeTones } from "src/js/share-notes";
import { pageHidden, playChime } from "src/js/share-audio";
import { redemptionId, redemptionUrl } from "src/js/hashu-redeem";
import { useSettingsStore } from "src/stores/settings";
import { useRedemptionSharesStore } from "src/stores/redemptionShares";

/** A redemption whose last share is older than this doesn't chime, ms. */
export const CHIME_FRESH_MS = 10 * 60_000;

export const chimeDeps = { now: () => Date.now() };

/** Chimes for the redemption `request` at mine `mintUrl` that just
 * finished. True when it played. */
export async function chimeFinished(
  mintUrl: string,
  request: string
): Promise<boolean> {
  const settings = useSettingsStore();
  if (!settings.shareSounds) return false;
  if (pageHidden() && !settings.shareSoundsBackground) return false;
  const url = redemptionUrl(mintUrl, await redemptionId(request));
  const rows = await useRedemptionSharesStore().sharesOf(url);
  const last = Math.max(0, ...rows.map((r) => r.credited_ms ?? 0));
  if (!last || chimeDeps.now() - last > CHIME_FRESH_MS) return false;
  return playChime(chimeTones(rows), url);
}
