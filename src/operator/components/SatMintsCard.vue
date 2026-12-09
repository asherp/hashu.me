<template>
  <div>
    <div class="op-section-title">Sats from other mints</div>
    <div class="op-card q-pa-md" data-testid="sat-mints">
      <div class="text-body2 op-muted q-mb-md">
        Buyers can pay for a redemption with sats from these mints. The mine
        turns the sats into a Lightning payment to itself right away, at the
        mint they came from, then redeems the TiH. Only add mints you trust: a
        mint that fails after taking the sats leaves you owing the redemption.
      </div>
      <q-list v-if="mints.length" bordered separator class="rounded-borders">
        <q-item v-for="m in mints" :key="m.url" data-testid="sat-mint">
          <q-item-section>
            <q-item-label>{{ host(m.url) }}</q-item-label>
            <q-item-label caption>
              {{
                m.balance_sats
                  ? `${fmtSats(m.balance_sats)} left over from fees`
                  : m.url
              }}
            </q-item-label>
          </q-item-section>
          <q-item-section side>
            <q-btn
              flat
              round
              dense
              icon="close"
              :aria-label="`Stop taking sats from ${host(m.url)}`"
              :loading="busy === m.url"
              @click="remove(m.url)"
              data-testid="sat-mint-remove"
            />
          </q-item-section>
        </q-item>
      </q-list>
      <div v-else class="text-body2" data-testid="sat-mints-none">
        None yet: buyers pay in TiH only.
      </div>
      <div class="row q-col-gutter-sm items-start q-mt-md">
        <div class="col">
          <q-input
            v-model="url"
            outlined
            dense
            type="url"
            label="Mint URL"
            placeholder="https://mint.example.com"
            hint="It must pay Lightning invoices with sats"
            :disable="mints.length >= max"
            @keyup.enter="add"
            data-testid="sat-mint-url"
          />
        </div>
        <div class="col-auto">
          <q-btn
            unelevated
            no-caps
            color="primary"
            label="Add"
            :disable="!url.trim() || mints.length >= max"
            :loading="busy === 'add'"
            @click="add"
            data-testid="sat-mint-add"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { call, type OperatorMint } from "../api";
import { fmtSats } from "../format";

type SatMint = { url: string; balance_sats: number | null };

export default defineComponent({
  name: "SatMintsCard",
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
  },
  data() {
    return {
      mints: [] as SatMint[],
      max: 20,
      url: "",
      busy: "",
    };
  },
  mounted() {
    this.load();
  },
  methods: {
    fmtSats,
    host(url: string): string {
      return url.replace(/^https?:\/\//, "");
    },
    show(v: any) {
      this.mints = Array.isArray(v?.mints) ? v.mints : [];
      if (typeof v?.max === "number") this.max = v.max;
    },
    async load() {
      try {
        this.show(await call(this.mint, "/api/sat-mints"));
      } catch {
        // An older mine without the list: shows none.
      }
    },
    async post(body: any, busy: string, done: string): Promise<boolean> {
      this.busy = busy;
      try {
        this.show(await call(this.mint, "/api/sat-mints", { body }));
        this.$q.notify({ message: done, position: "top" });
        return true;
      } catch (e: any) {
        this.$q.notify({
          type: "negative",
          message: e?.message || String(e),
          position: "top",
        });
        return false;
      } finally {
        this.busy = "";
      }
    },
    async add() {
      const url = this.url.trim();
      if (!url || this.busy) return;
      if (
        await this.post(
          { add: url },
          "add",
          `Taking sats from ${this.host(url)}`
        )
      )
        this.url = "";
    },
    remove(url: string) {
      this.$q
        .dialog({
          title: `Stop taking sats from ${this.host(url)}?`,
          message:
            "Payment requests already made for it are refused from now on.",
          cancel: { flat: true, noCaps: true },
          ok: { label: "Stop", color: "negative", flat: true, noCaps: true },
        })
        .onOk(() =>
          this.post(
            { remove: url },
            url,
            `Stopped taking sats from ${this.host(url)}`
          )
        );
    },
  },
});
</script>
