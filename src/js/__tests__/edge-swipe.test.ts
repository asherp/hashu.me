import { describe, expect, it, vi } from "vitest";
import { installEdgeSwipe, judge, EDGE_PX, OPEN_PX } from "src/js/edge-swipe";

/** A touch event at (x, y) on `target`. */
function touch(type: string, x: number, y: number, target?: Element) {
  const e = new Event(type, { bubbles: true, cancelable: true }) as any;
  e.touches = type === "touchend" ? [] : [{ clientX: x, clientY: y }];
  (target ?? document.body).dispatchEvent(e);
  return e as Event;
}

function setup(open = false) {
  const state = { open };
  const onOpen = vi.fn(() => {
    state.open = true;
  });
  const remove = installEdgeSwipe({ isOpen: () => state.open, open: onOpen });
  const inner = vi.fn();
  document.body.addEventListener("touchmove", inner);
  return {
    state,
    onOpen,
    inner,
    done: () => {
      remove();
      document.body.removeEventListener("touchmove", inner);
    },
  };
}

describe("judge", () => {
  it("waits for a few px, then claims rightward and ignores the rest", () => {
    expect(judge(2, 1)).toBe("pending");
    expect(judge(10, 2)).toBe("claimed");
    expect(judge(-10, 0)).toBe("ignored");
    expect(judge(5, 10)).toBe("ignored");
  });
});

describe("installEdgeSwipe", () => {
  it("opens on a rightward swipe from the left edge and hides it below", () => {
    const s = setup();
    touch("touchstart", 30, 300);
    touch("touchmove", 40, 301);
    expect(s.onOpen).not.toHaveBeenCalled();
    const e = touch("touchmove", 30 + OPEN_PX, 302);
    expect(e.defaultPrevented).toBe(true);
    expect(s.onOpen).toHaveBeenCalledTimes(1);
    expect(s.inner).not.toHaveBeenCalled();
    touch("touchmove", 30 + OPEN_PX * 2, 302);
    expect(s.onOpen).toHaveBeenCalledTimes(1);
    touch("touchend", 0, 0);
    s.done();
  });

  it("leaves touches away from the edge alone", () => {
    const s = setup();
    touch("touchstart", EDGE_PX + 1, 300);
    touch("touchmove", EDGE_PX + 100, 300);
    expect(s.onOpen).not.toHaveBeenCalled();
    expect(s.inner).toHaveBeenCalled();
    s.done();
  });

  it("lets vertical drags (pull to refresh) through", () => {
    const s = setup();
    touch("touchstart", 10, 100);
    touch("touchmove", 12, 140);
    touch("touchmove", 60, 160);
    expect(s.onOpen).not.toHaveBeenCalled();
    expect(s.inner).toHaveBeenCalledTimes(2);
    s.done();
  });

  it("does nothing when the menu is open or on Quasar's own opener", () => {
    const s = setup(true);
    touch("touchstart", 5, 100);
    touch("touchmove", 100, 100);
    expect(s.onOpen).not.toHaveBeenCalled();
    s.state.open = false;
    const opener = document.createElement("div");
    opener.className = "q-drawer__opener";
    document.body.appendChild(opener);
    touch("touchstart", 5, 100, opener);
    touch("touchmove", 100, 100, opener);
    expect(s.onOpen).not.toHaveBeenCalled();
    opener.remove();
    s.done();
  });

  it("ignores multi-touch and stops after removal", () => {
    const s = setup();
    const e = new Event("touchstart", { bubbles: true }) as any;
    e.touches = [
      { clientX: 5, clientY: 5 },
      { clientX: 200, clientY: 5 },
    ];
    document.body.dispatchEvent(e);
    touch("touchmove", 100, 5);
    expect(s.onOpen).not.toHaveBeenCalled();
    s.done();
    touch("touchstart", 5, 100);
    touch("touchmove", 100, 100);
    expect(s.onOpen).not.toHaveBeenCalled();
  });
});
