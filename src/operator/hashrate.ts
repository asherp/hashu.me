// Hashrate chart points from the mint's cumulative-work samples.

export type WorkSample = { t_ms: number; total_hashes: number };

/**
 * Rate per closed wall-clock slot, then a trailing moving average.
 *
 * Slots are fixed: [k·slotMs, (k+1)·slotMs). A slot's work is the
 * cumulative work at its end minus at its start, each read from the last
 * sample at or before that edge (shares count when they were accepted).
 * Only slots that have ended by the newest sample are returned, and the
 * average looks back only, so once a point is drawn it never changes:
 * a new share lands in the current (still open) slot, not in old ones.
 * Returns [t, H/s] with t at the slot's end, for slots ending after
 * `fromMs`.
 */
export function slotRates(
  samples: WorkSample[],
  slotMs: number,
  avgMs: number,
  fromMs = -Infinity
): [number, number][] {
  if (samples.length < 2) return [];
  const last = samples[samples.length - 1].t_ms;
  const k0 = Math.ceil(samples[0].t_ms / slotMs);
  const kN = Math.floor(last / slotMs); // edges k0..kN are all known
  if (kN <= k0) return [];
  // Cumulative work at each slot edge (step function, backward looking).
  const edge: number[] = [];
  let i = 0;
  for (let k = k0; k <= kN; k++) {
    const t = k * slotMs;
    while (i + 1 < samples.length && samples[i + 1].t_ms <= t) i++;
    edge.push(samples[i].total_hashes);
  }
  const rate: number[] = [];
  for (let j = 1; j < edge.length; j++) {
    // A drop means the counter was reset: count from zero.
    const dw = edge[j] >= edge[j - 1] ? edge[j] - edge[j - 1] : edge[j];
    rate.push(dw / (slotMs / 1000));
  }
  const n = Math.max(1, Math.round(avgMs / slotMs));
  const out: [number, number][] = [];
  for (let j = 0; j < rate.length; j++) {
    const t = (k0 + j + 1) * slotMs;
    if (t <= fromMs) continue;
    // Summed afresh per point, so dropping old samples can't nudge it.
    const w = rate.slice(Math.max(0, j - n + 1), j + 1);
    out.push([t, w.reduce((a, r) => a + r, 0) / w.length]);
  }
  return out;
}

/** A sample as `/api/hashrate` sends it: total plus each Stratum user's work. */
export type RigWorkSample = WorkSample & { rigs?: Record<string, number> };

/**
 * Cumulative work per rig name, one point per sample so every rig's
 * series has the same times as the total (and `slotRates` gives aligned
 * slots). Users sharing a rig name (the part after the first dot) add up.
 * A user's counter that drops was reset and counts from zero; a user new
 * to the series starts from 0 at the sample before it shows up.
 */
export function rigWork(
  samples: RigWorkSample[],
  nameOf: (user: string) => string
): Map<string, WorkSample[]> {
  const raw: Record<string, number> = {};
  const cum = new Map<string, number>();
  const out = new Map<string, WorkSample[]>();
  samples.forEach((s, i) => {
    for (const [user, v] of Object.entries(s.rigs || {})) {
      const prev = raw[user];
      raw[user] = v;
      // In the first sample a user's work so far is history, not a slot.
      const dw = i === 0 ? 0 : prev == null ? v : v >= prev ? v - prev : v;
      const name = nameOf(user);
      if (!out.has(name)) {
        // Zero up to here, so the rig's series starts with the others.
        out.set(
          name,
          samples.slice(0, i).map((p) => ({ t_ms: p.t_ms, total_hashes: 0 }))
        );
        cum.set(name, 0);
      }
      if (dw > 0) cum.set(name, (cum.get(name) || 0) + dw);
    }
    for (const [name, series] of out) {
      series.push({ t_ms: s.t_ms, total_hashes: cum.get(name) || 0 });
    }
  });
  return out;
}

/** An MRR rental a rig mines for: its name and rented TH/s. */
export type RigRental = { id: string; label: string; ths: number };

/**
 * Running MRR rentals by the rig name of their worker on this mine (see
 * `rigName`), from `/api/operator`'s `mrr.workers` and
 * `capacity.rentals`. A worker several rentals share maps to none: those
 * stay numbered (`mrr`, `mrr #2`…) until each has its own worker.
 */
export function rentalsByRig(
  op: any,
  nameOf: (user: string) => string
): Record<string, RigRental> {
  const workers: Record<string, string[]> = op?.mrr?.workers || {};
  const rentals = (op?.capacity?.rentals || []).filter(
    (r: any) => r.source === "mrr" && r.hours_left > 0
  );
  const by: Record<string, RigRental> = {};
  const seen: Record<string, number> = {};
  for (const r of rentals) {
    for (const w of new Set((workers[r.id] || []).map(nameOf))) {
      seen[w] = (seen[w] || 0) + 1;
      by[w] = { id: String(r.id), label: r.label || `MRR ${r.id}`, ths: r.ths };
    }
  }
  for (const w in seen) if (seen[w] > 1) delete by[w];
  return by;
}
