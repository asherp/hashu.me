/**
 * Which build of the app is running, and whether a newer one is waiting.
 *
 * GIT_COMMIT and BUILD_TIME are baked in by quasar.config.js at build time
 * (the caddy image builds the wallet from a git checkout, so both are real).
 * A new build is found by the service worker (src-pwa/register-service-
 * worker.js), which fires "hashu-update-ready" once it has installed; the
 * open page keeps running the old code until it reloads.
 */
import { reactive } from "vue";

declare const GIT_COMMIT: string;
declare const BUILD_TIME: string;

const REPO_URL = "https://github.com/asherp/hashu.me";
export const UPDATE_READY_EVENT = "hashu-update-ready";

export type UpdateStatus =
  | "idle"
  | "checking"
  | "current"
  | "downloading"
  | "ready"
  | "failed"
  | "unavailable";

export const appUpdate = reactive({ status: "idle" as UpdateStatus });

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

/** Local date and time of a build, e.g. "Dec 6, 2026, 5:59 PM". */
export function formatBuildTime(d: Date, locale?: string): string {
  return d.toLocaleString(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function markUpdateReady() {
  appUpdate.status = "ready";
}

if (typeof window !== "undefined") {
  window.addEventListener(UPDATE_READY_EVENT, markUpdateReady);
}

/**
 * Asks the service worker to look for a new build now. Ends "ready" (the
 * worker's updated() event fires), "downloading" (found, still installing),
 * "current", "failed" (offline) or "unavailable" (no service worker, e.g. dev or a browser
 * without one).
 */
export async function checkForUpdate(): Promise<UpdateStatus> {
  if (appUpdate.status === "ready") return "ready";
  const sw = typeof navigator !== "undefined" && navigator.serviceWorker;
  const reg = sw ? await sw.getRegistration().catch(() => undefined) : null;
  if (!reg) return (appUpdate.status = "unavailable");
  appUpdate.status = "checking";
  try {
    await reg.update();
  } catch {
    // Offline or the server failed: we could not tell.
    if (appUpdate.status === "checking") appUpdate.status = "failed";
    return appUpdate.status;
  }
  if (appUpdate.status === "ready") return "ready";
  appUpdate.status = reg.installing || reg.waiting ? "downloading" : "current";
  return appUpdate.status;
}

/** Loads the new build: the service worker already serves it. */
export function applyUpdate() {
  window.location.reload();
}
