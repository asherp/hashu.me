<template>
  <div v-if="pool && pool.available" data-testid="expired-pool">
    <div class="op-section-title">Expired epochs</div>
    <div class="op-card q-pa-md">
      <q-banner
        v-if="stall"
        dense
        rounded
        class="op-alert op-alert-error q-mb-md"
        data-testid="expired-pool-stalled"
      >
        <template #avatar>
          <q-icon name="error" size="20px" />
        </template>
        <div class="text-weight-medium">{{ stall.title }}</div>
        <div class="text-caption op-muted">{{ stall.detail }}</div>
      </q-banner>
      <div class="row items-center no-wrap q-mb-sm">
        <div class="col text-body2">
          {{
            pool.on
              ? "When an epoch ends, its unredeemed hashes are mined into this pool and holders claim the ehash it pays."
              : "When an epoch ends, its vouchers convert 1:1 to the current epoch."
          }}
        </div>
        <q-toggle
          color="primary"
          :model-value="!!pool.on"
          aria-label="Mine expired epochs into a pool"
          :disable="!!busy"
          @update:model-value="toggle"
          data-testid="expired-pool-toggle"
        />
      </div>
      <div
        class="text-caption op-muted q-mb-md"
        data-testid="expired-pool-status"
      >
        {{ status }}
      </div>
      <div v-if="pots.length" class="q-mb-md" data-testid="expired-pool-pots">
        <div
          v-for="p in pots"
          :key="p.epoch"
          class="q-py-sm"
          data-testid="expired-pool-pot"
        >
          <div class="row items-baseline no-wrap">
            <div class="col text-body2">Epoch {{ p.epoch }}</div>
            <div class="text-caption op-muted">{{ p.state }}</div>
          </div>
          <div class="text-caption op-muted">
            {{ p.owed }} TiH unredeemed · {{ p.claimed }} TiH claimed
          </div>
          <div
            v-for="h in p.held"
            :key="h.mint"
            class="text-caption"
            style="word-break: break-all"
          >
            {{ h.amount }} ehash held at {{ h.host }}
            <div v-if="h.work" class="op-muted">{{ h.work }}</div>
          </div>
          <div v-if="p.total" class="text-caption">{{ p.total }}</div>
          <div v-if="!p.held.length" class="text-caption op-muted">
            No ehash yet
          </div>
          <q-btn
            v-if="p.releasable"
            flat
            dense
            no-caps
            color="negative"
            label="Release"
            :loading="busy === `release:${p.epoch}`"
            @click="release(p.epoch, p.owed)"
            data-testid="expired-pool-release"
          />
        </div>
      </div>
      <q-input
        v-model="form.mint"
        outlined
        dense
        type="url"
        label="Pool mint URL"
        placeholder="https://mint.hashpool.dev"
        class="q-mb-sm"
        @update:model-value="dirty = true"
        data-testid="expired-pool-mint"
      />
      <q-input
        v-model="form.stratum"
        outlined
        dense
        label="Pool stratum URL"
        placeholder="stratum+tcp://host:port"
        class="q-mb-sm"
        @update:model-value="dirty = true"
        data-testid="expired-pool-stratum"
      />
      <q-input
        v-model="form.worker"
        outlined
        dense
        label="Worker"
        :placeholder="pool.default_worker || ''"
        :hint="pool.user ? `Username: ${pool.user}` : undefined"
        @update:model-value="dirty = true"
        data-testid="expired-pool-worker"
      />
      <div
        v-for="(b, i) in form.backups"
        :key="i"
        class="q-mt-lg"
        data-testid="expired-pool-backup"
      >
        <div class="row items-center q-mb-xs">
          <div class="col text-body2">Backup {{ i + 1 }}</div>
          <q-btn
            flat
            dense
            no-caps
            label="Remove"
            @click="removeBackup(i)"
            data-testid="expired-pool-backup-remove"
          />
        </div>
        <q-input
          v-model="b.mint"
          outlined
          dense
          type="url"
          label="Backup pool mint URL"
          class="q-mb-sm"
          @update:model-value="dirty = true"
        />
        <q-input
          v-model="b.stratum"
          outlined
          dense
          label="Backup pool stratum URL"
          @update:model-value="dirty = true"
        />
      </div>
      <div class="q-mt-md">
        <q-btn
          v-if="form.backups.length < (pool.max_backups ?? 3)"
          flat
          dense
          no-caps
          color="primary"
          icon="add"
          label="Add backup pool"
          @click="addBackup"
          data-testid="expired-pool-backup-add"
        />
      </div>
      <q-btn
        v-if="pool.on"
        unelevated
        no-caps
        color="primary"
        class="q-mt-md"
        label="Save"
        :disable="!dirty"
        :loading="busy === 'save'"
        @click="save"
        data-testid="expired-pool-save"
      />
      <div
        class="text-caption q-mt-md"
        :class="pool.on ? 'op-muted' : 'text-warning'"
        data-testid="expired-pool-warning"
      >
        {{ warning }}
      </div>
      <div
        v-if="note"
        class="text-caption op-muted q-mt-sm"
        data-testid="expired-pool-note"
      >
        {{ note }}
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { call, type OperatorMint } from "../api";
import { expiredStalledAlert, type Alert } from "../alerts";

