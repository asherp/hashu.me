/**
 * Which build of the app is running, and whether a newer one is waiting.
 *
 * APP_VERSION (calendar version, YYYY.MM.DD.N: the UTC day of the commit
 * and the Nth commit on main that day; scripts/calver.cjs), GIT_COMMIT and
 * BUILD_TIME are baked in by quasar.config.js at build time
 * (the caddy image builds the wallet from a git checkout, so both are real).
 * A new build is found by the service worker (src-pwa/register-service-
 * worker.js), which fires "hashu-update-ready" once it has installed; the
 * open page keeps running the old code until it reloads.
 */
import { reactive } from "vue";

declare const APP_VERSION: string;
declare const GIT_COMMIT: string;
declare const BUILD_TIME: string;
declare const APP_CHANGELOG: ChangelogEntry[];

/**
 * One merge on main: the version it shipped in, commit, headline, PR, and
 * detail bullets (CHANGELOG.md) when it has any.
 */
export type ChangelogEntry = {
  v: string;
  c: string;
  t: string;
  pr: number | null;
  d?: string[];
};

const REPO_URL = "https://github.com/asherp/hashu.me";
export const UPDATE_READY_EVENT = "hashu-update-ready";

export type UpdateStatus = "idle" | "ready";

export const appUpdate = reactive({ status: "idle" as UpdateStatus });

/**
 * After an update: the version the wallet ran before, until the user opens
 * What's new. Null when there is nothing unseen.
 */
export const whatsNew = reactive({ since: null as string | null });

const LAST_VERSION_KEY = "hashu.lastVersion";
const WHATS_NEW_SINCE_KEY = "hashu.whatsNewSince";

/** Calendar version of this bundle, e.g. "2026.12.14.3", or null. */
export function appVersion(): string | null {
  const v = typeof APP_VERSION !== "undefined" ? APP_VERSION : "";
  return /^\d{4}\.\d{2}\.\d{2}(\.\d+)?$/.test(v) ? v : null;
}

/** The commit this bundle was built from, or null in a build without one. */
export function appCommit(): string | null {
  const c = typeof GIT_COMMIT !== "undefined" ? GIT_COMMIT : "";
  return c && c !== "unknown" ? c : null;
}

/** When this bundle was built, or null when the build did not record it. */
export function appBuildTime(): Date | null {
  const t = typeof BUILD_TIME !== "undefined" ? BUILD_TIME : "";
  const d = t ? new Date(t) : null;
  return d && !isNaN(d.getTime()) ? d : null;
}

/** GitHub page of a clean commit hash; null for "-dirty" or other builds. */
export function commitUrl(commit: string | null): string | null {
  return commit && /^[0-9a-f]{7,40}$/.test(commit)
    ? `${REPO_URL}/commit/${commit}`
    : null;
}

/**
 * How long ago a build was made, in its largest whole unit: "3 h", "2 d".
 * The calendar version already says the day. Null under a minute (or a
 * clock behind the build), shown as "just now".
 */
export function buildAge(d: Date, now: number = Date.now()): string | null {
  const s = Math.floor((now - d.getTime()) / 1000);
  if (!(s >= 60)) return null;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  return `${Math.floor(s / 86400)} d`;
}

/** What changed, newest first: real merge titles baked in at build. */
export function appChangelog(): ChangelogEntry[] {
  const log = typeof APP_CHANGELOG !== "undefined" ? APP_CHANGELOG : [];
  return Array.isArray(log) ? log : [];
}

/** Numeric order of two calendar versions ("2026.12.14.10" > ".9"). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** Whether an entry shipped after the version the user ran before. */
export function isNewSince(entry: ChangelogEntry, since: string | null) {
  return !!since && compareVersions(entry.v, since) > 0;
}

/** GitHub page of a merge's PR, or of its commit without one. */
export function entryUrl(entry: ChangelogEntry): string | null {
  return entry.pr ? `${REPO_URL}/pull/${entry.pr}` : commitUrl(entry.c || null);
}

/**
 * At start: when this version is newer than the one the wallet last ran,
 * remember that one until the user opens What's new. A first run has
 * nothing to compare with, so shows nothing.
 */
export function checkWhatsNew(storage: Storage = window.localStorage) {
  const current = appVersion();
  try {
    whatsNew.since = storage.getItem(WHATS_NEW_SINCE_KEY);
    if (!current) return;
    const last = storage.getItem(LAST_VERSION_KEY);
    if (last && compareVersions(current, last) > 0) {
      const hasNew = appChangelog().some((e) => isNewSince(e, last));
      // Keep the oldest unseen version across several updates.
      if (hasNew && !whatsNew.since) {
        whatsNew.since = last;
        storage.setItem(WHATS_NEW_SINCE_KEY, last);
      }
    }
    storage.setItem(LAST_VERSION_KEY, current);
  } catch {
    // Storage blocked: nothing to remember.
  }
}

/** The user opened What's new: the badge goes away. */
export function markWhatsNewSeen(storage: Storage = window.localStorage) {
  whatsNew.since = null;
  try {
    storage.removeItem(WHATS_NEW_SINCE_KEY);
  } catch {
    // Storage blocked.
  }
}

export function markUpdateReady() {
  appUpdate.status = "ready";
}

if (typeof window !== "undefined") {
  window.addEventListener(UPDATE_READY_EVENT, markUpdateReady);
  checkWhatsNew();
}

/** Loads the new build: the service worker already serves it. */
export function applyUpdate() {
  window.location.reload();
}
