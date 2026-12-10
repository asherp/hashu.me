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

Each share has a crossing time `T` (below). Its life is three steps,
each exactly `T` long:

1. **Subtract** it from the owed side, one digit per step, lowest bit
   first.
2. **Cross**: the share flies from the owed side to the delivered side.
3. **Add** it to the delivered side, one digit per step, lowest bit
   first.

### Subtract and add, digit by digit

Work the sum the way it's written by hand, from the lowest bit up. With
`a` the side's number before and `s` the share:

- Subtract: `d_i = a_i - s_i - b_i`, digit `r_i = d_i mod 2`, borrow
  `b_{i+1} = 1` if `d_i < 0`.
- Add: `d_i = a_i + s_i + c_i`, digit `r_i = d_i mod 2`, carry
  `c_{i+1} = floor(d_i / 2)`.

Equivalently, with `v = a ∓ s` computed up front: the digits touched are
`n = bits(a XOR v)` (everything from bit 0 up to the highest digit that
changes). Digit `j` takes its new value at `(j + 1) / n × T`, so the
last digit lands exactly at `T` whatever the size of the share. Before
then, the shown number is `v`'s low digits over `a`'s high digits. The
borrow or carry is never drawn, so a half-done sum can briefly show a
number that is neither `a` nor `v`. That is expected: it is a written sum
halfway through.

Examples (`T` = 400 ms):

| Time   | 1000 − 1 (owed) | 0111 + 1 (delivered) |
| ------ | --------------- | -------------------- |
| 0      | 1000            | 0111                 |
| 100 ms | 1001            | 0110                 |
| 200 ms | 1011            | 0100                 |
| 300 ms | 1111            | 0000                 |
| 400 ms | 111             | 1000                 |

- **Owed contracts:** when the top digit becomes 0 it fades out (300 ms)
  and the remaining digits slide one slot left, keeping the side
  left-aligned.
- **Delivered expands:** the side is kept at least as wide as before the
  addition (a carry passing through leaves zeros on screen). When a new
  top digit appears, it shows at once on the left end of the side; the
  others stay put (the lowest bit is pinned to the last slot). The
  delivered side never fades or slides.
- **First share:** when a share lands on an empty delivered side, the
  whole share shows the moment it lands (no digit-by-digit addition).
  Later shares add digit by digit as above.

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
subtract = leave − T   (start of the subtraction)
added    = land + T    (end of the addition)
```

- `offset` is the wallet clock minus the mine clock, taken from the first
  timed share.
- `lag` only grows: it is the largest `now + 2T − (credited_ms + offset)`
  seen, so no subtraction starts in the past. Past 90 s it resets
  (catch up instead of falling ever further behind).
- Landings never go out of the order the pool accepted the shares.
- A share without `credited_ms` starts subtracting when it arrives.

So the gaps between landings are the real gaps between accepts, and
longer round trips show as slower crossings.

## Overlapping shares

Shares can be mid-subtraction or mid-addition at the same time. Keep, per
side, a base number (every finished sum folded in) and the list of sums
under way in the order they started. With `v_0` = base and
`v_i = v_{i−1} ∓ s_i`, digit `j` shows the latest `v_m` such that every
sum `1..m` has already reached digit `j`. A sum is folded into the base
only when it and every sum before it have finished. `partialSum` in
`share-transfer.ts` does exactly this.

## Bookkeeping

Keep the authoritative numbers apart from what is drawn:

- owed (text label) drops when a share leaves, delivered (text label)
  rises when it lands, so owed + in flight + delivered = total at all
  times.
- The drawn digits may be mid-sum and need not add up.
- Queue shares; never hold up accounting for the animation.
- Drive everything from elapsed time, not frame counts.
- Respect "reduce motion": jump instead of animating.
