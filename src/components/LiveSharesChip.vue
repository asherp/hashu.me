<template>
  <span
    class="live-chip text-primary"
    role="button"
    tabindex="0"
    data-testid="live-shares-chip"
    :aria-label="$t('LiveSharesChip.explain')"
    :aria-expanded="open ? 'true' : 'false'"
    @click.stop.prevent="open = !open"
    @keydown.enter.stop.prevent="open = !open"
    @keydown.space.stop.prevent="open = !open"
  >
    <q-icon name="sensors" size="14px" class="q-mr-xs" />
    {{ $t("LiveSharesChip.label") }}
    <q-menu
      v-model="open"
      no-parent-event
      anchor="bottom right"
      self="top right"
      max-width="280px"
    >
      <div class="q-pa-md text-body2" data-testid="live-shares-chip-text">
        {{ $t("LiveSharesChip.explain") }}
      </div>
    </q-menu>
  </span>
</template>

<script lang="ts">
import { defineComponent } from "vue";

/**
 * A small "Live" pill shown while the mine streams each share to the
 * wallet as it's mined. Tapping it says what that means. Only shown for a
 * stream that's actually open, never while shares are polled.
 */
export default defineComponent({
  name: "LiveSharesChip",
  data() {
    return { open: false };
  },
});
</script>

<style lang="scss" scoped>
.live-chip {
  display: inline-flex;
  align-items: center;
  flex: none;
  padding: 1px 8px;
  border-radius: 10px;
  border: 1px solid currentColor;
  font-size: 12px;
  font-weight: 500;
  line-height: 16px;
  cursor: pointer;
  user-select: none;
}
</style>
