<template>
  <div>
    <div class="op-section-title">Sats from other mints</div>
    <div class="op-card q-pa-md" data-testid="sat-mints">
      <div class="text-body2 op-muted q-mb-md">
        Buyers can pay with sats from these mints. Only add mints you trust.
      </div>
      <q-list v-if="mints.length" bordered separator class="rounded-borders">
        <q-item v-for="m in mints" :key="m.url" data-testid="sat-mint">
          <q-item-section>
            <q-item-label>{{ host(m.url) }}</q-item-label>
            <q-item-label caption data-testid="sat-mint-held">
              {{ heldLine(m) }}
            </q-item-label>
            <q-item-label
              v-if="m.last_melt"
              caption
              :class="m.last_melt.error ? 'text-negative' : ''"
              data-testid="sat-mint-last-melt"
            >
              {{ meltLine(m.last_melt) }}
            </q-item-label>
          </q-item-section>
          <q-item-section side>
            <div class="row no-wrap items-center q-gutter-xs">
              <q-btn
                v-if="m.balance_sats"
                flat
                dense
                no-caps
                label="Melt now"
                :loading="busy === `melt ${m.url}`"
                :disable="!!busy"
                @click="melt(m.url)"
                data-testid="sat-mint-melt"
              />
              <q-btn
                v-if="m.trusted !== false"
                flat
                round
                dense
                icon="close"
                :aria-label="`Stop taking sats from ${host(m.url)}`"
                :loading="busy === m.url"
                @click="remove(m.url)"
                data-testid="sat-mint-remove"
              />
            </div>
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
            :disable="trustedCount >= max"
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
            :disable="!url.trim() || trustedCount >= max"
            :loading="busy === 'add'"
            @click="add"
            data-testid="sat-mint-add"
          />
        </div>
      </div>
      <template v-if="batchable">
        <div class="text-subtitle2 q-mt-lg">Batch melts</div>
        <div class="text-body2 op-muted q-mb-sm" data-testid="sat-batch-note">
          {{
            meltAt == null
              ? "Off: each payment melts to your node at once, paying a Lightning fee each time."
              : `Payments are held per mint and melted to your node at ${fmtSats(
                  meltAt
                )}.`
          }}
        </div>
        <div
          class="text-body2 text-warning q-mb-sm"
          data-testid="sat-custody-note"
        >
          Held sats are that mint's IOU until melted. If the mint fails, they're
          lost.
        </div>
        <div class="row q-col-gutter-sm items-start">
          <div class="col">
            <q-input
              v-model.number="meltAtInput"
              outlined
              dense
              type="number"
              min="1"
              :max="maxMeltAt"
              label="Melt at (sats)"
              placeholder="Empty: melt each payment"
              @keyup.enter="saveMeltAt"
              data-testid="sat-melt-at"
            />
          </div>
          <div class="col-auto">
            <q-btn
              unelevated
              no-caps
              color="primary"
              label="Save"
              :disable="!meltAtChanged"
              :loading="busy === 'melt_at'"
              @click="saveMeltAt"
              data-testid="sat-melt-at-save"
            />
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { call, type OperatorMint } from "../api";
import { fmtSats } from "../format";

type BatchMelt = {
  at_ms: number;
  sats: number;
  fee_sats: number;
  error?: string;
};

type SatMint = {
  url: string;
  balance_sats: number | null;
  /** False: no longer trusted, listed while sats are held there. */
  trusted?: boolean;
  last_melt?: BatchMelt | null;
};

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
      /** The mine's batch threshold; null: off. */
      meltAt: null as number | null,
      /** Whether the mine knows batch melts at all (older mines don't). */
      batchable: false,
      maxMeltAt: 100_000_000,
      meltAtInput: "" as number | "",
    };
  },
  computed: {
    trustedCount(): number {
      return this.mints.filter((m) => m.trusted !== false).length;
    },
    /** The typed threshold, null for empty, NaN when not a whole number. */
    typedMeltAt(): number | null {
      const v = this.meltAtInput as any;
      if (v === "" || v == null) return null;
      const n = Number(v);
      return Number.isInteger(n) && n >= 1 && n <= this.maxMeltAt ? n : NaN;
    },
    meltAtChanged(): boolean {
      const t = this.typedMeltAt;
      return !Number.isNaN(t) && t !== this.meltAt;
    },
  },
  mounted() {
    this.load();
  },
  methods: {
    fmtSats,
    host(url: string): string {
      return url.replace(/^https?:\/\//, "");
    },
    heldLine(m: SatMint): string {
      const held = m.balance_sats ? `${fmtSats(m.balance_sats)} held` : "";
      if (m.trusted === false)
        return held ? `${held} · no longer taken` : "No longer taken";
      return held || m.url;
    },
    meltLine(b: BatchMelt): string {
      const when = new Date(b.at_ms).toLocaleString();
      if (b.error) return `Last melt failed ${when}: ${b.error}`;
      const fee = `${b.fee_sats} sat fee`;
      return `Last melt ${when}: ${fmtSats(b.sats)} to your node, ${fee}`;
    },
    show(v: any) {
      this.mints = Array.isArray(v?.mints) ? v.mints : [];
      if (typeof v?.max === "number") this.max = v.max;
      if (v && "melt_at_sats" in v) {
        this.batchable = true;
        this.meltAt =
          typeof v.melt_at_sats === "number" ? v.melt_at_sats : null;
        this.meltAtInput = this.meltAt ?? "";
      }
      if (typeof v?.max_melt_at_sats === "number")
        this.maxMeltAt = v.max_melt_at_sats;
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
        // A failed melt shows on its row.
        if (body?.melt) await this.load();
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
    melt(url: string) {
      if (this.busy) return;
      return this.post(
        { melt: url },
        `melt ${url}`,
        `Melted sats held at ${this.host(url)}`
      );
    },
    saveMeltAt() {
      if (!this.meltAtChanged || this.busy) return;
      const at = this.typedMeltAt;
      return this.post(
        { melt_at_sats: at },
        "melt_at",
        at == null ? "Each payment melts at once" : `Melting at ${fmtSats(at)}`
      );
    },
    remove(url: string) {
      this.$q
        .dialog({
          title: `Stop taking sats from ${this.host(url)}?`,
          message:
            "Payments already asked for are refused from now on. Sats held there stay listed until melted.",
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
