<template>
  <div
    v-if="timeline"
    class="share-replay row no-wrap items-center"
    data-testid="share-replay"
  >
    <q-slider
      class="col q-mr-sm"
      :model-value="pos"
      :min="timeline.startMs"
      :max="sliderMax"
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
      v-if="!atLive"
      flat
      dense
      no-caps
      size="sm"
      class="q-ml-xs share-replay__speed"
      :label="speedLabel"
      :color="rate > 1 ? 'primary' : 'grey-6'"
      :aria-label="$t('ShareReplayControls.speed')"
      data-testid="share-replay-speed"
      @click="nextSpeed"
    />
    <q-btn
      flat
      round
      dense
      size="sm"
      class="q-ml-xs"
      :icon="shareSounds ? 'volume_up' : 'volume_off'"
      :color="shareSounds ? 'primary' : 'grey-6'"
      :aria-label="$t('ShareReplayControls.sound')"
      :aria-pressed="shareSounds ? 'true' : 'false'"
      data-testid="share-sound-toggle"
      @click="toggleSound"
    />
  </div>
</template>

<script lang="ts">
import { defineComponent, markRaw, type PropType } from "vue";
import {
  ShareReplay,
  nextRate,
  replayShares,
  validRate,
} from "src/js/share-replay";
import { useRedemptionSharesStore } from "src/stores/redemptionShares";
import { useSettingsStore } from "src/stores/settings";
import {
  stopChime,
  stopShareNotes,
  unlockShareAudio,
} from "src/js/share-audio";

/** How often the timeline position is redrawn while playing, ms. */
const TICK_MS = 250;
/** A replay back at now hands back to live after this long, ms (the
 * shares still landing finish first). */
const SETTLE_MS = 2000;

