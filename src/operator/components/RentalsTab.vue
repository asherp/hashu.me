<template>
  <div>
    <div class="op-section-title">MiningRigRentals</div>
    <div class="op-card q-pa-md text-body2" data-testid="mrr-account">
      <template v-if="mrr.connected">
        Connected (key …{{ mrr.key_hint
        }}<template v-if="mrr.rental_ids?.length"
          >, rentals {{ mrr.rental_ids.join(", ") }}</template
        >).
        <span v-if="cap.mrr_synced_ms" class="op-muted"
          >Synced {{ fmtAgo(cap.mrr_synced_ms) }}.</span
        >
      </template>
      <template v-else>Not connected.</template>
      <span class="op-muted"> Change the API key on the </span>
      <a :href="`${mint.api}/#rentals`" target="_blank" class="text-primary"
        >full dashboard</a
      >.
    </div>
    <AutoRentCard :mint="mint" />

    <NiceHashCard :mint="mint" />
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import AutoRentCard from "./AutoRentCard.vue";
import NiceHashCard from "./NiceHashCard.vue";
import type { OperatorMint } from "../api";
import type { MintSnapshot } from "../store";
import { fmtAgo } from "../format";

export default defineComponent({
  name: "RentalsTab",
  components: { AutoRentCard, NiceHashCard },
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
    snap: { type: Object as PropType<MintSnapshot>, required: true },
  },
  computed: {
    cap(): any {
      return this.snap.op?.capacity || {};
    },
    mrr(): any {
      return this.snap.op?.mrr || {};
    },
  },
  methods: { fmtAgo },
});
</script>
