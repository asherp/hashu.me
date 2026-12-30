// Number formatting for the operator app. Hash amounts use the wallet's
// display units (src/js/hashu.ts); rates are written TH/s, PH/s, EH/s.
import {
  autoScaleDisplayUnit,
  formatTih,
  isDisplayUnit,
  usableDisplayUnit,
  DEFAULT_DISPLAY_UNIT,
  type DisplayUnit,
} from "src/js/hashu";
import { useSettingsStore } from "src/stores/settings";

/** "93.2 TH/s", "1.25 PH/s", "980 GH/s". */
export function fmtRate(hs: number | null | undefined): string {
  if (hs == null || !isFinite(hs)) return "–";
  const units: [number, string][] = [
    [1e18, "EH/s"],
    [1e15, "PH/s"],
    [1e12, "TH/s"],
    [1e9, "GH/s"],
    [1e6, "MH/s"],
  ];
  if (hs === 0) return "0 TH/s";
  for (const [f, u] of units) {
    if (Math.abs(hs) >= f) return `${num(hs / f)} ${u}`;
  }
  return `${num(hs / 1e6)} MH/s`;
}

/** TH/s given as TH/s. */
export function fmtThs(ths: number | null | undefined): string {
  return ths == null ? "–" : fmtRate(ths * 1e12);
}

function num(v: number): string {
  const opts: Intl.NumberFormatOptions =
    Math.abs(v) >= 100
      ? { maximumFractionDigits: 0 }
      : Math.abs(v) >= 10
      ? { maximumFractionDigits: 1 }
      : { maximumFractionDigits: 2 };
  return new Intl.NumberFormat(undefined, opts).format(v);
}

/** The hash unit chosen in Settings. */
export function chosenUnit(): DisplayUnit {
  const s = useSettingsStore();
  return usableDisplayUnit(
    isDisplayUnit(s.hashuDisplayUnit)
      ? s.hashuDisplayUnit
      : DEFAULT_DISPLAY_UNIT
  );
}

/** A TiH amount in the chosen unit, auto scaled to the amount if on. */
export function fmtHashes(tih: number | null | undefined): string {
  if (tih == null || !isFinite(tih)) return "–";
  const s = useSettingsStore();
  const chosen = chosenUnit();
  const unit = s.hashuAutoScaleUnit
    ? autoScaleDisplayUnit(chosen, tih)
    : chosen;
  const v = unit === "TiH" ? Math.round(tih) : tih;
  return formatTih(v, undefined, unit);
}

export function fmtSats(sats: number | null | undefined): string {
  if (sats == null || !isFinite(sats)) return "–";
  return `${new Intl.NumberFormat(undefined, {
    maximumFractionDigits: sats < 10 ? 2 : 0,
  }).format(sats)} sats`;
}

/** "3 min", "2 h 5 min", "4 d". */
export function fmtDuration(s: number | null | undefined): string {
  if (s == null || !isFinite(s)) return "–";
  s = Math.max(0, Math.round(s));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
  return `${Math.round(h / 24)} d`;
}

/** "5 min ago", "just now". */
export function fmtAgo(ms: number | null | undefined, now = Date.now()) {
  if (!ms) return "–";
  const s = (now - ms) / 1000;
  if (s < 45) return "just now";
  return `${fmtDuration(s)} ago`;
}

export function fmtTime(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** A rig's name: the Stratum user after its first dot. */
export function rigName(user: string): string {
  const i = user.indexOf(".");
  const name = i >= 0 && i < user.length - 1 ? user.slice(i + 1) : user;
  // The mine numbers connections live at once under one user `user#2`,
  // `user#3`… (e.g. rentals sharing a worker): shown as `name #2`.
  return name.replace(/#(\d+)$/, " #$1");
}

/** A rig name as the mint keeps it: no spaces, only safe characters. */
export function cleanRigName(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^A-Za-z0-9._-]/g, "")
    .replace(/^\.+/, "")
    .slice(0, 64);
}

/** The Stratum user for `rig` under `prefix` (or the account typed). */
export function workerName(prefix: string | null | undefined, rig: string) {
  const p = (prefix || "").trim().replace(/\.+$/, "");
  return p ? `${p}.${rig}` : rig;
}

/**
 * A rig's Stratum password: `typed` (the pool's own worker password, `x`
 * when empty) and, when `secret` is not null, `pw=<secret>` after it,
 * comma-separated as the mint reads its options. `placeholder` while the
 * needed secret is still empty.
 */
export function poolPasswordFor(
  typed: string,
  secret: string | null
): { value: string; placeholder: boolean } {
  const own = typed.trim();
  if (secret === null) return { value: own || "x", placeholder: false };
  const s = secret.trim();
  const pw = s ? `pw=${s}` : "pw=<rig secret>";
  return { value: own ? `${own},${pw}` : pw, placeholder: !s };
}

/** "24.5 J/TH"; a dash when not stated. */
export function fmtJ(j: number | null | undefined): string {
  return j == null || !isFinite(j) ? "–" : `${Number(j.toPrecision(4))} J/TH`;
}

/** "172 W", "1.25 kW"; a dash when unknown. */
export function fmtW(w: number | null | undefined): string {
  if (w == null || !isFinite(w)) return "–";
  return w >= 1000 ? `${(w / 1000).toFixed(2)} kW` : `${w.toFixed(0)} W`;
}
