<template>
  <div>
    <div class="op-section-title">Ehash from mining pools</div>
    <div class="op-card q-pa-md" data-testid="ehash-mints">
      <div class="text-body2 op-muted q-mb-md">
        Miners can swap ehash from these pools for TiH. Each day's ehash buys
        the work it stands for, at the share scale the pool publishes that day
        (32 TiH per ehash at scale 13); days without a scale are refused. The
        mine keeps the ehash. Only add pools you trust to pay it out.
      </div>
      <q-list v-if="mints.length" bordered separator class="rounded-borders">
        <q-item v-for="m in mints" :key="m.url" data-testid="ehash-mint">
          <q-item-section>
            <q-item-label>{{ host(m.url) }}</q-item-label>
            <q-item-label caption>{{ caption(m) }}</q-item-label>
          </q-item-section>
          <q-item-section side>
            <q-btn
              flat
              round
              dense
              icon="close"
              :aria-label="`Stop taking ehash from ${host(m.url)}`"
              :loading="busy === m.url"
              @click="remove(m.url)"
              data-testid="ehash-mint-remove"
            />
          </q-item-section>
        </q-item>
      </q-list>
      <div v-else class="text-body2" data-testid="ehash-mints-none">
        None yet: the mine takes no ehash.
      </div>
      <div class="row q-col-gutter-sm items-start q-mt-md">
        <div class="col">
          <q-input
            v-model="url"
            outlined
            dense
            type="url"
            label="Pool mint URL"
            placeholder="https://mint.hashpool.dev"
            hint="It must publish its ehash days (/v1/ehash/epochs)"
            :disable="mints.length >= max"
            @keyup.enter="add"
            data-testid="ehash-mint-url"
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
            data-testid="ehash-mint-add"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { call, type OperatorMint } from "../api";
import { fmtHashes } from "../format";

type Held = {
  units?: Record<string, number>;
  swaps?: number;
  tih_issued?: number;
  unissued?: { id: string; quote: string; tih: number }[];
  pending?: number;
};
type EhashMint = { url: string; held: Held | null };

export default defineComponent({
  name: "EhashMintsCard",
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
  },
  data() {
    return {
      mints: [] as EhashMint[],
      max: 20,
      url: "",
      busy: "",
    };
  },
  mounted() {
    this.load();
  },
  methods: {
    host(url: string): string {
      return url.replace(/^https?:\/\//, "");
    },
    /** What the mine holds there and has issued for it: real counts only. */
    caption(m: EhashMint): string {
      const h = m.held;
      if (!h || !h.swaps) return "No swaps yet";
      const units = Object.values(h.units || {});
      const ehash = units.reduce((a, b) => a + b, 0);
      const days = units.length;
      const parts = [
        `${ehash.toLocaleString()} ehash held (${days} ${
          days === 1 ? "day" : "days"
        })`,
        `${fmtHashes(h.tih_issued || 0)} issued in ${h.swaps} ${
          h.swaps === 1 ? "swap" : "swaps"
        }`,
      ];
      const owed = (h.unissued || []).reduce((a, u) => a + u.tih, 0);
      if (owed) parts.push(`${fmtHashes(owed)} not issued yet`);
      if (h.pending) parts.push(`${h.pending} waiting on the pool`);
      return parts.join(" · ");
    },
    show(v: any) {
      this.mints = Array.isArray(v?.mints) ? v.mints : [];
      if (typeof v?.max === "number") this.max = v.max;
    },
    async load() {
      try {
        this.show(await call(this.mint, "/api/ehash-mints"));
      } catch {
        // An older mine without the list: shows none.
      }
    },
    async post(body: any, busy: string, done: string): Promise<boolean> {
      this.busy = busy;
      try {
        this.show(await call(this.mint, "/api/ehash-mints", { body }));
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
          `Taking ehash from ${this.host(url)}`
        )
      )
        this.url = "";
    },
    remove(url: string) {
      this.$q
        .dialog({
          title: `Stop taking ehash from ${this.host(url)}?`,
          message:
            "Swaps from it are refused from now on. The ehash the mine already holds stays.",
          cancel: { flat: true, noCaps: true },
          ok: { label: "Stop", color: "negative", flat: true, noCaps: true },
        })
        .onOk(() =>
          this.post(
            { remove: url },
            url,
            `Stopped taking ehash from ${this.host(url)}`
          )
        );
    },
  },
});
</script>
