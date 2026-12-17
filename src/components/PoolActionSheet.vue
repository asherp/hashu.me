<template>
  <q-dialog
    :model-value="modelValue"
    position="bottom"
    :maximized="$q.screen.lt.sm"
    transition-show="slide-up"
    transition-hide="slide-down"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <q-card
      class="drawer-card text-white full-width-card q-pb-lg"
      :data-testid="testid"
    >
      <q-card-section class="row items-center q-pb-sm">
        <q-btn flat round dense v-close-popup class="q-ml-sm" color="primary">
          <XIcon />
        </q-btn>
        <div class="col text-center">
          <span class="text-h6">{{ title }}</span>
        </div>
        <div style="width: 40px" />
      </q-card-section>

      <q-card-section class="q-pa-md">
        <div class="q-gutter-y-md">
          <div
            v-for="r in rows"
            :key="r.id"
            class="action-row"
            role="button"
            tabindex="0"
            :data-testid="`${testid}-${r.id}`"
            @click="pick(r.id)"
            @keydown.enter.prevent="pick(r.id)"
            @keydown.space.prevent="pick(r.id)"
          >
            <div class="row items-center no-wrap">
              <div class="icon-circle">
                <HashuLogoIcon v-if="r.icon === 'hashes'" :size="24" />
                <CoinsIcon v-else-if="r.icon === 'payouts'" :size="24" />
                <RefreshCwIcon v-else-if="r.icon === 'sync'" :size="24" />
                <PickaxeIcon v-else :size="24" />
              </div>
              <div class="col q-ml-md">
                <div class="text-body1 text-weight-medium">{{ r.label }}</div>
                <div v-if="r.caption" class="text-caption text-grey-5">
                  {{ r.caption }}
                </div>
              </div>
            </div>
          </div>
          <div
            v-if="!rows.length && empty"
            class="text-grey-5 text-body2 q-px-sm"
            :data-testid="`${testid}-empty`"
          >
            {{ empty }}
          </div>
        </div>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import {
  X as XIcon,
  Pickaxe as PickaxeIcon,
  Coins as CoinsIcon,
  RefreshCw as RefreshCwIcon,
} from "lucide-vue-next";
import HashuLogoIcon from "src/components/icons/HashuLogoIcon.vue";

/** One choice on a Pools tab sheet. Icons: pickaxe = mining and ehash,
 * Hashu logo = hashes, coins = what the pool pays, sync = sync shares. */
export type PoolActionRow = {
  id: string;
  label: string;
  caption?: string;
  icon: "mining" | "hashes" | "payouts" | "sync";
};

/**
 * hashu.me: the Pools tab's Receive and Send sheets: a list of choices
 * for the pool the balance shows. The page builds the rows and acts on
 * the one picked.
 */
export default defineComponent({
  name: "PoolActionSheet",
  components: { XIcon, PickaxeIcon, CoinsIcon, RefreshCwIcon, HashuLogoIcon },
  props: {
    modelValue: { type: Boolean, default: false },
    title: { type: String, required: true },
    rows: { type: Array as PropType<PoolActionRow[]>, required: true },
    /** Shown when there are no rows. */
    empty: { type: String, default: "" },
    testid: { type: String, required: true },
  },
  emits: ["update:modelValue", "pick"],
  methods: {
    pick(id: string) {
      this.$emit("update:modelValue", false);
      this.$emit("pick", id);
    },
  },
});
</script>

<style lang="scss" scoped>
:deep(.q-dialog__backdrop) {
  backdrop-filter: blur(8px);
  background: rgba(0, 0, 0, 0.4) !important;
}

.q-dialog__inner > div {
  border-top-left-radius: 20px !important;
  border-top-right-radius: 20px !important;
  border-bottom-left-radius: 0px !important;
  border-bottom-right-radius: 0px !important;
}

.drawer-card {
  background: #1a1a1a;
}

.action-row {
  background: rgba(255, 255, 255, 0.06);
  border-radius: 12px;
  padding: 12px 16px;
  cursor: pointer;
  transition: background 0.2s ease;

  &:active {
    background: rgba(255, 255, 255, 0.1);
  }
}

.icon-circle {
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.1);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.lucide {
  width: 24px;
  height: 24px;
  color: white;
}

.qcard {
  border-top-left-radius: 20px;
  border-top-right-radius: 20px;
}
</style>
