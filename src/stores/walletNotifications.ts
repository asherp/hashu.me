/**
 * System notifications from the wallet (issue #43): hashes received and a
 * redemption finished.
 *
 * Off until the user turns them on in Settings > Notifications, which asks
 * the browser for permission (it must follow a tap). Each kind has its own
 * toggle. They show only while the wallet is in the background (another
 * tab, app switched away, window unfocused): in front, the wallet's own
 * toast already says it.
 *
 * Local only: the wallet notices these events itself, so they arrive while
 * the wallet runs, open or in the background. Once the browser or phone
 * stops it, nothing arrives until it is opened again (that needs Web Push
 * from the mine). On iPhone the wallet must be added to the Home Screen
 * (iOS 16.4+) before Safari offers notifications at all.
 */
import { defineStore } from "pinia";
import { useLocalStorage } from "@vueuse/core";
import { NOTIFICATION_BADGE } from "src/js/notification-badge";
import { poolHost } from "src/js/hashu-redeem";
import { useUiStore } from "src/stores/ui";

export type WalletNotifyKind = "received" | "redemption";

/** What the browser allows: its permission, or "unsupported". */
export type NotifyPermission = NotificationPermission | "unsupported";

export function notifyPermission(): NotifyPermission {
  return typeof Notification === "undefined"
    ? "unsupported"
    : Notification.permission;
}

/** Whether the user is looking at the wallet right now. */
export function walletInFront(): boolean {
  if (typeof document === "undefined") return false;
  if (document.visibilityState !== "visible") return false;
  return typeof document.hasFocus === "function" ? document.hasFocus() : true;
}

/** The host of a mine URL, for a notification body. */
export function mineHost(url: string | undefined): string {
  if (!url) return "";
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export const useWalletNotificationsStore = defineStore("walletNotifications", {
  state: () => ({
    enabled: useLocalStorage<boolean>("hashu.notify.enabled", false),
    received: useLocalStorage<boolean>("hashu.notify.received", true),
    redemption: useLocalStorage<boolean>("hashu.notify.redemption", true),
    permission: notifyPermission() as NotifyPermission,
  }),
  actions: {
    /** Turn notifications on or off; on asks the browser first. */
    async setEnabled(on: boolean) {
      this.permission = notifyPermission();
      if (on && this.permission === "default") {
        this.permission = await Notification.requestPermission();
      }
      this.enabled = on && this.permission === "granted";
    },
    /** Whether a notification of this kind would show now. */
    wants(kind: WalletNotifyKind): boolean {
      if (!this.enabled || !this[kind]) return false;
      return notifyPermission() === "granted";
    },
    /**
     * Show one notification, if the user wants this kind and isn't looking
     * at the wallet. `tag` replaces an earlier one about the same thing;
     * tapping it opens the wallet on `url`.
     */
    async show(
      kind: WalletNotifyKind,
      title: string,
      body: string,
      tag: string,
      url = "/"
    ): Promise<boolean> {
      if (!this.wants(kind) || walletInFront()) return false;
      const opts: NotificationOptions = {
        body,
        tag: `${kind}:${tag}`,
        badge: NOTIFICATION_BADGE,
        icon: "/icons/icon-192x192.png",
        data: { url },
      };
      try {
        const reg = await navigator.serviceWorker?.getRegistration();
        if (reg) {
          await reg.showNotification(title, opts);
          return true;
        }
        // No service worker (dev server): a page notification instead.
        const n = new Notification(title, opts);
        n.onclick = () => {
          window.focus();
          n.close();
          window.location.assign(url);
        };
        return true;
      } catch (e) {
        console.warn("Notification failed", e);
        return false;
      }
    },
    /**
     * Hashes (or sats) arrived: a payment in a DM, or a purchase minted.
     * `claimed` false means they wait in the Receive dialog.
     */
    notifyReceived(
      amount: number,
      unit: string,
      mintUrl: string | undefined,
      tag: string,
      claimed = true
    ) {
      const what = useUiStore().formatCurrency(amount, unit);
      const host = mineHost(mintUrl);
      const body = [
        host ? `From ${host}.` : "",
        claimed ? "" : "Open the wallet to claim them.",
      ]
        .filter(Boolean)
        .join(" ");
      return this.show("received", `Received ${what}`, body, tag);
    },
    /** A redemption finished: `amount` is what it took, `poolUrl` where. */
    notifyRedemptionFinished(
      amount: number,
      unit: string,
      poolUrl: string | undefined,
      quote: string
    ) {
      const what = useUiStore().formatCurrency(amount, unit);
      const pool = poolUrl ? poolHost(poolUrl) : "";
      const body = pool ? `${what} redeemed to ${pool}.` : `${what} redeemed.`;
      return this.show(
        "redemption",
        "Redemption finished",
        body,
        quote,
        "/?list=redemptions"
      );
    },
  },
});