/**
 * A play/pause button and a timeline over a redemption's recorded
 * shares, shown as soon as any are held. It sits at now (live) until
 * you play or drag it; then it hands the replay to the bar through
 * `v-model:replay` (real time, or faster with the speed button). × hands back null: live again.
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
    /** Paused: the time it still needs, ms; the finish moves on with now
     * (Asher 12-19: a pause delays it, it doesn't end it). */
    pausedLeftMs: { type: Number as PropType<number | null>, default: null },
    /** The redemption's size, TiH: while open, the thumb sits at the
     * share of it delivered (null: unknown, it runs to `etaMs`). */
    amountTih: { type: Number as PropType<number | null>, default: null },
  },
  /** `ended`: a drag of a finished one was released at its end (Asher
   * 12-26: that plays the finishing chime). */
  emits: ["update:replay", "ended"],
  data() {
    return {
      /** The recorded shares, loaded as they're held; handed to the
       * bar as the replay once you play or drag. */
      timeline: null as ShareReplay | null,
      /** Handed to the bar, before the prop comes back. */
      handed: null as ShareReplay | null,
      /** Where the handed replay started (now, what the bar showed). */
      handedFrom: 0,
      pos: 0,
      /** Timeline end, and the furthest it can go (now while open). */
      endMs: 0,
      liveMs: 0,
      /** Open: the share of the redemption delivered by now (0: unknown). */
      doneFrac: 0,
      /** The slider is being dragged. */
      dragging: false,
      /** When the replay got back to now (0: it isn't there). */
      atNowSince: 0,
      timer: null as ReturnType<typeof setInterval> | null,
      unsub: null as null | (() => void),
    };
  },
  computed: {
    /** Each landing share plays a note (src/js/share-audio.ts). */
    shareSounds(): boolean {
      return useSettingsStore().shareSounds;
    },
    /** Replay speed, times real time: one wallet setting, so a change
     * in one redemption carries over to the others (Asher 12-27). */
    rate(): number {
      return validRate(useSettingsStore().replayRate);
    },
    /** At now on an open redemption (Live): it plays in real time, so
     * the speed button is hidden until you drag back; shown there it
     * read as a hashrate multiplier (Asher 12-30). */
    atLive(): boolean {
      return this.open && !(this.replay || this.handed) && !this.dragging;
    },
    /** The track's end. Finished: the last share. Open: where now sits
     * at the share delivered, so the thumb only moves on as shares land.
     * Ending it at the estimated finish pulled the thumb back each time
     * that estimate moved later (a rig left); the clock still shows it.
     * With no size known, the estimate. */
    sliderMax(): number {
      const t = this.timeline;
      if (!t) return 1;
      const start = t.startMs;
      const end =
        this.open && this.doneFrac > 0
          ? start + (this.liveMs - start) / this.doneFrac
          : this.endMs;
      return Math.max(end, start + 1);
    },
    speedLabel(): string {
      return `${this.rate}×`;
    },
    /** Shares held for it. */
    held(): number {
      return useRedemptionSharesStore().records[this.progressUrl]?.held ?? 0;
    },
    /** At now (live): the timeline's end, the estimated finish while
     * open (Asher 12-18). Replaying or dragging: the playhead's time. */
    clock(): string {
      const away = !!(this.replay || this.handed) || this.dragging;
      return new Date(away ? this.pos : this.endMs).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
    },
  },
  watch: {
    /** Changed here or in another redemption's sheet. */
    rate(r: number) {
      this.timeline?.setRate(r, performance.now());
    },
    replay: {
      immediate: true,
      handler(r: ShareReplay | null) {
        if (!r) this.handed = null;
        this.unsub?.();
        this.unsub = r ? r.subscribe(() => this.refresh()) : null;
        this.refresh();
      },
    },
    open() {
      this.timeline?.live(this.open, this.etaMs, this.pausedLeftMs);
      this.refresh();
    },
    pausedLeftMs() {
      this.timeline?.live(this.open, this.etaMs, this.pausedLeftMs);
      this.refresh();
    },
    etaMs() {
      this.timeline?.live(this.open, this.etaMs, this.pausedLeftMs);
      this.refresh();
    },
    /** Shares recorded since join the timeline. */
    held: {
      immediate: true,
      handler() {
        void this.load();
      },
    },
    progressUrl() {
      this.close();
      this.timeline = null;
      void this.load();
    },
  },
  /** Gone (the sheet closed): back to live, so the next redemption
   * opened isn't handed this one's replay. */
  beforeUnmount() {
    this.unsub?.();
    this.unsub = null;
    this.stopTimer();
    this.close();
  },
  methods: {
    /** Real time, 2x, 4x, 8x... and back to real time. */
    nextSpeed() {
      useSettingsStore().replayRate = nextRate(this.rate);
    },
    /** Share sounds on or off; the tap also lets the browser play. */
    toggleSound() {
      const settings = useSettingsStore();
      settings.shareSounds = !settings.shareSounds;
      if (settings.shareSounds) unlockShareAudio();
      else {
        stopShareNotes();
        stopChime();
      }
    },
    /** Loads the held shares into the timeline, or adds new ones. */
    async load() {
      const key = this.progressUrl;
      if (!(this.held > 0)) return;
      const shares = replayShares(
        await useRedemptionSharesStore().sharesOf(key)
      );
      if (key !== this.progressUrl || !shares.length) return;
      if (this.timeline) {
        this.timeline.add(shares);
      } else {
        this.timeline = markRaw(new ShareReplay(shares));
        this.timeline.setRate(this.rate, performance.now());
        // Handed another redemption's replay: back to live on this one.
        if (this.replay && this.replay !== this.timeline) this.close();
      }
      this.timeline.live(this.open, this.etaMs, this.pausedLeftMs);
      this.refresh();
    },
    /** The replay, handed to the bar on first use, starting from now
     * (what the bar already shows) with nothing to send across. */
    begin(now: number): ShareReplay | null {
      // The prop lags the emit: drag steps right after it reuse it.
      if (this.replay || this.handed) return this.replay ?? this.handed;
      const r = this.timeline;
      if (!r) return null;
      r.pause(now);
      r.seek(r.liveMs, now);
      r.dragged = null;
      this.handedFrom = r.liveMs;
      this.handed = markRaw(r);
      this.$emit("update:replay", r);
      return r;
    },
    /** While dragging: the shares passed go across (or back) as the
     * finger moves. Playing waits until the release. */
    dragTo(v: number | null) {
      const now = performance.now();
      const r = v === null ? null : this.begin(now);
      if (v === null || !r) return;
      if (!this.dragging) {
        this.dragging = true;
        r.pause(now);
      }
      this.pos = v;
      r.seek(v, now, true);
    },
    /** Released: lands there and plays on at the chosen speed, back to now.
     * Released at the end of a finished one: stays there (playing from
     * the end would start it over) and says so (`ended`). */
    seek(v: number | null) {
      const now = performance.now();
      this.dragging = false;
      const r = v === null ? null : this.begin(now);
      if (!r || v === null) return;
      // A tap on a touch screen steps and lets go at once, before the bar
      // has the replay: it would miss the step. One jump from where it
      // was handed instead, so the shares still go back (or across).
      if (this.replay !== r) r.seek(this.handedFrom, now);
      r.seek(v, now);
      if (r.endedAt(now)) this.$emit("ended", this.progressUrl);
      else r.play(now);
      this.refresh();
    },
    /** Back to live. */
    close() {
      const r = this.replay ?? this.handed;
      this.handed = null;
      r?.pause(performance.now());
      if (r) this.$emit("update:replay", null);
      this.refresh();
    },
    /** Shows where the replay is (at now while live); ticks while it
     * plays or the redemption is open. Back at now for a while, the
     * replay hands back to live. */
    refresh() {
      const r = this.replay;
      const t = this.timeline;
      const now = performance.now();
      if (!this.dragging) {
        this.pos = r ? r.positionAt(now) : t ? t.liveMs : 0;
      }
      this.endMs = t ? t.endMs : 0;
      this.liveMs = t ? t.liveMs : 0;
      const amount = Number(this.amountTih);
      this.doneFrac =
        t && t.open && amount > 0
          ? Math.min(1, t.filledAt(this.liveMs) / amount)
          : 0;
      const atNow = !!r && !this.dragging && this.pos >= this.liveMs;
      if (!atNow) this.atNowSince = 0;
      else if (!this.atNowSince) this.atNowSince = now;
      else if (now - this.atNowSince >= SETTLE_MS) {
        this.atNowSince = 0;
        this.close();
        return;
      }
      // Open: now moves on, so the timeline does too.
      const tick = !!r || (!!t && t.open);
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
.share-replay__speed {
  min-width: 2.6em;
  font-variant-numeric: tabular-nums;
}
.share-replay__time {
  font-variant-numeric: tabular-nums;
}
</style>
