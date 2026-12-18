<template>
  <div class="share-replay" data-testid="share-replay">
    <q-btn
      v-if="!replay"
      v-show="canReplay"
      flat
      dense
      no-caps
      size="sm"
      icon="replay"
      :label="$t('ShareReplayControls.replay')"
      :loading="loading"
      data-testid="share-replay-start"
      @click="start"
    />
    <div v-else class="row no-wrap items-center">
      <q-btn
        flat
        dense
        round
        size="sm"
        :icon="playing ? 'pause' : 'play_arrow'"
        :aria-label="
          $t(playing ? 'ShareReplayControls.pause' : 'ShareReplayControls.play')
        "
        data-testid="share-replay-play"
        @click="toggle"
      />
      <q-slider
        class="col q-mx-sm"
        :model-value="pos"
        :min="replay.startMs"
        :max="Math.max(endMs, replay.startMs + 1)"
        :inner-max="liveMs"
        :step="0"
        dense
        color="primary"
        :aria-label="$t('ShareReplayControls.timeline')"
        data-testid="share-replay-slider"
        @update:model-value="dragTo"
        @change="seek"
      />
      <span
        class="text-caption text-grey-6 share-replay__time"
        data-testid="share-replay-time"
        >{{ clock }}</span
      >
      <q-btn
        flat
        dense
        round
        size="sm"
        icon="close"
        :aria-label="$t('ShareReplayControls.close')"
        data-testid="share-replay-close"
        @click="close"
      />
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, markRaw, type PropType } from "vue";
import { notifyWarning } from "src/js/notify";
import { ShareReplay, replayShares } from "src/js/share-replay";
import { useRedemptionSharesStore } from "src/stores/redemptionShares";

/** How often the timeline position is redrawn while playing, ms. */
const TICK_MS = 250;

/**
 * Replay button, then a play/pause button and a timeline you can drag
 * over a redemption's recorded shares (real time). Hands the replay to
 * the bar through `v-model:replay`; closing hands back null (live).
 *
 * While the redemption is open the timeline runs to its estimated finish
 * (`etaMs`) but can't be dragged past now, and shares recorded since
 * join it, at their real times.
 */
export default defineComponent({
  name: "ShareReplayControls",
  props: {
    /** The redemption's progress URL: its shares' key. */
    progressUrl: { type: String, required: true },
    replay: { type: Object as PropType<ShareReplay | null>, default: null },
    /** The redemption is still delivering. */
    open: { type: Boolean, default: false },
    /** Its estimated finish, ms since epoch (null: unknown). */
    etaMs: { type: Number as PropType<number | null>, default: null },
  },
  emits: ["update:replay"],
  data() {
    return {
      loading: false,
      pos: 0,
      /** Timeline end, and the furthest it can go (now while open). */
      endMs: 0,
      liveMs: 0,
      playing: false,
      /** The slider is being dragged. */
      dragging: false,
      /** It was playing when the drag began: plays on at the release. */
      resume: false,
      timer: null as ReturnType<typeof setInterval> | null,
      unsub: null as null | (() => void),
    };
  },
  computed: {
    /** Shares are held for it. */
    canReplay(): boolean {
      return this.held > 0;
    },
    /** Shares held for it. */
    held(): number {
      return useRedemptionSharesStore().records[this.progressUrl]?.held ?? 0;
    },
    clock(): string {
      return new Date(this.pos).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
    },
  },
  watch: {
    replay: {
      immediate: true,
      handler(r: ShareReplay | null) {
        this.unsub?.();
        this.unsub = r ? r.subscribe(() => this.refresh()) : null;
        r?.live(this.open, this.etaMs);
        this.refresh();
      },
    },
    open() {
      this.replay?.live(this.open, this.etaMs);
    },
    etaMs() {
      this.replay?.live(this.open, this.etaMs);
    },
    /** Shares recorded since join the replay. */
    held() {
      void this.addNew();
    },
    progressUrl() {
      this.close();
    },
  },
  beforeUnmount() {
    this.unsub?.();
    this.unsub = null;
    this.stopTimer();
    this.replay?.pause(performance.now());
  },
  methods: {
    async start() {
      this.loading = true;
      try {
        const rows = await useRedemptionSharesStore().sharesOf(
          this.progressUrl
        );
        const shares = replayShares(rows);
        if (!shares.length) {
          notifyWarning(this.$t("ShareReplayControls.none") as string);
          return;
        }
        const r = markRaw(new ShareReplay(shares));
        r.live(this.open, this.etaMs);
        this.$emit("update:replay", r);
        r.play(performance.now());
      } finally {
        this.loading = false;
      }
    },
    toggle() {
      const r = this.replay;
      if (!r) return;
      const now = performance.now();
      if (r.playing) r.pause(now);
      else r.play(now);
    },
    /** While dragging: the shares passed go across (or back) as the
     * finger moves. Playing waits until the release. */
    dragTo(v: number | null) {
      const r = this.replay;
      if (v === null || !r) return;
      const now = performance.now();
      if (!this.dragging) {
        this.dragging = true;
        this.resume = r.playing;
        r.pause(now);
      }
      this.pos = v;
      r.seek(v, now, true);
    },
    /** Released: lands there and plays on if it was playing. */
    seek(v: number | null) {
      const r = this.replay;
      this.dragging = false;
      if (!r || v === null) return;
      const now = performance.now();
      r.seek(v, now);
      if (this.resume) r.play(now);
      this.resume = false;
    },
    async addNew() {
      const r = this.replay;
      if (!r) return;
      const rows = await useRedemptionSharesStore().sharesOf(this.progressUrl);
      if (r === this.replay) r.add(replayShares(rows));
    },
    close() {
      this.replay?.pause(performance.now());
      if (this.replay) this.$emit("update:replay", null);
    },
    /** Shows where the replay is; ticks while it plays. */
    refresh() {
      const r = this.replay;
      const now = performance.now();
      if (!this.dragging) this.pos = r ? r.positionAt(now) : 0;
      this.endMs = r ? r.endMs : 0;
      this.liveMs = r ? r.liveMs : 0;
      this.playing = !!r && r.playing && !r.endedAt(now);
      // Open: now moves on, so the timeline does too.
      const tick = this.playing || (!!r && r.open);
      if (tick && !this.timer) {
        this.timer = setInterval(() => this.refresh(), TICK_MS);
      } else if (!tick) {
        this.stopTimer();
      }
    },
    stopTimer() {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
    },
  },
});
</script>

<style scoped>
.share-replay__time {
  font-variant-numeric: tabular-nums;
}
</style>
