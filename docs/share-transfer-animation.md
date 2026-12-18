# Share transfer animation

How Hashu.me draws a redemption's progress as bits moving from what the
mine still owes to what it has delivered. This page is meant for anyone
who wants to draw the same thing in another wallet. The code is
[`src/js/share-transfer.ts`](../src/js/share-transfer.ts) (model, no DOM)
and [`src/components/ShareTransferBar.vue`](../src/components/ShareTransferBar.vue)
(SVG view).

## Ground rule: only real shares

Every animated step comes from a share the mine actually credited. The
wallet gets them over the mine's share stream
(`GET /checkout/api/redemption/{id}/shares/ws`) or replays them from the
HTTP shares route, spaced by the mine's `credited_ms`. A share's size is
how far it moved the delivered total (`filled_tih` after it minus before
it). When there are no shares to show (a mine that keeps none, reduced
motion, a new total), the bar jumps straight to the mine's reported
numbers with no animation. Never invent share sizes or timing.

All amounts are whole TiH. Use integer arithmetic (BigInt where a number
can pass 2^53).

## Layout

One row of equal squares on a single baseline:

- Filled square = 1, outlined square = 0. Same size and spacing on both
  sides.
- **Owed (left side):** left-aligned, highest bit first. Only significant
  digits; nothing is drawn for zero.
- **Delivered (right side):** right-aligned, highest bit first like the
  owed side, so the lowest bit is the rightmost square. A finished
  redemption's delivered side reads exactly like the owed side did at
  the start.
- The row is `max(47, 2 × bits(total) + 3)` slots wide, so both sides fit
  with a gap between them.
- No carry, borrow or operand rows are ever drawn.

## One share's life

Each share goes through:

1. **Subtract** it from the owed side, one digit at a time, lowest bit
   first.
2. **Cross**: the share flies from the owed side to the delivered side,
   over its crossing time `T` (below). It leaves the moment the owed
   side's last digit flips.
3. **Add** it to the delivered side, one digit at a time, lowest bit
   first, starting the moment it lands.

