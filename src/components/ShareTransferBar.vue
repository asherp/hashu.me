<template>
  <div
    class="share-transfer"
    :class="{ 'share-transfer--paused': paused }"
    data-testid="share-transfer"
  >
    <!-- Optional ends beside the bits (e.g. where the hashes leave from
         and where they go), the labels below run the full width. -->
    <div class="row no-wrap items-center">
      <slot name="start" />
      <svg
        class="share-transfer__bits col"
        :viewBox="`0 0 ${width} 12`"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        :aria-label="ariaLabel"
        :style="{ height: `${height}px` }"
      >
        <defs>
          <clipPath :id="clipId">
            <rect :x="gapStart" y="0" :width="gapWidth" height="12" />
          </clipPath>
        </defs>
        <g :clip-path="`url(#${clipId})`">
          <template v-for="(f, i) in frame.flights" :key="`f${i}`">
            <rect
              v-for="(b, j) in f.bits"
              :key="j"
              :x="(f.x + j) * SLOT"
              y="2"
              :width="BIT"
              :height="BIT"
              rx="1"
              :class="b === '1' ? 'bit-on' : 'bit-off'"
              data-testid="share-flight-bit"
            />
          </template>
        </g>
        <!-- Each owed digit keeps its place value as its key, so when a
             leading zero fades out the others slide one slot over. -->
        <TransitionGroup name="share-bit" tag="g">
          <rect
            v-for="(b, i) in frame.left"
            :key="`l${frame.left.length - 1 - i}`"
            x="0"
            y="2"
            :width="BIT"
            :height="BIT"
            rx="1"
            :style="{ transform: `translateX(${i * SLOT}px)` }"
            :class="['share-bit', b === '1' ? 'bit-on' : 'bit-off']"
            data-testid="share-left-bit"
          />
        </TransitionGroup>
        <!-- The delivered side changes in place, never fading or sliding:
             it shows a landed share the moment it lands. -->
        <g>
          <rect
            v-for="(b, i) in frame.right"
            :key="`r${frame.right.length - 1 - i}`"
            x="0"
            y="2"
            :width="BIT"
            :height="BIT"
            rx="1"
            :style="{
              transform: `translateX(${
                (frame.slots - frame.right.length + i) * SLOT
              }px)`,
            }"
            :class="b === '1' ? 'bit-on' : 'bit-off'"
            data-testid="share-right-bit"
          />
        </g>
      </svg>
      <slot name="end" />
    </div>
    <div
      v-if="labels"
      class="row justify-between no-wrap q-mt-xs text-caption text-grey-6"
    >
      <span data-testid="share-transfer-left">{{
        $t("ShareTransferBar.remaining", {
          amount: atMine(() => formatCurrency(model.left, "tih")),
        })
      }}</span>
      <span data-testid="share-transfer-right">{{ deliveredText }}</span>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { atEfficiency, isEnergyDisplayUnit } from "src/js/hashu";
import { deliveredParts } from "src/js/energy";
import { useSettingsStore } from "src/stores/settings";
import {
  BIT,
  FLIGHT_MS,
  SLOT,
  ShareTransfer,
  type TransferFrame,
} from "src/js/share-transfer";
import {
  useRedemptionSharesStore,
  type ArrivedShare,
} from "src/stores/redemptionShares";
import type { ShareReplay } from "src/js/share-replay";
import { DRAG_MS, ShareRetreat, type RetreatShare } from "src/js/share-retreat";
import {
  holdSolo,
  mayPlay,
  pageHidden,
  playChime,
  playShareTone,
  runPlaying,
  stopChime,
  stopShareNotes,
} from "src/js/share-audio";
import { pickChime, type ShareTone } from "src/js/share-notes";

/** While dragging, each step's shares spread over the time since the
 * step before, at least this long, ms (the first step: SCRUB_FIRST_MS). */
const SCRUB_MIN_MS = 60;
const SCRUB_FIRST_MS = 250;
/** A share's note plays only this soon after it lands, ms. */
const LATE_NOTE_MS = 250;

let nextId = 0;

/** Matches the user's "reduce motion" setting. */
function reducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/**
 * A redemption's progress as bits moving from what's owed (left) to
 * what's delivered (right). With `progressUrl`, it listens for the mine's
 * real shares (streamed, or replayed from polling) and sends each across
 * as it arrives. The polled numbers set where it starts, and are jumped
 * to when no shares come: nothing is made up.
 */
