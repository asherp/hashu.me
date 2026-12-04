<template>
  <div
    class="share-transfer"
    :class="{ 'share-transfer--paused': paused }"
    data-testid="share-transfer"
  >
    <svg
      class="share-transfer__bits"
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
      <rect
        v-for="(b, i) in frame.left"
        :key="`l${i}`"
        :x="i * SLOT"
        y="2"
        :width="BIT"
        :height="BIT"
        rx="1"
        :class="b === '1' ? 'bit-on' : 'bit-off'"
        data-testid="share-left-bit"
      />
      <rect
        v-for="(b, i) in frame.right"
        :key="`r${i}`"
        :x="(frame.slots - frame.right.length + i) * SLOT"
        y="2"
        :width="BIT"
        :height="BIT"
        rx="1"
        :class="b === '1' ? 'bit-on' : 'bit-off'"
        data-testid="share-right-bit"
      />
    </svg>
    <div
      v-if="labels"
      class="row justify-between no-wrap q-mt-xs text-caption text-grey-6"
    >
      <span data-testid="share-transfer-left">{{
        $t("ShareTransferBar.remaining", {
          amount: formatCurrency(model.left, "tih"),
        })
      }}</span>
      <span data-testid="share-transfer-right">{{
        $t("ShareTransferBar.delivered", {
          filled: formatCurrency(model.right, "tih"),
          amount: formatCurrency(model.total, "tih"),
        })
      }}</span>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import {
  BIT,
  SLOT,
  ShareTransfer,
  type TransferFrame,
} from "src/js/share-transfer";
import {
  useRedemptionSharesStore,
  type ArrivedShare,
} from "src/stores/redemptionShares";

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
 * what's delivered (right). With `progressUrl`, it listens to the mine's
 * share stream and sends each share across the moment it arrives. It is
 * also fed the mint's numbers as they're polled, and spreads any increase
 * the stream didn't bring over `spreadMs` (the poll interval).
 */
export default defineComponent({
  name: "ShareTransferBar",
  mixins: [windowMixin],
  props: {
    amountTih: { type: Number, required: true },
    filledTih: { type: Number, default: 0 },
    paused: { type: Boolean, default: false },
    spreadMs: { type: Number, default: 5000 },
    labels: { type: Boolean, default: false },
    height: { type: Number, default: 18 },
    /** The redemption's progress URL: listen to its share stream. */
    progressUrl: { type: String, default: "" },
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
    progressUrl() {
      this.listen();
    },
  },
  mounted() {
    this.sync();
    this.listen();
  },
  beforeUnmount() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.unwatch?.();
    this.unwatch = null;
  },
  methods: {
    listen() {
      this.unwatch?.();
      this.unwatch = this.progressUrl
        ? useRedemptionSharesStore().watch(this.progressUrl, (s) =>
            this.arrived(s)
          )
        : null;
    },
    /** A share from the stream: it leaves now. */
    arrived(s: ArrivedShare) {
      const now = performance.now();
      this.model.arrive(this.amountTih, s.filledTih, now, !reducedMotion());
      this.draw(now);
    },
    sync() {
      const now = performance.now();
      this.model.update(
        this.amountTih,
        this.filledTih,
        now,
        this.spreadMs,
        !reducedMotion()
      );
      this.draw(now);
    },
    /** Draws a frame and keeps going while shares are moving. */
    draw(now: number) {
      const moving = this.model.step(now);
      this.frame = this.model.frame(now);
      if (moving && !this.raf) {
        this.raf = requestAnimationFrame((t) => {
          this.raf = 0;
          this.draw(t);
        });
      }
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
.share-transfer--paused .bit-on {
  fill: #9e9e9e;
  stroke: #9e9e9e;
}
</style>
