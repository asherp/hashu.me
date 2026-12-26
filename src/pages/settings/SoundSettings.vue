<template>
  <!-- hashu.me: each share landing on a redemption's bar plays a note
       (src/js/share-audio.ts); the speaker by the share timeline is the
       same switch -->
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
  </SettingsPageShell>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapWritableState } from "pinia";
import { useSettingsStore } from "src/stores/settings";
import SettingsPageShell from "./SettingsPageShell.vue";
import SettingsSection from "./SettingsSection.vue";

export default defineComponent({
  name: "SoundSettings",
  components: { SettingsPageShell, SettingsSection },
  computed: {
    ...mapWritableState(useSettingsStore, [
      "shareSounds",
      "shareSoundsBackground",
    ]),
  },
});
</script>
