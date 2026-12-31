<template>
  <div>
    <div class="op-section-title">MiningRigRentals</div>
    <MrrCard :mint="mint" :snap="snap" @changed="$emit('changed')" />
    <AutoRentCard :mint="mint" />

    <NiceHashCard :mint="mint" />
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import AutoRentCard from "./AutoRentCard.vue";
import MrrCard from "./MrrCard.vue";
import NiceHashCard from "./NiceHashCard.vue";
import type { OperatorMint } from "../api";
import type { MintSnapshot } from "../store";

export default defineComponent({
  name: "RentalsTab",
  components: { AutoRentCard, MrrCard, NiceHashCard },
  emits: ["changed"],
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
    snap: { type: Object as PropType<MintSnapshot>, required: true },
  },
});
</script>
