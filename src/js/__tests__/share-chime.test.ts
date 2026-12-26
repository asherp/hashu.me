import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import {
  CHIME_FRESH_MS,
  chimeDeps,
  chimeFinished,
  previewChime,
  canPreviewChime,
  chimeAt,
  sampleShares,
} from "src/js/share-chime";
import * as audio from "src/js/share-audio";
import { pickChime, stepMidi } from "src/js/share-notes";
import { useSettingsStore } from "src/stores/settings";
import {
  sharesDb,
  useRedemptionSharesStore,
} from "src/stores/redemptionShares";
import { redemptionId, redemptionUrl } from "src/js/hashu-redeem";

const GENESIS =
  "0100000000000000000000000000000000000000000000000000000000000000" +
  "000000003ba3edfd7a7b12b27ac72c3e67768f617fc81bc3888a51323a9fb8aa" +
  "4b1e5e4a29ab5f49ffff001d1dac2b7c";
const MINE = "https://mine.example";
const REQ = '{"amount_tih":1024}';
const NOW = 1_800_000_000_000;

beforeAll(() => setActivePinia(createPinia()));
afterEach(() => vi.restoreAllMocks());

describe("chimeFinished", () => {
  it("plays the luckiest shares of a redemption that just finished", async () => {
    const play = vi.spyOn(audio, "playChime").mockReturnValue(true);
    vi.spyOn(chimeDeps, "now").mockReturnValue(NOW);
    const settings = useSettingsStore();
    const store = useRedemptionSharesStore();
    const rows = [
      { header: GENESIS, target_bits: 0x1d00ffff, credited_ms: NOW - 1000 },
    ];
    const of = vi.spyOn(store, "sharesOf").mockResolvedValue(rows as any);
    settings.shareSounds = false;
    expect(await chimeFinished(MINE, REQ)).toBe(false);
    settings.shareSounds = true;
    expect(await chimeFinished(MINE, REQ)).toBe(true);
    const url = redemptionUrl(MINE, await redemptionId(REQ));
    expect(of).toHaveBeenCalledWith(url);
    expect(play).toHaveBeenCalledWith([{ step: 11, targetStep: 0 }], url);
    // Long after its last share, or with none: quiet.
    rows[0].credited_ms = NOW - CHIME_FRESH_MS - 1;
    expect(await chimeFinished(MINE, REQ)).toBe(false);
    of.mockResolvedValue([]);
    expect(await chimeFinished(MINE, REQ)).toBe(false);
    // Out of view, without background play: quiet.
    vi.spyOn(audio, "pageHidden").mockReturnValue(true);
    settings.shareSoundsBackground = false;
    expect(await chimeFinished(MINE, REQ)).toBe(false);
    settings.shareSoundsBackground = true;
    settings.shareSounds = false;
    expect(play).toHaveBeenCalledTimes(1);
  });
});

describe("previewChime", () => {
  it("plays a style on the latest redemption's shares", async () => {
    const play = vi.spyOn(audio, "playChime").mockReturnValue(true);
    const unlock = vi.spyOn(audio, "unlockShareAudio");
    const store = useRedemptionSharesStore();
    const of = vi
      .spyOn(store, "sharesOf")
      .mockResolvedValue([{ header: GENESIS, target_bits: 0x1d00ffff }] as any);
    const all = vi.spyOn(sharesDb.records, "toArray");
    all.mockResolvedValue([] as any);
    expect(await canPreviewChime()).toBe(false);
    // None held: the sample plays.
    expect(await previewChime("found")).toBe(true);
    expect(play).toHaveBeenLastCalledWith(
      pickChime(sampleShares(), "found"),
      ""
    );
    expect(of).not.toHaveBeenCalled();
    all.mockRejectedValueOnce(new Error("no db"));
    expect(await canPreviewChime()).toBe(false);
    all.mockResolvedValue([
      { key: "old", held: 3, updated: 1 },
      { key: "new", held: 2, updated: 5 },
      { key: "empty", held: 0, updated: 9 },
    ] as any);
    expect(await canPreviewChime()).toBe(true);
    expect(await previewChime("found")).toBe(true);
    expect(of).toHaveBeenCalledWith("new");
    expect(play).toHaveBeenCalledWith([{ step: 11, targetStep: 0 }], "");
    expect(unlock).toHaveBeenCalled();
  });
});

describe("sample chime", () => {
  it("has five notes for each style", () => {
    for (const style of ["rising", "found", "unique"] as const) {
      expect(pickChime(sampleShares(), style)).toHaveLength(5);
    }
    const rising = pickChime(sampleShares(), "rising").map((t) =>
      stepMidi(t.step)
    );
    expect(new Set(rising).size).toBe(5);
    expect([...rising].sort((a, b) => a - b)).toEqual(rising);
  });
});

describe("chimeAt", () => {
  it("plays a redemption's chime now, in the chosen style", async () => {
    const play = vi.spyOn(audio, "playChime").mockReturnValue(true);
    const store = useRedemptionSharesStore();
    vi.spyOn(store, "sharesOf").mockResolvedValue([
      { header: GENESIS, target_bits: 0x1d00ffff },
    ] as any);
    useSettingsStore().shareChimeStyle = "found";
    expect(await chimeAt("u")).toBe(true);
    expect(play).toHaveBeenCalledWith([{ step: 11, targetStep: 0 }], "");
    useSettingsStore().shareChimeStyle = "rising";
  });
});
