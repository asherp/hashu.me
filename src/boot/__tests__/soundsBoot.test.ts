import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { nextTick } from "vue";
import { useSettingsStore } from "src/stores/settings";
import {
  CHIME_STEP_S,
  RUN_GAP_S,
  resetShareAudio,
  soundSpacing,
  soundVoice,
  soundVolume,
} from "src/js/share-audio";
import bootSounds, {
  watchSoundSpacing,
  watchSoundVoice,
  watchSoundVolume,
} from "../sounds";

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
});
afterEach(() => resetShareAudio());

describe("sounds boot", () => {
  it("plays at the spacing chosen in Settings > Sounds", async () => {
    const settings = useSettingsStore();
    const stop = watchSoundSpacing();
    expect(soundSpacing()).toEqual({ gapS: 0.06, chimeStepS: 0.18 });
    settings.shareNoteGapMs = 120;
    settings.shareChimeStepMs = 300;
    await nextTick();
    expect(soundSpacing()).toEqual({ gapS: 0.12, chimeStepS: 0.3 });
    // Nonsense falls back to the defaults.
    settings.shareNoteGapMs = 5;
    settings.shareChimeStepMs = NaN;
    await nextTick();
    expect(soundSpacing()).toEqual({
      gapS: RUN_GAP_S,
      chimeStepS: CHIME_STEP_S,
    });
    stop();
  });

  it("plays on the instrument chosen in Settings > Sounds", async () => {
    const settings = useSettingsStore();
    const stop = watchSoundVoice();
    expect(soundVoice()).toBe("tone");
    settings.shareVoice = "marimba";
    await nextTick();
    expect(soundVoice()).toBe("marimba");
    // One it doesn't know (an older or newer wallet's): the first sound.
    settings.shareVoice = "theremin";
    await nextTick();
    expect(soundVoice()).toBe("tone");
    stop();
  });

  it("plays at the volume chosen in Settings > Sounds", async () => {
    const settings = useSettingsStore();
    const stop = watchSoundVolume();
    expect(soundVolume()).toBe(1);
    settings.shareVolume = 25;
    await nextTick();
    expect(soundVolume()).toBe(0.25);
    settings.shareVolume = 0;
    await nextTick();
    expect(soundVolume()).toBe(0);
    // Nonsense: full.
    settings.shareVolume = 250;
    await nextTick();
    expect(soundVolume()).toBe(1);
    stop();
  });

  it("starts watching at boot", () => {
    useSettingsStore().shareChimeStepMs = 250;
    useSettingsStore().shareVoice = "pad";
    useSettingsStore().shareVolume = 60;
    (bootSounds as any)({ store: undefined });
    expect(soundSpacing().chimeStepS).toBe(0.25);
    expect(soundVoice()).toBe("pad");
    expect(soundVolume()).toBe(0.6);
  });
});
