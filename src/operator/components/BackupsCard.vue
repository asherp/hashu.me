<template>
  <div v-if="b" data-testid="backups">
    <div class="op-section-title">Backups</div>
    <div class="op-card q-pa-md text-body2">
      <div v-if="b.error" class="op-muted" data-testid="backups-error">
        Can't read backups: {{ b.error }}.
      </div>
      <template v-else-if="b.last">
        <div class="row items-center no-wrap">
          <div class="col">
            Last backup
            <span data-testid="backups-last">{{
              ok ? fmtAgo(ok.finished_ms, t) : "none yet"
            }}</span>
            <span v-if="ok?.bytes != null" class="op-muted">
              · {{ fmtBytes(ok.bytes) }}</span
            >
          </div>
          <q-badge
            :color="b.warning ? 'negative' : 'positive'"
            :label="b.warning || 'ok'"
            data-testid="backups-badge"
          />
        </div>
        <div
          v-if="!b.last.ok"
          class="text-negative q-mt-xs"
          data-testid="backups-failed"
        >
          Failed {{ fmtAgo(b.last.finished_ms, t) }}:
          {{ b.last.error }}
        </div>
        <div
          v-else-if="b.warning === 'late'"
          class="text-negative q-mt-xs"
          data-testid="backups-late"
        >
          None in 36 hours. Check the backup service.
        </div>
        <div class="text-caption op-muted q-mt-sm">
          Nightly, encrypted, to Backblaze B2.
        </div>
      </template>
      <div v-else class="op-muted" data-testid="backups-none">
        No backup has run. Set the HASHU_BACKUP_* settings and start the backup
        service.
      </div>
      <div v-if="!b.error" class="row items-center q-gutter-sm q-mt-sm">
        <q-btn
          unelevated
          no-caps
          color="primary"
          :label="
            b.request?.state === 'running' ? 'Backing up…' : 'Back up now'
          "
          :disable="!!b.request"
          :loading="busy"
          data-testid="backups-now"
          @click="backUpNow"
        />
        <span
          v-if="requestNote"
          class="text-caption op-muted"
          data-testid="backups-request"
          >{{ requestNote }}</span
        >
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { fmtAgo } from "../format";
import { call, type OperatorMint } from "../api";

/** One run of the mine's backup job. */
export type BackupRun = {
  name: string;
  started_ms: number;
  finished_ms: number;
  ok: boolean;
  bytes: number | null;
  error: string | null;
};

/** `backups` in `GET /api/operator`: null without an ops database. */
export type Backups = {
  last?: BackupRun | null;
  last_ok?: BackupRun | null;
  warning?: "failed" | "late" | null;
  error?: string;
  /** "Back up now" not done yet. */
  request?: {
    state: "waiting" | "running";
    requested_ms: number;
    started_ms?: number;
  } | null;
};

/** A request nobody took in this long: the backup service isn't running. */
export const UNTAKEN_MS = 2 * 60_000;

export function fmtBytes(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

export default defineComponent({
  name: "BackupsCard",
  props: {
    backups: { type: Object as PropType<Backups | null>, default: null },
    mint: { type: Object as PropType<OperatorMint>, default: null },
    /** Fixed clock for tests; else the time of the latest snapshot. */
    now: { type: Number, default: null },
  },
  data() {
    return {
      /** The answer to "Back up now", until the next poll. */
      posted: null as Backups | null,
      busy: false,
    };
  },
  watch: {
    backups() {
      this.posted = null;
    },
  },
  computed: {
    b(): Backups | null {
      return this.posted || this.backups;
    },
    /** Recomputed with each new snapshot, so "ago" moves on. */
    t(): number {
      return this.b ? this.now ?? Date.now() : 0;
    },
    requestNote(): string {
      const r = this.b?.request;
      if (!r) return "";
      if (r.state === "running")
        return `Started ${fmtAgo(r.started_ms, this.t)}`;
      return this.t - r.requested_ms > UNTAKEN_MS
        ? "Not picked up. Is the backup service running?"
        : "Starting within 30 s…";
    },
    ok(): BackupRun | null | undefined {
      return this.b?.last_ok;
    },
  },
  methods: {
    fmtAgo,
    fmtBytes,
    async backUpNow() {
      if (!this.mint || this.busy) return;
      this.busy = true;
      try {
        this.posted = await call(this.mint, "/api/backup-now", { body: {} });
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
  },
});
</script>
