/**
 * When a redemption finishes, its luckiest shares play as a short run of
 * notes (src/js/share-notes.ts chimeTones), if share sounds are on. Once
 * per redemption, and only for one that just finished: a redemption the
 * wallet only learns has finished long after its last share stays quiet.
 */
import {
  chimeTones,
  pickChime,
  type ChimeShare,
  type ChimeStyle,
} from "src/js/share-notes";
import { CHIME_SAMPLE } from "src/js/chime-sample";
import { pageHidden, playChime, unlockShareAudio } from "src/js/share-audio";
import { redemptionId, redemptionUrl } from "src/js/hashu-redeem";
import { useSettingsStore } from "src/stores/settings";
import {
  sharesDb,
  useRedemptionSharesStore,
} from "src/stores/redemptionShares";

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
  return playChime(chimeTones(rows, settings.shareChimeStyle), url);
}

/** Plays the chime of the redemption at `url` now, in the chosen style,
 * however old it is (a timeline dragged to its end). */
export async function chimeAt(url: string): Promise<boolean> {
  const style = useSettingsStore().shareChimeStyle;
  const rows = await useRedemptionSharesStore().sharesOf(url);
  return playChime(chimeTones(rows, style), "");
}

/** The redemption that last got shares, if any. */
async function latestHeld(): Promise<string | null> {
  const recs = await sharesDb.records.toArray();
  const r = recs
    .filter((r) => r.held > 0)
    .sort((a, b) => b.updated - a.updated)[0];
  return r ? r.key : null;
}

/** The sample redemption's shares (src/js/chime-sample.ts). */
export function sampleShares(): ChimeShare[] {
  return CHIME_SAMPLE.map(([step, targetStep, d]) => ({
    tone: { step, targetStep },
    d,
  }));
}

/** Whether the wallet holds shares to preview a chime on; when not,
 * {@link previewChime} plays the sample. */
export async function canPreviewChime(): Promise<boolean> {
  return !!(await latestHeld().catch(() => null));
}

/** Plays `style` on the shares of the redemption that last got any, or
 * on the sample when none are held, so Settings can let you hear each. */
export async function previewChime(style: ChimeStyle): Promise<boolean> {
  unlockShareAudio(); // still inside the tap
  const key = await latestHeld().catch(() => null);
  if (!key) return playChime(pickChime(sampleShares(), style), "");
  const rows = await useRedemptionSharesStore().sharesOf(key);
  return playChime(chimeTones(rows, style), "");
}