Only the crossing varies (with the pool's round trip). Both sums step
every `BIT_STEP_MS` = 70 ms.

### Digit by digit

Work the sum the way it's written by hand, from the lowest bit up. With
`a` the number before and `b` after (`a − s` owed, `a + s` delivered),
only the digits that change get a step: the set bits of `a XOR b`,
lowest first. On the delivered side, when the sum grows a new top digit,
that digit flips together with the changed digit below it.

The first step flips at once, each later one 70 ms after the last, so a
sum with `n` steps takes `(n − 1) × 70 ms` (a one-digit change is
instant). The borrow or carry is never drawn, so a half-done sum can
briefly show a number that is neither `a` nor `b`. That is expected: it
is a written sum halfway through. `digitGroups` and `partialSum` in
`share-transfer.ts` do this.

Examples (70 ms steps):

| Time   | 1000 − 1 (owed) | 111 + 1 (delivered) |
| ------ | --------------- | ------------------- |
| 0      | 1001            | 110                 |
| 70 ms  | 1011            | 100                 |
| 140 ms | 1111            | 1000                |
| 210 ms | 111             | 1000                |

- **Owed contracts:** when the top digit becomes 0 it fades out (300 ms)
  and the remaining digits slide one slot left, keeping the side
  left-aligned.
- **Delivered grows:** a new top digit appears on its left end; the
  others stay put (the lowest bit is pinned to the last slot). The
  delivered side never fades or slides.

Give every owed square its place value as its identity (key), so a
change in width moves the existing squares rather than redrawing them.

### Crossing

- The share is drawn with the same squares, **highest bit first**, left to
  right, like the owed side it leaves. It is not reversed in flight.
- It leaves with its lowest bit under the owed side's last digit, and
  moves at a steady speed (linear, no easing) until its first square
  reaches the slot where the delivered side's highest bit will be, so it
  has slid fully under the delivered digits as it lands.
- It is only visible in the gap between the two sides (clip it), so it
  slides out from under the owed digits and into the delivered ones.
- Several shares can be in the air; draw the fastest first so slower ones
  are on top.

### Crossing time

`T` comes from the pool's round trip for that share:

```
RTT = credited_ms − sent_ms           (from the mine, per share)
T   = 450 ms × log2(1 + RTT / 64 ms)  (clamped to 16 ms .. 60 s)
```

A 64 ms round trip crosses in 450 ms. When the mine doesn't send
`sent_ms`, assume 64 ms (450 ms). See `poolFlightMs` in
[`src/js/share-proofs.ts`](../src/js/share-proofs.ts); the 450 ms base is
`FLIGHT_BASE_MS` there.

### When things happen

The landing (end of the crossing) is pinned to the share's real accepted
time `credited_ms`, on a clock that plays behind live:

```
land     = credited_ms + offset + lag
leave    = land − T
subtract = leave − (steps − 1) × 70 ms   (start of the subtraction)
add      = land                           (start of the addition)
```

- `offset` is the wallet clock minus the mine clock, taken from the first
  timed share.
- `lag` only grows: it is the largest
  `now + subtraction + T − (credited_ms + offset)`
  seen, so no subtraction starts in the past. Past 90 s it resets
  (catch up instead of falling ever further behind).
- Landings never go out of the order the pool accepted the shares.
- A share without `credited_ms` starts subtracting when it arrives.

So the gaps between landings are the real gaps between accepts, and
longer round trips show as slower crossings.

## Overlapping shares

Several shares can be mid-sum at the same time. Keep, for each side, a
base number (every finished sum folded in) and the list of sums under
way in the order they started (subtractions in arrival order, additions
in landing order). With `v_0` = base and `v_i = v_{i−1} ± s_i`, digit
`j` shows `v_m` for the latest sum `m` that has flipped it. A sum is
folded into the base only when it and every sum before it have finished.
`partialSum` in `share-transfer.ts` does exactly this.

## Bookkeeping

Keep the authoritative numbers apart from what is drawn:

- owed (text label) drops when a share leaves, delivered (text label)
  rises when it lands, so owed + in flight + delivered = total at all
  times.
- The drawn digits on either side may be mid-sum and need not add up.
- Queue shares; never hold up accounting for the animation.
- Drive everything from elapsed time, not frame counts.
- Respect "reduce motion": jump instead of animating.

## Replay

A finished (or reopened) redemption can replay its recorded shares
([`src/js/share-replay.ts`](../src/js/share-replay.ts)):

- Real time: each share is sent to the model at its recorded
  `credited_ms`, sized by its `filled_tih` minus the one before it.
  Shares without both aren't replayed.
- A timeline slider: shares move while you drag. Each drag step, from
  where the thumb was (A) to where it is now (B), sends every share
  recorded between A and B in succession: forward, owed to delivered
  as usual; back, latest first, delivered to owed
  ([`src/js/share-retreat.ts`](../src/js/share-retreat.ts)), digit by
  digit as above. Their recorded gaps are squeezed into the time since
  the step before (at most 1.5 s), so they follow the finger, and they
  overlap the shares still moving. All of them cross, however many.
  Turning round mid-drag drops the shares still in the air. On
  release it plays on from there in real time.
- While the redemption is open, the timeline runs to its estimated
  finish (what's left at the rigs' 5-minute hashrate, as in the sheet's
  "about X left"), but can't go past now. Shares recorded since join it
  and play at their real times, so playing catches up and follows live.
  Nothing past now is drawn.
- The timeline shows as soon as shares are held, sitting at now (live)
  until you drag it; there are no play/pause or close buttons (they read
  as controls for the redemption). While it's in the past the sheet's
  Live chip is greyed out, and tapping it jumps back to now; back at now
  by itself, it returns to live once the shares have landed (2 s).
  The clock beside it shows the estimated finish while live, and the
  playhead's time while dragging or replaying.