export default defineComponent({
  name: "ShareTransferBar",
  mixins: [windowMixin],
  emits: ["ended"],
  props: {
    amountTih: { type: Number, required: true },
    filledTih: { type: Number, default: 0 },
    paused: { type: Boolean, default: false },
    labels: { type: Boolean, default: false },
    height: { type: Number, default: 18 },
    /** The redemption's progress URL: listen to its share stream. */
    progressUrl: { type: String, default: "" },
    /** Energy units: J/TH the mine states for its rigs now (null: none),
     * for what's left. Not given: the active mine's. */
    mineJPerTh: { type: Number, default: undefined },
    /** Energy units: J/TH of the rigs that mined the delivered work
     * (null: not stated). Not given: as mineJPerTh. */
    deliveredJPerTh: { type: Number, default: undefined },
    /** Replays recorded shares instead (src/js/share-replay.ts): while
     * set, the bar shows the replay, not the live redemption. */
    replay: { type: Object as () => ShareReplay | null, default: null },
    /** While mounted, only this bar plays share notes (the redemption
     * sheet, covering the others). */
    solo: { type: Boolean, default: false },
  },
  data() {
    const model = new ShareTransfer();
    return {
      SLOT,
      BIT,
      model,
      frame: model.frame(0) as TransferFrame,
      clipId: `share-transfer-clip-${nextId++}`,
      raf: 0,
      unwatch: null as null | (() => void),
      unreplay: null as null | (() => void),
      /** The replay's seek count the bar last started from. */
      replaySeeks: -1,
      /** The replay speed the bar's clock was set for. */
      replayRate: 1,
      /** Shares flying back after the replay was dragged back. */
      retreat: null as ShareRetreat | null,
      /** Which way the drag last moved shares (1 forward, -1 back). */
      scrubDir: 0,
      /** The chime waits for the shares still crossing to land. */
      endPending: false,
      /** A jump's chime, played as its first share arrives: one of
       * these flights has landed and it is `jumpUntil` (ms). */
      jumpChime: null as ShareTone[] | null,
      jumpFlights: [] as object[],
      jumpUntil: 0,
      /** The drag going on has moved past its first step (a tap has not). */
      dragMoved: false,
      /** The replay waits for a jump's shares to finish moving. */
      holdPlay: false,
      /** It was set playing while it waited: play on once done. */
      resumeAfter: false,
      /** When the drag's last step was (0: not dragging). */
      scrubAt: 0,
      unsolo: null as null | (() => void),
    };
  },
  computed: {
    width(): number {
      return this.frame.slots * SLOT;
    },
    /** Shares show only between the two piles, so they slide out from
     * under the remaining bits and into the delivered ones. */
    gapStart(): number {
      return this.frame.left.length * SLOT;
    },
    gapWidth(): number {
      return Math.max(
        0,
        this.width - this.gapStart - this.frame.right.length * SLOT
      );
    },
    /** "6 PiH of 20 PiH delivered"; with energy units, see
     * deliveredParts (src/js/energy.ts). */
    deliveredText(): string {
      const m = this.model as any;
      const parts = deliveredParts(
        (tih) => this.formatCurrency(tih, "tih"),
        m.right,
        m.total,
        isEnergyDisplayUnit(useSettingsStore().hashuUnit),
        this.mineJPerTh,
        this.deliveredJPerTh
      );
      return (
        parts.amount === null
          ? this.$t("ShareTransferBar.delivered_only", { filled: parts.filled })
          : this.$t("ShareTransferBar.delivered", parts)
      ) as string;
    },
    ariaLabel(): string {
      return this.$t("ShareTransferBar.aria", {
        filled: this.formatCurrency(this.filledTih, "tih"),
        amount: this.formatCurrency(this.amountTih, "tih"),
      });
    },
  },
  watch: {
    amountTih() {
      this.sync();
    },
    filledTih() {
      this.sync();
    },
    /** Shares stop driving it when it stops listening (the redemption
     * ended, or it's a different one): show the mine's own number, or
     * it stays where the last share left it. */
    progressUrl() {
      this.listen();
      this.sync();
    },
    /** Into a replay: start from its position. Out: back to live. */
    replay() {
      this.holdPlay = false;
      this.resumeAfter = false;
      this.model = new ShareTransfer();
      this.replaySeeks = -1;
      this.retreat = null;
      this.scrubAt = 0;
      this.followReplay();
      this.listen();
      this.sync();
    },
  },
  mounted() {
    if (this.solo) this.unsolo = holdSolo();
    this.followReplay();
    this.sync();
    this.listen();
  },
  beforeUnmount() {
    this.unsolo?.();
    this.unsolo = null;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.unwatch?.();
    this.unwatch = null;
    this.unreplay?.();
    this.unreplay = null;
  },
  methods: {
    /** Redraw on the replay's play, pause and seek. */
    followReplay() {
      this.unreplay?.();
      this.unreplay = this.replay
        ? this.replay.subscribe(() => this.draw(performance.now()))
        : null;
    },
    /** Run a formatter at the mine's stated J/TH, when one was given. */
    atMine(fn: () => string): string {
      return this.mineJPerTh === undefined
        ? fn()
        : atEfficiency(this.mineJPerTh, fn);
    },
    listen() {
      this.unwatch?.();
      this.unwatch =
        this.progressUrl && !this.replay
          ? useRedemptionSharesStore().watch(this.progressUrl, (s) =>
              this.arrived(s)
            )
          : null;
    },
    /** A real share: it lands at its accepted time after crossing for
     * its pool round trip's flight time (an assumed one without the
     * send time; without an accepted time it leaves now). One
     * without the delivered total after it can't be sized: take the
     * polled number instead. */
    arrived(s: ArrivedShare) {
      const now = performance.now();
      this.soundAway(s);
      if (s.filledTih === null) {
        this.model.update(this.amountTih, this.filledTih);
      } else {
        // The pool's round trip sets the flight; a mine that doesn't
        // say when it sent the share gets an assumed 64 ms round trip.
        const timing =
          s.creditedMs != null
            ? {
                acceptedMs: s.creditedMs,
                travelMs: s.flightMs ?? FLIGHT_MS,
                tone: s.tone,
                key: `${this.progressUrl}#${s.seq}`,
              }
            : null;
        this.model.arrive(
          this.amountTih,
          s.filledTih,
          now,
          !reducedMotion(),
          timing
        );
      }
      this.draw(now);
    },
    sync() {
      if (this.replay) {
        this.draw(performance.now());
        return;
      }
      const driven =
        !!this.progressUrl &&
        !reducedMotion() &&
        useRedemptionSharesStore().driven[this.progressUrl] === true;
      this.model.update(this.amountTih, this.filledTih, driven);
      this.draw(performance.now());
    },
    /** Draws a frame and keeps going while shares are moving. */
    draw(now: number) {
      const playing = this.replay ? this.replayStep(now) : false;
      const stepping = this.model.step(now);
      let moving = stepping || playing;
      this.sound(now);
      if (this.endPending && !this.model.flights.length) {
        this.endPending = false;
        this.soundEnd();
      }
      if (this.retreat && this.retreat.moving(now)) {
        this.frame = this.retreat.frame(now);
        moving = true;
      } else {
        this.retreat = null;
        this.frame = this.model.frame(now);
      }
      if (this.jumpChime) {
        moving = true;
        const flying = this.model.flights as object[];
        const landed =
          !this.jumpFlights.length ||
          this.jumpFlights.some((f) => !flying.includes(f));
        if (now >= this.jumpUntil && landed) {
          playChime(this.jumpChime, "");
          this.jumpChime = null;
          this.jumpFlights = [];
        }
      }
      // After a jump or a drag: the shares it sent finish crossing (or
      // flying back), and their notes finish, before the replay plays on
      // from there.
      if (this.holdPlay && this.replay) {
        if (stepping || this.retreat || runPlaying()) {
          moving = true;
          if (this.replay.playing) {
            this.resumeAfter = true;
            this.replay.pause(now);
          }
        } else {
          this.holdPlay = false;
          if (this.resumeAfter) this.replay.play(now);
          this.resumeAfter = false;
        }
      }
      if (moving && !this.raf) {
        this.raf = requestAnimationFrame((t) => {
          this.raf = 0;
          this.draw(t);
        });
      }
    },
    /** Plays the notes of the shares that just landed, when share
     * sounds are on: only shares seen crossing, on a bar not covered by
     * the redemption sheet, while the page shows. */
    sound(now: number) {
      if (!this.model.landed.length || !useSettingsStore().shareSounds) return;
      if (pageHidden() || !mayPlay(this.solo)) return;
      for (const f of this.model.landed) {
        // Landed long ago (frames stopped while the app was away): no
        // burst of late notes on return.
        const late = now - (f.bornMs + f.durationMs) > LATE_NOTE_MS;
        if (f.tone && f.shown && !late) playShareTone(f.tone, f.key);
      }
    },
    /** Jumped to the end of a finished redemption's timeline: the sheet
     * plays its finishing chime. */
    soundEnd() {
      this.$emit("ended");
    },
    /** Shares flying back play their notes in reverse (they come latest
     * first), each as it lands on the owed side (`lands`, ms), as a quick
     * run when they bunch up. */
    soundBack(shares: RetreatShare[], lands: number[], now: number) {
      if (!useSettingsStore().shareSounds) return;
      if (pageHidden() || !mayPlay(this.solo)) return;
      shares.forEach((s, i) => {
        const at = lands[i];
        if (s.tone && at >= 0) playShareTone(s.tone, "", (at - now) / 1000);
      });
    },
    /** Out of view, with background play on: a share plays its note as it
     * arrives (nothing can be seen crossing then). */
    soundAway(s: ArrivedShare) {
      const settings = useSettingsStore();
      if (!s.tone || !pageHidden()) return;
      if (!settings.shareSounds || !settings.shareSoundsBackground) return;
      if (!mayPlay(this.solo)) return;
      playShareTone(s.tone, `${this.progressUrl}#${s.seq}`);
    },
    /** After a seek (drag released, or a jump): start over from the
     * delivered total there, sending what was dragged over at once. */
    startOver(r: ShareReplay, now: number) {
      this.model = new ShareTransfer();
      this.model.update(this.amountTih, r.filledAt(r.positionAt(now)));
      this.retreat = null;
      const d = r.dragged;
      if (!d) return;
      // One chime for the jump, from the luckiest shares it skipped (in
      // reverse going back), instead of a note for each.
      const chime = this.chimeOf(d);
      if (reducedMotion()) {
        if (chime) playChime(chime, "");
        return;
      }
      this.holdPlay = !r.endedAt(now);
      if (d.dir < 0) {
        // Dragged back: the shares dragged over fly back.
        this.retreat = new ShareRetreat(
          this.model.total,
          d.filled,
          d.shares,
          now
        );
        this.waitChime(chime, now);
        return;
      }
      // Dragged forward: the shares dragged over go across in
      // succession, their recorded gaps squeezed into DRAG_MS, on the
      // recorded clock (ending at the last one's real time) so shares
      // that play on after it keep their spacing.
      this.model = new ShareTransfer();
      this.model.update(this.amountTih, d.filled);
      const last = d.shares[d.shares.length - 1].atMs;
      this.sendAcross(
        d,
        now,
        DRAG_MS,
        (s, scale) => last - (last - s.atMs) * scale,
        true
      );
      this.waitChime(chime, now);
    },
    /** Plays `chime` as the first of the shares now moving arrives:
     * the first crossing lands, or the first flying back is home. */
    waitChime(chime: ShareTone[] | null, now: number) {
      this.jumpChime = chime;
      this.jumpFlights = [...this.model.flights];
      const lands = this.retreat?.lands.filter((l) => l >= 0) ?? [];
      this.jumpUntil = lands.length ? Math.max(now, Math.min(...lands)) : now;
    },
    /** A jump's chime (share sounds on, in the chosen style): the
     * luckiest of the shares it skipped, played backwards for a jump
     * back. Null when there is nothing to play. */
    chimeOf(d: NonNullable<ShareReplay["dragged"]>): ShareTone[] | null {
      const settings = useSettingsStore();
      if (!settings.shareSounds || pageHidden() || !mayPlay(this.solo))
        return null;
      // In the order found (a jump back lists them latest first).
      const found = d.dir < 0 ? [...d.shares].reverse() : d.shares;
      const tones = pickChime(
        found.flatMap((s) => (s.tone && s.d ? [{ tone: s.tone, d: s.d }] : [])),
        settings.shareChimeStyle
      );
      if (d.dir < 0) tones.reverse();
      return tones.length ? tones : null;
    },
    /** A step of a drag still going (or its release): the shares passed
     * since the step before go across, or fly back, as the finger moves,
     * over the time since that step. They may overlap the ones still
     * going. */
    scrubStep(r: ShareReplay, now: number) {
      const d = r.dragged;
      const first = !this.scrubAt;
      if (first) this.dragMoved = false;
      else if (d) this.dragMoved = true;
      const windowMs = this.scrubAt
        ? Math.min(DRAG_MS, Math.max(SCRUB_MIN_MS, now - this.scrubAt))
        : SCRUB_FIRST_MS;
      const target = r.filledAt(r.positionAt(now));
      if (d && !reducedMotion()) {
        if (d.dir < 0) {
          // Under the shares flying back: where they all end up.
          this.model = new ShareTransfer();
          this.model.update(this.amountTih, target);
          if (this.retreat?.moving(now)) {
            this.retreat.add(d.shares, now, windowMs);
          } else {
            this.retreat = new ShareRetreat(
              this.model.total,
              d.filled,
              d.shares,
              now,
              windowMs
            );
          }
          // The first step (a tap, or where a drag starts) is a jump.
          if (first) this.waitChime(this.chimeOf(d), now);
          else this.soundBack(d.shares, this.retreat.lands, now);
        } else {
          if (this.retreat || !this.scrubAt) {
            this.retreat = null;
            this.model = new ShareTransfer();
            this.model.update(this.amountTih, d.filled);
          }
          // On the wall clock while dragging; retimed on release.
          const at0 = d.shares[0].atMs;
          this.sendAcross(
            d,
            now,
            windowMs,
            (s, scale) => now + (s.atMs - at0) * scale,
            first
          );
          if (first) this.waitChime(this.chimeOf(d), now);
        }
      } else if (d) {
        this.retreat = null;
        this.model = new ShareTransfer();
        this.model.update(this.amountTih, target);
      }
      if (d) this.scrubDir = d.dir;
      // Let go at the end of a finished one, dragging forward: its chime,
      // once the shares still crossing have landed (and played). A tap
      // there has played the chime of its jump instead.
      if (!r.scrubbing && this.scrubDir > 0 && r.endedAt(now)) {
        if (this.dragMoved) this.endPending = true;
      } else if (!r.scrubbing && !reducedMotion()) this.holdPlay = true;
      this.scrubAt = r.scrubbing ? now : 0;
      // Released: shares that play on are on the recorded clock again.
      if (!r.scrubbing) this.model.retime();
    },
    /** Sends forward-dragged shares across, their gaps squeezed into
     * `windowMs`, each accepted at `at(share, scale)`; `quiet`: without
     * their notes (a jump plays a chime instead). */
    sendAcross(
      d: NonNullable<ShareReplay["dragged"]>,
      now: number,
      windowMs: number,
      at: (s: RetreatShare, scale: number) => number,
      quiet = false
    ) {
      const span = d.shares[d.shares.length - 1].atMs - d.shares[0].atMs;
      const scale = span > windowMs ? windowMs / span : 1;
      let filled = d.filled;
      for (const s of d.shares) {
        filled += s.value;
        this.model.arrive(this.amountTih, filled, now, true, {
          acceptedMs: at(s, scale),
          travelMs: s.flightMs || FLIGHT_MS,
          tone: quiet ? null : s.tone,
        });
      }
    },
    /** Feeds the replay's due shares to the bar; after a seek, starts
     * over from the delivered total there. True while it plays. */
    replayStep(now: number): boolean {
      const r = this.replay!;
      const jumped = r.seeks !== this.replaySeeks;
      if (jumped) {
        this.replaySeeks = r.seeks;
        // A jump, or a new drag, cuts off the sound of the one before.
        if (!this.scrubAt) {
          stopShareNotes();
          stopChime();
          this.jumpChime = null;
          this.jumpFlights = [];
        }
        if (r.scrubbing || this.scrubAt) this.scrubStep(r, now);
        else this.startOver(r, now);
      }
      // A new speed: the next share sets the bar's clock again.
      if (r.rate !== this.replayRate) {
        this.replayRate = r.rate;
        this.model.retime();
      }
      const animate = !reducedMotion();
      const wasPlaying = r.playing;
      const due = r.due(now);
      // Played through to the end of a finished one: its chime, once the
      // last shares have landed (their notes first).
      if (wasPlaying && !jumped && !r.playing && r.endedAt(now))
        this.endPending = true;
      for (const s of due) {
        this.model.arrive(this.amountTih, s.filledTih, now, animate, {
          // Faster replays land shares closer together, so they keep
          // pace with the timeline (Asher 12-27).
          acceptedMs: s.creditedMs / r.rate,
          travelMs: s.flightMs ?? FLIGHT_MS,
          tone: s.tone,
        });
      }
      return r.playing;
    },
  },
});
</script>

<style scoped>
.share-transfer__bits {
  display: block;
  width: 100%;
  overflow: hidden;
}
.bit-on {
  fill: var(--q-primary);
  stroke: var(--q-primary);
}
.bit-off {
  fill: transparent;
  stroke: #777;
}
/* Owed digits slide one slot when that side drops a leading zero, which
   fades out. The delivered side has no transition: it updates at once. */
.share-bit {
  transition: transform 300ms linear, opacity 300ms linear;
}
.share-bit-enter-from,
.share-bit-leave-to {
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .share-bit {
    transition: none;
  }
}
.share-transfer--paused .bit-on {
  fill: #9e9e9e;
  stroke: #9e9e9e;
}
</style>
