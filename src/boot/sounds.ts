import { boot } from "quasar/wrappers";
import { watch } from "vue";
import { useSettingsStore } from "src/stores/settings";
import { setSoundSpacing, setSoundVoice } from "src/js/share-audio";

/**
 * hashu.me: share notes and chimes play at the spacing, and on the
 * instrument, chosen in Settings > Sounds. A boot file, so the store loads after Pinia.
 */
export function watchSoundSpacing(store?: any) {
  const settings = useSettingsStore(store);
  return watch(
    () => [settings.shareNoteGapMs, settings.shareChimeStepMs] as const,
    ([gap, chime]) => setSoundSpacing(Number(gap), Number(chime)),
    { immediate: true }
  );
}

export function watchSoundVoice(store?: any) {
  const settings = useSettingsStore(store);
  return watch(() => settings.shareVoice, setSoundVoice, { immediate: true });
}

export default boot(({ store }) => {
  watchSoundSpacing(store);
  watchSoundVoice(store);
});