type Sealed = {
  epoch: number;
  owed_tih: number;
  claimed_tih: number;
  mined?: boolean;
  settled: boolean;
  /** TiH mined on top of what is owed because the pool paid short. */
  topup_tih?: number;
  /** The operator released it: its ehash is claimed first, the rest
   * converts 1:1. */
  released?: boolean;
  /** Settled short: claims get full value (released pots with ehash). */
  short?: boolean;
  /** TiH a claim can take now. */
  claimable_tih?: number;
  /** TiH of its vouchers converted 1:1 into a later epoch. */
  rolled_tih?: number;
  /** Its ehash is used up: the vouchers left convert 1:1. */
  rolling?: boolean;
  /** Ehash held for the epoch, by pool unit. */
  ehash?: Record<string, number>;
  /** The pool mint of each unit not at the main pool's mint. */
  pools?: Record<string, string>;
  /** TiH each unit's ehash stands for at its pool's share scale; null
   * when unknown (pool didn't answer, or no fixed work per ehash). */
  ehash_tih?: Record<string, number | null>;
};

/** "≈ 49,376 TiH · 96% of unclaimed": the work an amount of ehash stands
 * for, and how much of the epoch's TiH not claimed yet it covers. */
function work(tih: number | null, p: Sealed): string {
  if (tih == null) return "";
  // Vouchers converted 1:1 (rolled forward) aren't owed ehash either.
  const left = p.owed_tih - p.claimed_tih - (p.rolled_tih ?? 0);
  const pct = (100 * tih) / left;
  const share =
    left > 0
      ? ` · ${pct >= 10 ? Math.round(pct) : pct.toFixed(1)}% of unclaimed`
      : "";
  return `≈ ${tih.toLocaleString()} TiH${share}`;
}

