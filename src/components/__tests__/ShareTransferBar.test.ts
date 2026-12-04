import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { VueWrapper } from "@vue/test-utils";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { FLIGHT_MS } from "src/js/share-transfer";

let ShareTransferBar: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  ShareTransferBar = (await import("../ShareTransferBar.vue")).default;
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Runs animation frames by hand, at the times given. */
function manualFrames() {
  const queue: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    queue.push(cb);
    return queue.length;
  });
  const cancel = vi.fn();
  vi.stubGlobal("cancelAnimationFrame", cancel);
  return {
    queue,
    cancel,
    run(t: number) {
      const cbs = queue.splice(0);
      for (const cb of cbs) cb(t);
    },
  };
}

async function mountBar(props: any) {
  wrapper = await mountApp(ShareTransferBar, { props });
  await settle();
  return wrapper;
}

const count = (w: VueWrapper<any>, id: string) =>
  w.findAll(`[data-testid="${id}"]`).length;

describe("ShareTransferBar", () => {
  it("draws what's owed and what's delivered as bits, with labels", async () => {
    const w = await mountBar({
      amountTih: 4096,
      filledTih: 1024,
      labels: true,
    });
    // 3072 = 110000000000 (12 bits), 1024 = 11 bits.
    expect(count(w, "share-left-bit")).toBe(12);
    expect(count(w, "share-right-bit")).toBe(11);
    expect(w.findAll(".bit-on")).toHaveLength(3);
    expect(w.find('[data-testid="share-transfer-left"]').text()).toMatch(
      /remaining$/
    );
    expect(w.find('[data-testid="share-transfer-right"]').text()).toMatch(
      / of .* delivered$/
    );
    expect(w.find("svg").attributes("aria-label")).toMatch(/delivered$/);
    expect(w.find("svg").attributes("style")).toContain("height: 18px");
  });

  it("leaves labels out unless asked and greys out when paused", async () => {
    const w = await mountBar({ amountTih: 1024, paused: true, height: 14 });
    expect(w.find('[data-testid="share-transfer-left"]').exists()).toBe(false);
    expect(w.classes()).toContain("share-transfer--paused");
    expect(w.find("svg").attributes("style")).toContain("height: 14px");
  });

  it("animates shares to the new number, then stops", async () => {
    const frames = manualFrames();
    vi.spyOn(performance, "now").mockReturnValue(0);
    const w = await mountBar({ amountTih: 4096, filledTih: 0, spreadMs: 1000 });
    expect(frames.queue).toHaveLength(0);
    await w.setProps({ filledTih: 2048 });
    expect(frames.queue).toHaveLength(1);
    frames.run(10);
    await settle();
    expect(count(w, "share-flight-bit")).toBeGreaterThan(0);
    for (let t = 50; t <= 1000 + FLIGHT_MS + 100; t += 50) frames.run(t);
    await settle();
    expect(frames.queue).toHaveLength(0);
    expect(count(w, "share-flight-bit")).toBe(0);
    expect(w.vm.model.right).toBe(2048);
    // 2048 = 1 followed by 11 zeros.
    expect(count(w, "share-right-bit")).toBe(12);
  });

  it("jumps straight to the number when motion is reduced", async () => {
    const frames = manualFrames();
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const w = await mountBar({ amountTih: 4096, filledTih: 0 });
    await w.setProps({ filledTih: 2048 });
    expect(frames.queue).toHaveLength(0);
    expect(w.vm.model.right).toBe(2048);
  });

  it("animates when the motion setting can't be read", async () => {
    const frames = manualFrames();
    vi.stubGlobal("matchMedia", () => {
      throw new Error("no matchMedia");
    });
    const w = await mountBar({ amountTih: 4096, filledTih: 0 });
    await w.setProps({ filledTih: 100 });
    expect(frames.queue).toHaveLength(1);
  });

  it("resets on a new amount and stops its frames when closed", async () => {
    const frames = manualFrames();
    const w = await mountBar({ amountTih: 4096, filledTih: 0 });
    await w.setProps({ filledTih: 1000 });
    await w.setProps({ amountTih: 8192 });
    expect(w.vm.model.left).toBe(7192);
    await w.setProps({ filledTih: 3000 });
    w.unmount();
    wrapper = null;
    expect(frames.cancel).toHaveBeenCalled();
  });

  it("sends each streamed share across as it arrives", async () => {
    const frames = manualFrames();
    vi.spyOn(performance, "now").mockReturnValue(100);
    const { useRedemptionSharesStore } = await import(
      "src/stores/redemptionShares"
    );
    const store = useRedemptionSharesStore();
    const listeners: Record<string, (s: any) => void> = {};
    const stops: string[] = [];
    vi.spyOn(store, "watch").mockImplementation((url: string, l?: any) => {
      listeners[url] = l;
      return () => stops.push(url);
    });
    const w = await mountBar({
      amountTih: 4096,
      filledTih: 0,
      progressUrl: "https://m/r/a",
    });
    expect(store.watch).toHaveBeenCalledTimes(1);
    listeners["https://m/r/a"]({ seq: 0, filledTih: 512, atMs: 100 });
    expect(frames.queue).toHaveLength(1);
    expect(w.vm.model.flights.map((f: any) => f.value)).toEqual([512]);
    // A new redemption: the old stream is let go.
    await w.setProps({ progressUrl: "https://m/r/b" });
    expect(stops).toEqual(["https://m/r/a"]);
    await w.setProps({ progressUrl: "" });
    expect(stops).toEqual(["https://m/r/a", "https://m/r/b"]);
    expect(store.watch).toHaveBeenCalledTimes(2);
  });
});
