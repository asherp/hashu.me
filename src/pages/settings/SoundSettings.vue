<template>
  <!-- hashu.me: each share landing on a redemption's bar plays a note
       (src/js/share-audio.ts); the speaker by the share timeline is the
       same switch. A finished redemption chimes (src/js/share-chime.ts);
       play previews a style on the latest redemption's real shares, or on
       a sample redemption (src/js/chime-sample.ts) when none are held.
       Picking an instrument (src/js/share-voices.ts) plays the chime on it. -->
  <SettingsPageShell
    :title="$t('Settings.menu.sounds.title')"
    :caption="$t('Settings.menu.sounds.caption')"
  >
    <SettingsSection>
      <q-item tag="label">
        <q-item-section>
          <q-item-label>{{ $t("Settings.share_sounds.toggle") }}</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-toggle
            v-model="shareSounds"
            color="primary"
            data-testid="share-sounds"
          />
        </q-item-section>
      </q-item>
      <q-item tag="label" :disable="!shareSounds">
        <q-item-section>
          <q-item-label>{{
            $t("Settings.share_sounds.background")
          }}</q-item-label>
          <q-item-label caption>{{
            $t("Settings.share_sounds.background_caption")
          }}</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-toggle
            v-model="shareSoundsBackground"
            :disable="!shareSounds"
            color="primary"
            data-testid="share-sounds-background"
          />
        </q-item-section>
      </q-item>
      <q-item :disable="!shareSounds">
        <q-item-section>
          <q-item-label>{{ $t("Settings.share_sounds.volume") }}</q-item-label>
          <q-slider
            v-model="volume"
            :min="0"
            :max="100"
            :step="5"
            :disable="!shareSounds"
            color="primary"
            data-testid="sound-volume"
            @change="setVolume"
          />
        </q-item-section>
        <q-item-section side class="sound-spacing__ms">
          <q-item-label caption data-testid="sound-volume-pct">{{
            $t("Settings.share_sounds.percent", { pct: volume })
          }}</q-item-label>
        </q-item-section>
      </q-item>
    </SettingsSection>
    <SettingsSection :title="$t('Settings.share_sounds.instrument')">
      <div class="sound-voices q-pa-md">
        <q-btn
          v-for="v in shareVoices"
          :key="v"
          no-caps
          :unelevated="v === shareVoice"
          :outline="v !== shareVoice"
          color="primary"
          :text-color="v === shareVoice ? 'dark' : 'primary'"
          :label="$t(`Settings.share_sounds.voice_${v}`)"
          :disable="!shareSounds"
          :aria-pressed="v === shareVoice"
          :data-testid="`voice-${v}`"
          @click="pickVoice(v)"
        />
      </div>
    </SettingsSection>
    <SettingsSection :title="$t('Settings.share_sounds.spacing')">
      <q-item v-for="row in spacingRows" :key="row.key" :disable="!shareSounds">
        <q-item-section>
          <q-item-label>{{
            $t(`Settings.share_sounds.${row.label}`)
          }}</q-item-label>
          <q-slider
            v-model="$data[row.key]"
            :min="row.min"
            :max="row.max"
            :step="10"
            :disable="!shareSounds"
            color="primary"
            :data-testid="`spacing-${row.key}`"
            @change="(v: number) => setSpacing(row.key, v)"
          />
        </q-item-section>
        <q-item-section side class="sound-spacing__ms">
          <q-item-label caption :data-testid="`spacing-${row.key}-ms`">{{
            $t("Settings.share_sounds.ms", { ms: $data[row.key] })
          }}</q-item-label>
        </q-item-section>
      </q-item>
    </SettingsSection>
    <SettingsSection :title="$t('Settings.share_sounds.chime')">
      <q-item
        v-for="style in chimeStyles"
        :key="style"
        tag="label"
        :disable="!shareSounds"
      >
        <q-item-section avatar>
          <q-radio
            v-model="shareChimeStyle"
            :val="style"
            :disable="!shareSounds"
            color="primary"
            :data-testid="`chime-${style}`"
          />
        </q-item-section>
        <q-item-section>
          <q-item-label>{{
            $t(`Settings.share_sounds.chime_${style}`)
          }}</q-item-label>
          <q-item-label caption>{{
            $t(`Settings.share_sounds.chime_${style}_caption`)
          }}</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-btn
            flat
            round
            dense
            icon="play_arrow"
            :disable="!shareSounds"
            :aria-label="$t('Settings.share_sounds.preview')"
            :data-testid="`chime-preview-${style}`"
            @click.stop.prevent="preview(style)"
          />
        </q-item-section>
      </q-item>
      <q-item v-if="!canPreview" dense>
        <q-item-section>
          <q-item-label caption data-testid="chime-sample">{{
            $t("Settings.share_sounds.sample")
          }}</q-item-label>
        </q-item-section>
      </q-item>
    </SettingsSection>
  </SettingsPageShell>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapWritableState } from "pinia";
import { useSettingsStore } from "src/stores/settings";
import { canPreviewChime, previewChime } from "src/js/share-chime";
import { CHIME_STYLES, type ChimeStyle } from "src/js/share-notes";
import { SPACING_MS, setSoundVoice, setSoundVolume } from "src/js/share-audio";
import { SHARE_VOICES, type ShareVoice } from "src/js/share-voices";
import SettingsPageShell from "./SettingsPageShell.vue";
import SettingsSection from "./SettingsSection.vue";

export default defineComponent({
  name: "SoundSettings",
  components: { SettingsPageShell, SettingsSection },
  data() {
    const settings = useSettingsStore();
    return {
      chimeStyles: CHIME_STYLES,
      shareVoices: SHARE_VOICES,
      canPreview: false,
      // The sliders move freely; the setting changes when let go.
      noteGap: settings.shareNoteGapMs,
      chimeStep: settings.shareChimeStepMs,
      volume: settings.shareVolume,
      spacingRows: [
        { key: "noteGap", label: "note_gap", min: SPACING_MS[0], max: 400 },
        {
          key: "chimeStep",
          label: "chime_step",
          min: SPACING_MS[0],
          max: SPACING_MS[1],
        },
      ] as const,
    };
  },
  computed: {
    ...mapWritableState(useSettingsStore, [
      "shareSounds",
      "shareSoundsBackground",
      "shareChimeStyle",
      "shareVoice",
    ]),
  },
  async mounted() {
    this.canPreview = await canPreviewChime();
  },
  methods: {
    /** Saves a spacing once its slider is let go. */
    setSpacing(key: "noteGap" | "chimeStep", ms: number) {
      const settings = useSettingsStore();
      if (key === "noteGap") settings.shareNoteGapMs = ms;
      else settings.shareChimeStepMs = ms;
    },
    /** Saves the volume once its slider is let go, and plays the chime
     * at it. */
    setVolume(pct: number) {
      useSettingsStore().shareVolume = pct;
      setSoundVolume(pct);
      this.preview(this.shareChimeStyle);
    },
    /** Chooses an instrument and plays the chime on it. */
    pickVoice(v: ShareVoice) {
      this.shareVoice = v;
      setSoundVoice(v);
      this.preview(this.shareChimeStyle);
    },
    preview(style: ChimeStyle) {
      void previewChime(style).catch(() => false);
    },
  },
});
</script>

<style scoped>
/* One button per instrument, three to a row. */
.sound-voices {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}
/* The same width for every value, so the sliders line up. */
.sound-spacing__ms {
  min-width: 4.5em;
  align-items: flex-end;
}
</style>