function host(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
/** `GET /api/expired-pool` (hashu #228 designated pool). */
export type ExpiredPool = {
  /** Epochs on: the mine can have a pool. */
  available: boolean;
  on: boolean;
  mint: string | null;
  stratum: string | null;
  worker: string | null;
  /** Where the setting comes from: the operator's or the environment's. */
  source: "settings" | "env" | null;
  /** The pool mint the mine runs now. */
  running_mint?: string | null;
  default_worker?: string;
  /** Backup ehash pools, in order. */
  backups?: { mint: string; stratum: string }[];
  max_backups?: number;
  user?: string | null;
  since_epoch?: number | null;
  current_epoch?: number | null;
  /** Unix seconds the current epoch is expected to end. */
  ends_at?: number | null;
  sealed?: Record<string, Sealed>;
  /** Mining sealed epochs has made no progress for an hour: why
   * (`mint`: its mint isn't answering, `work`: no work reaches it). */
  stalled?: { since_ms: number; why: string } | null;
  /** The pool the mine runs now. */
  running_mint?: string | null;
};

function when(s: number): string {
  return new Date(s * 1000).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default defineComponent({
  name: "ExpiredPoolCard",
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
  },
  data() {
    return {
      pool: null as ExpiredPool | null,
      form: {
        mint: "",
        stratum: "",
        worker: "",
        backups: [] as { mint: string; stratum: string }[],
      },
      dirty: false,
      busy: "",
    };
  },
  computed: {
    sealed(): Sealed[] {
      return Object.values(this.pool?.sealed || {});
    },
    /** Sealed epochs, newest first: TiH left unredeemed and claimed, and
     * the ehash held for each, summed by pool mint. */
    pots(): {
      epoch: number;
      state: string;
      owed: string;
      claimed: string;
      held: { mint: string; host: string; amount: string; work: string }[];
      total: string;
      releasable: boolean;
    }[] {
      const main = this.pool?.running_mint || this.pool?.mint || "";
      return [...this.sealed]
        .sort((a, b) => b.epoch - a.epoch)
        .map((p) => {
          const by: Record<string, { ehash: number; tih: number | null }> = {};
          for (const [unit, n] of Object.entries(p.ehash || {})) {
            const m = p.pools?.[unit] || main;
            const b = (by[m] ||= { ehash: 0, tih: 0 });
            b.ehash += n;
            const t = p.ehash_tih?.[unit];
            b.tih = b.tih == null || t == null ? null : b.tih + t;
          }
          const pools = Object.values(by);
          const all =
            pools.length > 1 && pools.every((b) => b.tih != null)
              ? pools.reduce((a, b) => a + (b.tih as number), 0)
              : null;
          return {
            epoch: p.epoch,
            state: p.rolling
              ? "Ehash used up: converts 1:1"
              : p.released
              ? p.short
                ? `Released: ${(
                    p.claimable_tih ?? 0
                  ).toLocaleString()} TiH to claim, then 1:1`
                : "Released: converts 1:1"
              : p.settled
              ? "Claims open"
              : p.mined
              ? "Collecting ehash"
              : p.topup_tih
              ? `Topping up ${p.topup_tih.toLocaleString()} TiH`
              : "Mining",
            owed: p.owed_tih.toLocaleString(),
            claimed: p.claimed_tih.toLocaleString(),
            held: Object.entries(by).map(([m, b]) => ({
              mint: m,
              host: host(m),
              amount: b.ehash.toLocaleString(),
              work: work(b.tih, p),
            })),
            total: all == null ? "" : `In all ${work(all, p)}`,
            releasable: !p.settled,
          };
        });
    },
    /** The operator's alert when mining sealed epochs is stuck. */
    stall(): Alert | null {
      const st = this.pool?.stalled;
      return st ? expiredStalledAlert(st, this.pool?.running_mint) : null;
    },
    /** The current epoch and when it ends, as words. */
    current(): string {
      const p = this.pool;
      if (!p || p.current_epoch == null) return "the current epoch";
      return `epoch ${p.current_epoch}${
        p.ends_at ? `, ends about ${when(p.ends_at)}` : ""
      }`;
    },
    status(): string {
      const p = this.pool;
      if (!p) return "";
      const parts: string[] = [];
      if (p.on) {
        parts.push(
          p.since_epoch != null && p.since_epoch !== p.current_epoch
            ? `Sealing since epoch ${p.since_epoch}`
            : `Sealing from ${this.current}`
        );
      }
      const open = this.sealed.filter((s) => !s.settled).length;
      parts.push(
        this.sealed.length
          ? `${this.sealed.length} sealed${
              open ? `, ${open} still mining` : ""
            }`
          : "None sealed yet"
      );
      return parts.join(" · ");
    },
    warning(): string {
      if (this.pool?.on)
        return "Turning it off stops sealing epochs that end later: their vouchers convert 1:1 again. Epochs already sealed stay sealed, are still mined into the pool they were sealed into, and stay claimable.";
      return `Turning this on seals every epoch that ends from now on, starting with the current one (${this.current}). A sealed epoch's vouchers no longer redeem as hashrate or convert to a later epoch: what holders left unredeemed is mined into this pool, and they claim a share of the ehash it pays in the Hashu wallet. Stock Cashu wallets can't claim, and can't receive expired vouchers.`;
    },
    note(): string {
      const p = this.pool;
      if (!p) return "";
      const out = [
        "Backup pools must be ehash pools too: when the main pool is down the mine's redemption moves to the next one, with its own key there, and holders are paid from whichever pool paid.",
      ];
      if (p.source === "env")
        out.push(
          "Set from HASHU_EXPIRED_POOL_* until you save here; what you save here wins from then on."
        );
      return out.join(" ");
    },
  },
  mounted() {
    this.load();
  },
  methods: {
    show(v: ExpiredPool) {
      this.pool = v;
      this.form = {
        mint: v.mint || "",
        stratum: v.stratum || "",
        worker: v.worker || "",
        backups: (v.backups || []).map((b) => ({ ...b })),
      };
      this.dirty = false;
    },
    async load() {
      try {
        this.show(await call(this.mint, "/api/expired-pool"));
      } catch {
        // An older mine without the setting: the card stays hidden.
      }
    },
    async post(
      body: any,
      busy: string,
      done: string,
      path = "/api/expired-pool"
    ): Promise<boolean> {
      if (this.busy) return false;
      this.busy = busy;
      try {
        this.show(await call(this.mint, path, { body }));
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
    body() {
      return {
        on: true,
        mint: this.form.mint.trim(),
        stratum: this.form.stratum.trim(),
        worker: this.form.worker.trim(),
        backups: this.form.backups
          .map((b) => ({ mint: b.mint.trim(), stratum: b.stratum.trim() }))
          .filter((b) => b.mint || b.stratum),
      };
    },
    addBackup() {
      this.form.backups.push({ mint: "", stratum: "" });
      this.dirty = true;
    },
    removeBackup(i: number) {
      this.form.backups.splice(i, 1);
      this.dirty = true;
    },
    toggle(on: boolean) {
      if (!on) {
        return this.post({ on: false }, "off", "Expired epochs: sealing off");
      }
      const body = this.body();
      if (!body.mint || !body.stratum) {
        this.$q.notify({
          type: "negative",
          message: "Enter the pool's mint URL and its stratum URL first.",
          position: "top",
        });
        return;
      }
      this.$q
        .dialog({
          title: "Seal expired epochs?",
          message: this.warning,
          cancel: { flat: true, noCaps: true },
          ok: { label: "Turn on", flat: true, noCaps: true },
        })
        .onOk(() =>
          this.post(body, "on", "Expired epochs: mined into the pool")
        );
    },
    save() {
      return this.post(this.body(), "save", "Saved");
    },
    /** The last resort for an epoch no ehash pool will mine. */
    release(epoch: number, owed: string) {
      this.$q
        .dialog({
          title: `Release epoch ${epoch}?`,
          message: `Mining it stops now. Its holders claim the ehash already earned for it at full value; what that doesn't cover of its ${owed} TiH unredeemed converts 1:1 to the current epoch on demand, and the mine owes that hashrate again. This can't be undone.`,
          cancel: { flat: true, noCaps: true },
          ok: { label: "Release", flat: true, noCaps: true, color: "negative" },
        })
        .onOk(() =>
          this.post(
            { epoch },
            `release:${epoch}`,
            `Epoch ${epoch} released: ehash claimed first, the rest 1:1`,
            "/api/expired-pool/release"
          )
        );
    },
  },
});
</script>
