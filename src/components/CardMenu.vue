<template>
  <!-- hashu.me: a card's vertical dots. A card with settings of its own
       opens a small menu (Settings, Details); a card without goes
       straight to its details, as before. -->
  <q-btn
    flat
    round
    icon="more_vert"
    color="white"
    class="more-vert-btn"
    :data-testid="testid"
    :aria-label="label"
    @click.stop="onClick"
    @mousedown.stop
    @touchstart.stop
    @keydown.enter.stop
  >
    <q-menu
      v-if="settings"
      v-model="open"
      anchor="bottom right"
      self="top right"
      data-testid="card-menu"
    >
      <q-list dense style="min-width: 160px">
        <q-item
          v-close-popup
          clickable
          data-testid="card-menu-settings"
          @click="go(settings)"
        >
          <q-item-section avatar style="min-width: 32px">
            <q-icon name="tune" size="18px" />
          </q-item-section>
          <q-item-section>{{
            $t("CardSettings.menu.settings")
          }}</q-item-section>
        </q-item>
        <q-item
          v-close-popup
          clickable
          data-testid="card-menu-details"
          @click="go(details)"
        >
          <q-item-section avatar style="min-width: 32px">
            <q-icon name="info_outline" size="18px" />
          </q-item-section>
          <q-item-section>{{ $t("CardSettings.menu.details") }}</q-item-section>
        </q-item>
      </q-list>
    </q-menu>
  </q-btn>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import type { RouteLocationRaw } from "vue-router";

export default defineComponent({
  name: "CardMenu",
  props: {
    /** The card's details page. */
    details: { type: Object as PropType<RouteLocationRaw>, required: true },
    /** The card's settings page; null when the card has no settings. */
    settings: {
      type: Object as PropType<RouteLocationRaw | null>,
      default: null,
    },
    testid: { type: String, default: "card-menu-btn" },
    label: { type: String, default: "" },
  },
  data() {
    return { open: false };
  },
  methods: {
    onClick() {
      if (!this.settings) this.go(this.details);
    },
    go(to: RouteLocationRaw) {
      this.$router.push(to);
    },
  },
});
</script>
