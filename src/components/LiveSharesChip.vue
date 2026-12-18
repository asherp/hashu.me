<template>
  <span
    class="live-chip"
    :class="past ? 'text-grey-6' : 'text-primary'"
    role="button"
    tabindex="0"
    data-testid="live-shares-chip"
    :data-past="past ? 'true' : null"
    :aria-label="$t(past ? 'LiveSharesChip.present' : 'LiveSharesChip.explain')"
    :aria-expanded="open ? 'true' : 'false'"
    @click.stop.prevent="tap"
    @keydown.enter.stop.prevent="tap"
    @keydown.space.stop.prevent="tap"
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
 *
 * `past`: the share timeline is scrubbed back from now. It's greyed out,
 * and tapping it emits `present` (jump back to now) instead.
 */
export default defineComponent({
  name: "LiveSharesChip",
  props: {
    past: { type: Boolean, default: false },
  },
  emits: ["present"],
  data() {
    return { open: false };
  },
  methods: {
    tap() {
      if (this.past) {
        this.open = false;
        this.$emit("present");
      } else {
        this.open = !this.open;
      }
    },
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
