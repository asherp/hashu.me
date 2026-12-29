<template>
  <div v-if="backups" data-testid="backups">
    <div class="op-section-title">Backups</div>
    <div class="op-card q-pa-md text-body2">
      <div v-if="backups.error" class="op-muted" data-testid="backups-error">
        Can't read backups: {{ backups.error }}.
      </div>
      <template v-else-if="backups.last">
        <div class="row items-center no-wrap">
          <div class="col">
            Last backup
            <span data-testid="backups-last">{{
              ok ? fmtAgo(ok.finished_ms, now) : "none yet"
            }}</span>
            <span v-if="ok?.bytes != null" class="op-muted">
              · {{ fmtBytes(ok.bytes) }}</span
            >
          </div>
          <q-badge
            :color="backups.warning ? 'negative' : 'positive'"
            :label="backups.warning || 'ok'"
            data-testid="backups-badge"
          />
        </div>
        <div
          v-if="!backups.last.ok"
          class="text-negative q-mt-xs"
          data-testid="backups-failed"
        >
          Failed {{ fmtAgo(backups.last.finished_ms, now) }}:
          {{ backups.last.error }}
        </div>
        <div
          v-else-if="backups.warning === 'late'"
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
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { fmtAgo } from "../format";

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
};

export function fmtBytes(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

export default defineComponent({
  name: "BackupsCard",
  props: {
    backups: { type: Object as PropType<Backups | null>, default: null },
    now: { type: Number, default: () => Date.now() },
  },
  computed: {
    ok(): BackupRun | null | undefined {
      return this.backups?.last_ok;
    },
  },
  methods: { fmtAgo, fmtBytes },
});
</script>
