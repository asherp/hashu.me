<template>
  <!-- hashu.me: each share landing on a redemption's bar plays a note
       (src/js/share-audio.ts); the speaker by the share timeline is the
       same switch. A finished redemption chimes (src/js/share-chime.ts);
       play previews a style on the latest redemption's real shares, or on
       a sample redemption (src/js/chime-sample.ts) when none are held. -->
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
import SettingsPageShell from "./SettingsPageShell.vue";
import SettingsSection from "./SettingsSection.vue";

export default defineComponent({
  name: "SoundSettings",
  components: { SettingsPageShell, SettingsSection },
  data() {
    return {
      chimeStyles: CHIME_STYLES,
      canPreview: false,
    };
  },
  computed: {
    ...mapWritableState(useSettingsStore, [
      "shareSounds",
      "shareSoundsBackground",
      "shareChimeStyle",
    ]),
  },
  async mounted() {
    this.canPreview = await canPreviewChime();
  },
  methods: {
    preview(style: ChimeStyle) {
      void previewChime(style).catch(() => false);
    },
  },
});
</script>
