<template>
  <span
    class="help-chip"
    role="button"
    tabindex="0"
    :aria-label="$t('HelpChip.label')"
    :aria-expanded="open ? 'true' : 'false'"
    @click.stop.prevent="open = !open"
    @mousedown.stop
    @touchstart.stop
    @keydown.enter.stop.prevent="open = !open"
    @keydown.space.stop.prevent="open = !open"
  >
    ?
    <q-menu
      v-model="open"
      no-parent-event
      anchor="bottom middle"
      self="top middle"
      max-width="300px"
      class="help-chip-menu"
    >
      <div class="q-pa-md text-body2" data-testid="help-chip-text">
        {{ text }}
      </div>
    </q-menu>
  </span>
</template>

<script lang="ts">
import { defineComponent } from "vue";

/**
 * A small "?" next to a field label. Tapping it shows a short explainer,
 * so the form itself carries only labels and values.
 */
export default defineComponent({
  name: "HelpChip",
  props: {
    text: { type: String, required: true },
  },
  data() {
    return { open: false };
  },
});
</script>

<style lang="scss" scoped>
.help-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  margin-left: 6px;
  border-radius: 50%;
  border: 1px solid currentColor;
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  vertical-align: middle;
  cursor: pointer;
  opacity: 0.7;
  pointer-events: auto;
  user-select: none;
}
.help-chip:hover,
.help-chip:focus-visible {
  opacity: 1;
}
</style>
