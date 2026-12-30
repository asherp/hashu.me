<template>
  <div>
    <div class="op-card q-pa-md q-mb-md">
      <q-toggle
        :model-value="!paused"
        color="positive"
        label="Sales on"
        data-testid="sales-toggle"
        :disable="busy"
        @update:model-value="(on) => setPaused(!on)"
      />
      <div class="text-body2 op-muted q-mt-xs">
        Off, every payment rail refuses new quotes. Redemptions and the proxy
        keep running.
      </div>
    </div>
    <SalesCard :mint="mint" />
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { call, type OperatorMint } from "../api";
import type { MintSnapshot } from "../store";
import SalesCard from "./SalesCard.vue";

export default defineComponent({
  name: "SalesTab",
  components: { SalesCard },
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
    snap: { type: Object as PropType<MintSnapshot>, required: true },
  },
  emits: ["changed"],
  data() {
    return { busy: false };
  },
  computed: {
    paused(): boolean {
      return !!this.snap.op?.mint?.controls?.issuance_paused;
    },
  },
  methods: {
    async send(v: boolean) {
      this.busy = true;
      try {
        await call(this.mint, "/api/controls", {
          body: { issuance_paused: v },
        });
        this.$q.notify({
          message: v ? "Sales off" : "Sales on",
          position: "top",
        });
        this.$emit("changed");
      } catch (e: any) {
        this.$q.notify({
          type: "negative",
          message: e?.message || String(e),
          position: "top",
        });
      } finally {
        this.busy = false;
      }
    },
    setPaused(v: boolean) {
      if (!v) return this.send(v);
      this.$q
        .dialog({
          title: "Turn sales off?",
          message: "Buyers can't get new quotes until you resume.",
          cancel: { flat: true, noCaps: true },
          ok: {
            label: "Turn off",
            color: "negative",
            flat: true,
            noCaps: true,
          },
        })
        .onOk(() => this.send(v));
    },
  },
});
</script>
