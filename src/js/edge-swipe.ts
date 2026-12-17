/**
 * hashu.me: a swipe from the left screen edge toward the right opens the
 * burger menu.
 *
 * Quasar's drawer has its own edge opener, but it is 15 px wide, which
 * Android's system back gesture swallows. This listens on the window in
 * the capture phase for touches that start within EDGE_PX of the left
 * edge. Once the first moves are clearly rightward it claims the
 * gesture: later moves stop at the window, so the Mines/Pools/Mints tab
 * swipe, the balance carousel and pull-to-refresh never see it. Taps,
 * vertical drags and leftward drags pass through untouched.
 */

/** Touches must start this close to the left edge (CSS px). */
export const EDGE_PX = 48;
/** Movement before the gesture is judged (CSS px). */
export const DECIDE_PX = 6;
/** Rightward travel that opens the menu (CSS px). */
export const OPEN_PX = 40;

export type EdgeState = "idle" | "pending" | "claimed" | "ignored";

/** What the first movement of an edge touch means. */
export function judge(dx: number, dy: number): EdgeState {
  if (Math.abs(dx) + Math.abs(dy) < DECIDE_PX) return "pending";
  return dx > 0 && dx > Math.abs(dy) * 1.5 ? "claimed" : "ignored";
}

type Options = {
  /** True while the menu is already open (or should not open). */
  isOpen: () => boolean;
  open: () => void;
  target?: Window;
};

/** Installs the listener; returns a function that removes it. */
export function installEdgeSwipe({
  isOpen,
  open,
  target = window,
}: Options): () => void {
  let state: EdgeState = "idle";
  let x0 = 0;
  let y0 = 0;

  const onStart = (e: TouchEvent) => {
    state = "idle";
    if (e.touches.length !== 1 || isOpen()) return;
    const t = e.touches[0];
    if (t.clientX > EDGE_PX) return;
    // Quasar's own 15 px opener follows the finger; let it work.
    const el = e.target as Element | null;
    if (el?.closest?.(".q-drawer__opener")) return;
    state = "pending";
    x0 = t.clientX;
    y0 = t.clientY;
  };

  const onMove = (e: TouchEvent) => {
    if (state === "idle" || state === "ignored") return;
    const t = e.touches[0];
    if (!t) return;
    const dx = t.clientX - x0;
    const dy = t.clientY - y0;
    if (state === "pending") state = judge(dx, dy);
    if (state !== "claimed") return;
    e.stopPropagation();
    if (e.cancelable) e.preventDefault();
    if (dx >= OPEN_PX) {
      state = "ignored";
      open();
    }
  };

  const onEnd = () => {
    state = "idle";
  };

  const opts = { capture: true, passive: false } as AddEventListenerOptions;
  target.addEventListener("touchstart", onStart as EventListener, opts);
  target.addEventListener("touchmove", onMove as EventListener, opts);
  target.addEventListener("touchend", onEnd, opts);
  target.addEventListener("touchcancel", onEnd, opts);
  return () => {
    target.removeEventListener("touchstart", onStart as EventListener, opts);
    target.removeEventListener("touchmove", onMove as EventListener, opts);
    target.removeEventListener("touchend", onEnd, opts);
    target.removeEventListener("touchcancel", onEnd, opts);
  };
}
