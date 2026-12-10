<template>
  <div>
    <div class="op-section-title">Ehash from mining pools</div>
    <div class="op-card q-pa-md" data-testid="ehash-mints">
      <div class="text-body2 op-muted q-mb-md">
        Miners can swap ehash from these pools for TiH. Each day's ehash buys
        the work it stands for, at the share scale the pool publishes that day
        (32 TiH per ehash at scale 13); days without a scale are refused. The
        mine makes their ehash fungible with any other pool that accepts
        SHA-256 hashes. Ehash swapped in shows below: withdraw a day as a
        token, or convert a paid-out day to msat at the pool and pay a
        Lightning invoice from it. Only add pools you trust to pay it out.
      </div>
      <q-list v-if="mints.length" bordered separator class="rounded-borders">
        <div v-for="m in mints" :key="m.url" data-testid="ehash-mint">
          <q-item>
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
          <q-item
            v-for="d in m.days || []"
            :key="d.unit"
            dense
            class="q-pl-lg"
            data-testid="ehash-day"
          >
            <q-item-section>
              <q-item-label>
                {{ dayName(d) }} · {{ d.ehash.toLocaleString() }} ehash
              </q-item-label>
              <q-item-label caption>{{ stage(d) }}</q-item-label>
            </q-item-section>
            <q-item-section side>
              <div class="row q-gutter-xs no-wrap">
                <q-btn
                  v-if="d.stage === 'paid' || d.converting"
                  flat
                  dense
                  no-caps
                  color="primary"
                  label="Convert"
                  :loading="busy === `convert ${m.url} ${d.unit}`"
                  :disable="!!busy"
                  @click="convert(m.url, d)"
                  data-testid="ehash-day-convert"
                />
                <q-btn
                  flat
                  dense
                  no-caps
                  label="Withdraw"
                  :loading="busy === `withdraw ${m.url} ${d.unit}`"
                  :disable="!!busy"
                  @click="withdraw(m.url, d)"
                  data-testid="ehash-day-withdraw"
                />
              </div>
            </q-item-section>
          </q-item>
          <q-item v-if="m.msat" class="q-pl-lg" data-testid="ehash-msat">
            <q-item-section>
              <q-item-label>
                {{ m.msat.toLocaleString() }} msat converted, held at the pool
              </q-item-label>
              <div class="row q-col-gutter-sm items-start q-mt-xs">
                <div class="col">
                  <q-input
                    v-model="invoices[m.url]"
                    outlined
                    dense
                    label="Lightning invoice"
                    placeholder="lnbc…"
                    data-testid="ehash-invoice"
                  />
                </div>
                <div class="col-auto">
                  <q-btn
                    unelevated
                    no-caps
                    color="primary"
                    label="Pay"
                    :disable="!(invoices[m.url] || '').trim() || !!busy"
                    :loading="busy === `pay ${m.url}`"
                    @click="pay(m.url)"
                    data-testid="ehash-pay"
                  />
                </div>
              </div>
            </q-item-section>
          </q-item>
        </div>
      </q-list>
      <div v-else class="text-body2" data-testid="ehash-mints-none">
        None yet: the mine takes no ehash.
      </div>
      <div v-if="token" class="q-mt-md" data-testid="ehash-token">
        <div class="text-body2 q-mb-xs">
          Withdrawn: the mine no longer holds this ehash. Copy the token into a
          wallet that takes it.
        </div>
        <q-input
          :model-value="token"
          outlined
          dense
          readonly
          autogrow
          input-class="text-caption"
        >
          <template #append>
            <q-btn
              flat
              round
              dense
              icon="content_copy"
              aria-label="Copy token"
              @click="copy(token)"
            />
          </template>
        </q-input>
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
type Day = {
  unit: string;
  ehash: number;
  number?: number | null;
  stage?: "mining" | "waiting" | "paid" | null;
  msat_due?: number | null;
  converting?: boolean;
};
type EhashMint = {
  url: string;
  held: Held | null;
  days?: Day[];
  msat?: number | null;
};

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
      invoices: {} as Record<string, string>,
      token: "",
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
    dayName(d: Day): string {
      return d.number == null ? d.unit.slice(-8) : `Day ${d.number}`;
    },
    /** Where the day stands at the pool, from the pool's own list. */
    stage(d: Day): string {
      if (d.converting)
        return "Converting: the pool's answer was lost, convert again to fetch it";
      switch (d.stage) {
        case "paid":
          return d.msat_due == null
            ? "Paid out"
            : `Paid out: converts to ${d.msat_due.toLocaleString()} msat`;
        case "waiting":
          return "Day closed, waiting for the pool's payout";
        case "mining":
          return "Still mining";
        default:
          return "The pool didn't say";
      }
    },
    copy(text: string) {
      navigator.clipboard?.writeText(text);
      this.$q.notify({ message: "Copied", position: "top" });
    },
    async convert(mint: string, d: Day) {
      await this.act(
        { convert: { mint, unit: d.unit } },
        `convert ${mint} ${d.unit}`,
        (done) =>
          `Converted ${done.ehash.toLocaleString()} ehash to ${done.msat.toLocaleString()} msat`
      );
    },
    withdraw(mint: string, d: Day) {
      this.$q
        .dialog({
          title: `Withdraw ${this.dayName(d)}?`,
          message: `The mine hands its ${d.ehash.toLocaleString()} ehash to you as a token and stops holding it.`,
          cancel: { flat: true, noCaps: true },
          ok: { label: "Withdraw", flat: true, noCaps: true },
        })
        .onOk(async () => {
          const done = await this.act(
            { withdraw: { mint, unit: d.unit } },
            `withdraw ${mint} ${d.unit}`,
            (done) => `Withdrew ${done.ehash.toLocaleString()} ehash`
          );
          if (done) this.token = done.token;
        });
    },
    async pay(mint: string) {
      const invoice = (this.invoices[mint] || "").trim();
      if (!invoice) return;
      const done = await this.act(
        { pay: { mint, invoice } },
        `pay ${mint}`,
        (done) =>
          `Paid ${done.msat.toLocaleString()} msat (fee ${done.fee_msat.toLocaleString()} msat)`
      );
      if (done) this.invoices[mint] = "";
    },
    /** An action on held ehash; its result (`done`), or null. */
    async act(
      body: any,
      busy: string,
      say: (done: any) => string
    ): Promise<any> {
      if (this.busy) return null;
      this.busy = busy;
      try {
        const v: any = await call(this.mint, "/api/ehash-mints", { body });
        this.show(v);
        this.$q.notify({ message: say(v.done || {}), position: "top" });
        return v.done || {};
      } catch (e: any) {
        this.$q.notify({
          type: "negative",
          message: e?.message || String(e),
          position: "top",
        });
        return null;
      } finally {
        this.busy = "";
      }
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
