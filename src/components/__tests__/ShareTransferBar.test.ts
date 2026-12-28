import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { VueWrapper } from "@vue/test-utils";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { FLIGHT_MS, digitSpanMs } from "src/js/share-transfer";
import { setEnergyEfficiency } from "src/js/hashu";
import { useSettingsStore } from "src/stores/settings";
import { ShareReplay, replayShares } from "src/js/share-replay";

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
    // Owed digits fade and slide; delivered ones change in place at once.
    expect(w.findAll('[data-testid="share-left-bit"].share-bit')).toHaveLength(
      12
    );
    expect(w.findAll('[data-testid="share-right-bit"].share-bit')).toHaveLength(
      0
    );
    expect(w.find('[data-testid="share-transfer-left"]').text()).toMatch(
      /remaining$/
    );
    expect(w.find('[data-testid="share-transfer-right"]').text()).toMatch(
      / of .* delivered$/
    );
    expect(w.find("svg").attributes("aria-label")).toMatch(/delivered$/);
    expect(w.find("svg").attributes("style")).toContain("height: 18px");
  });

  it("labels energy at the mine's rigs, and delivered work at its own", async () => {
    const settings = useSettingsStore();
    settings.hashuDisplayUnit = "KWH";
    settings.hashuAutoScaleUnit = false;
    const PIH = 1024;
    const w = await mountBar({
      amountTih: 4 * PIH * 1024,
      filledTih: PIH * 1024,
      labels: true,
      mineJPerTh: 20,
      deliveredJPerTh: 40,
    });
    const left = () => w.find('[data-testid="share-transfer-left"]').text();
    const right = () => w.find('[data-testid="share-transfer-right"]').text();
    // 1 EiH at 20 J/TH = 6.405 kWh; at 40 J/TH, 12.81 kWh.
    expect(left()).toBe("19.215 kWh remaining");
    // Rigs that mined it differ from the mine's now: no "of" whole.
    expect(right()).toBe("12.81 kWh delivered");
    await w.setProps({ deliveredJPerTh: 20 });
    expect(right()).toBe("6.405 kWh of 25.62 kWh delivered");
    // Delivered work with no stated figure: all hashes.
    await w.setProps({ deliveredJPerTh: null });
    expect(right()).toMatch(/EiH of .* EiH delivered$/);
    // Nothing delivered yet, no figure for it: reads like the whole.
    await w.setProps({ filledTih: 0 });
    expect(right()).toBe("0 kWh of 25.62 kWh delivered");
    await w.setProps({ filledTih: PIH * 1024, deliveredJPerTh: null });
    // Not given: the mine's figure for both.
    await w.setProps({ deliveredJPerTh: undefined });
    expect(right()).toBe("6.405 kWh of 25.62 kWh delivered");
    // Not given at all: the active mine's (none here), so hashes.
    await w.setProps({ mineJPerTh: undefined });
    setEnergyEfficiency(null);
    expect(left()).toMatch(/EiH remaining$/);
    settings.hashuDisplayUnit = "TiH";
    settings.hashuAutoScaleUnit = true;
  });

  it("leaves labels out unless asked and greys out when paused", async () => {
    const w = await mountBar({ amountTih: 1024, paused: true, height: 14 });
    expect(w.find('[data-testid="share-transfer-left"]').exists()).toBe(false);
    expect(w.classes()).toContain("share-transfer--paused");
    expect(w.find("svg").attributes("style")).toContain("height: 14px");
  });

  /** Stubs the store's watch; returns a way to send shares and what was
   * let go. */
  async function shares() {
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
    const send = (url: string, filledTih: number | null) =>
      listeners[url]({ seq: 0, filledTih, workTih: 1, atMs: 0, live: true });
    return { store, listeners, stops, send };
  }

  it("never animates a polled number: it jumps", async () => {
    const frames = manualFrames();
    const w = await mountBar({ amountTih: 4096, filledTih: 0 });
    await w.setProps({ filledTih: 2048 });
    expect(frames.queue).toHaveLength(0);
    expect(w.vm.model.right).toBe(2048);
    expect(count(w, "share-flight-bit")).toBe(0);
  });

  it("sends each real share across as it arrives, then stops", async () => {
    const frames = manualFrames();
    vi.spyOn(performance, "now").mockReturnValue(100);
    const { store, stops, send } = await shares();
    const w = await mountBar({
      amountTih: 4096,
      filledTih: 0,
      progressUrl: "https://m/r/a",
    });
    expect(store.watch).toHaveBeenCalledTimes(1);
    send("https://m/r/a", 512);
    expect(frames.queue).toHaveLength(1);
    expect(w.vm.model.flights.map((f: any) => f.value)).toEqual([512]);
    // It's taken off what's owed first, then flies.
    frames.run(110);
    await settle();
    expect(count(w, "share-flight-bit")).toBe(0);
    frames.run(100 + FLIGHT_MS + 10);
    await settle();
    expect(count(w, "share-flight-bit")).toBeGreaterThan(0);
    for (let t = 400; t <= 100 + 3 * FLIGHT_MS + 100; t += 50) frames.run(t);
    await settle();
    expect(frames.queue).toHaveLength(0);
    expect(w.vm.model.right).toBe(512);

    // Shares drive it: a poll doesn't move it, until the total changes.
    store.driven["https://m/r/a"] = true;
    await w.setProps({ filledTih: 900 });
    expect(w.vm.model.right).toBe(512);
    await w.setProps({ amountTih: 8192 });
    expect(w.vm.model.right).toBe(900);
    // A share the mine couldn't size: take the polled number.
    await w.setProps({ filledTih: 1000 });
    send("https://m/r/a", null);
    expect(w.vm.model.right).toBe(1000);
    delete store.driven["https://m/r/a"];

    // A new redemption: the old watch is let go.
    await w.setProps({ progressUrl: "https://m/r/b" });
    expect(stops).toEqual(["https://m/r/a"]);
    await w.setProps({ progressUrl: "" });
    expect(stops).toEqual(["https://m/r/a", "https://m/r/b"]);
    expect(store.watch).toHaveBeenCalledTimes(2);
  });

  it("plays each share's note as it lands, only with share sounds on", async () => {
    const audio = await import("src/js/share-audio");
    const play = vi.spyOn(audio, "playShareTone").mockReturnValue(true);
    const frames = manualFrames();
    vi.spyOn(performance, "now").mockReturnValue(100);
    const { listeners } = await shares();
    const settings = useSettingsStore();
    const w = await mountBar({
      amountTih: 4096,
      filledTih: 0,
      progressUrl: "https://m/r/s",
    });
    const tone = { step: 15, targetStep: 13 };
    const send = (seq: number, filledTih: number, t: any) =>
      listeners["https://m/r/s"]({
        seq,
        filledTih,
        workTih: 1,
        atMs: 0,
        live: true,
        creditedMs: 1000 + seq,
        flightMs: 100,
        tone: t,
      });
    const runAll = () => {
      for (let t = 200; t <= 5000; t += 50) frames.run(t);
    };
    settings.shareSounds = false;
    send(0, 256, tone);
    runAll();
    expect(play).not.toHaveBeenCalled();
    settings.shareSounds = true;
    send(1, 512, tone);
    send(2, 768, null);
    runAll();
    await settle();
    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith(tone, "https://m/r/s#1");
    expect(w.vm.model.right).toBe(768);
    settings.shareSounds = false;
  });

  it("stays quiet for shares not seen crossing, late, covered or hidden", async () => {
    const audio = await import("src/js/share-audio");
    const play = vi.spyOn(audio, "playShareTone").mockReturnValue(true);
    const frames = manualFrames();
    vi.spyOn(performance, "now").mockReturnValue(100);
    const { listeners } = await shares();
    const settings = useSettingsStore();
    settings.shareSounds = true;
    const w = await mountBar({
      amountTih: 4096,
      filledTih: 0,
      progressUrl: "https://m/r/q",
    });
    const tone = { step: 15, targetStep: 13 };
    let seq = 0;
    const send = (filledTih: number) =>
      listeners["https://m/r/q"]({
        seq: seq++,
        filledTih,
        workTih: 1,
        atMs: 0,
        live: true,
        creditedMs: 1000 + seq,
        flightMs: 100,
        tone,
      });
    // No frame while it crossed (the app was away): it lands unseen.
    send(256);
    frames.run(10_000);
    expect(play).not.toHaveBeenCalled();
    // Seen crossing, but frames stop before it lands: late, no note.
    send(512);
    const f = w.vm.model.flights[0];
    frames.run(f.bornMs + 50);
    frames.run(f.bornMs + f.durationMs + 1000);
    expect(play).not.toHaveBeenCalled();
    // The redemption sheet covers this bar.
    const release = audio.holdSolo();
    send(768);
    for (let t = 11_000; t <= 20_000; t += 50) frames.run(t);
    expect(play).not.toHaveBeenCalled();
    release();
    settings.shareSounds = false;
  });

  it("out of view: plays each share as it arrives, if background play is on", async () => {
    const audio = await import("src/js/share-audio");
    const play = vi.spyOn(audio, "playShareTone").mockReturnValue(true);
    const frames = manualFrames();
    vi.spyOn(performance, "now").mockReturnValue(100);
    const vis = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("hidden");
    const { listeners } = await shares();
    const settings = useSettingsStore();
    settings.shareSounds = true;
    settings.shareSoundsBackground = true;
    await mountBar({
      amountTih: 4096,
      filledTih: 0,
      progressUrl: "https://m/r/h",
    });
    const tone = { step: 15, targetStep: 13 };
    let seq = 0;
    const send = (filledTih: number, t: any = tone) =>
      listeners["https://m/r/h"]({
        seq: seq++,
        filledTih,
        workTih: 1,
        atMs: 0,
        live: true,
        creditedMs: 1000 + seq,
        flightMs: 100,
        tone: t,
      });
    send(256);
    expect(play).toHaveBeenCalledWith(tone, "https://m/r/h#0");
    // Its landing (frames running hidden) doesn't play it again.
    for (let t = 200; t <= 5000; t += 50) frames.run(t);
    expect(play).toHaveBeenCalledTimes(1);
    send(300, null);
    // Off, or covered by the sheet: quiet.
    settings.shareSoundsBackground = false;
    send(512);
    settings.shareSoundsBackground = true;
    const release = audio.holdSolo();
    send(768);
    release();
    settings.shareSounds = false;
    send(1024);
    expect(play).toHaveBeenCalledTimes(1);
    vis.mockRestore();
  });

  it("holds the solo while mounted as the sheet's bar", async () => {
    const audio = await import("src/js/share-audio");
    const w = await mountBar({ amountTih: 4096, filledTih: 0, solo: true });
    expect(audio.mayPlay(false)).toBe(false);
    w.unmount();
    wrapper = null;
    expect(audio.mayPlay(false)).toBe(true);
  });

  it("lands a share at its accepted time after its expected find time", async () => {
    const frames = manualFrames();
    vi.spyOn(performance, "now").mockReturnValue(100);
    const { listeners } = await shares();
    const w = await mountBar({
      amountTih: 4096,
      filledTih: 0,
      progressUrl: "https://m/r/t",
    });
    const timed = (filledTih: number, creditedMs: number, flightMs: number) =>
      listeners["https://m/r/t"]({
        seq: 0,
        filledTih,
        workTih: 1,
        atMs: 0,
        creditedMs,
        flightMs,
        live: true,
      });
    timed(512, 1_000_000, 4000);
    timed(1024, 1_002_000, 1000);
    const [a, b] = w.vm.model.flights;
    // The first starts subtracting now, leaves as that ends and takes 4 s;
    // the second lands 2 s after it.
    const sub = digitSpanMs(4096, 3584, -1);
    expect([a.bornMs, a.durationMs]).toEqual([100 + sub, 4000]);
    expect(b.bornMs + b.durationMs).toBe(100 + sub + 4000 + 2000);
    expect(b.launched).toBe(false);
    for (let t = 150; t <= 12_200; t += 50) frames.run(t);
    await settle();
    expect(w.vm.model.right).toBe(1024);
    expect(frames.queue).toHaveLength(0);
  });

  it("assumes a 64 ms round trip when the mine didn't say when it sent a share", async () => {
    const frames = manualFrames();
    vi.spyOn(performance, "now").mockReturnValue(100);
    const { listeners } = await shares();
    const w = await mountBar({
      amountTih: 4096,
      filledTih: 0,
      progressUrl: "https://m/r/rtt",
    });
    const timed = (filledTih: number, creditedMs: number) =>
      listeners["https://m/r/rtt"]({
        seq: 0,
        filledTih,
        workTih: 1,
        atMs: 0,
        creditedMs,
        flightMs: null,
        live: true,
      });
    timed(512, 1_000_000);
    timed(1024, 1_003_000);
    const [a, b] = w.vm.model.flights;
    const sub = digitSpanMs(4096, 3584, -1);
    expect([a.bornMs, a.durationMs]).toEqual([100 + sub, FLIGHT_MS]);
    // Landings keep the real 3 s between accepts.
    expect(b.durationMs).toBe(FLIGHT_MS);
    expect(b.bornMs + b.durationMs).toBe(100 + sub + FLIGHT_MS + 3000);
    for (let t = 150; t <= 3200 + 3 * FLIGHT_MS; t += 50) frames.run(t);
    await settle();
    expect(w.vm.model.right).toBe(1024);
  });

  it("jumps straight to a share's number when motion is reduced", async () => {
    const frames = manualFrames();
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const { send } = await shares();
    const w = await mountBar({
      amountTih: 4096,
      filledTih: 0,
      progressUrl: "https://m/r/c",
    });
    send("https://m/r/c", 2048);
    expect(frames.queue).toHaveLength(0);
    expect(w.vm.model.right).toBe(2048);
  });

  it("animates when the motion setting can't be read", async () => {
    const frames = manualFrames();
    vi.stubGlobal("matchMedia", () => {
      throw new Error("no matchMedia");
    });
    const { send } = await shares();
    await mountBar({
      amountTih: 4096,
      filledTih: 0,
      progressUrl: "https://m/r/d",
    });
    send("https://m/r/d", 100);
    expect(frames.queue).toHaveLength(1);
  });

  it("stops its frames and its watch when closed", async () => {
    const frames = manualFrames();
    const { send, stops } = await shares();
    const w = await mountBar({
      amountTih: 4096,
      filledTih: 0,
      progressUrl: "https://m/r/e",
    });
    send("https://m/r/e", 1000);
    w.unmount();
    wrapper = null;
    expect(frames.cancel).toHaveBeenCalled();
    expect(stops).toEqual(["https://m/r/e"]);
  });

  it("shows the final number when the redemption ends mid-replay", async () => {
    manualFrames();
    vi.spyOn(performance, "now").mockReturnValue(100);
    const { store, send } = await shares();
    const url = "https://m/r/done";
    const w = await mountBar({
      amountTih: 4096,
      filledTih: 0,
      progressUrl: url,
    });
    // Reopened after it finished: shares replay, and drive the bar.
    store.driven[url] = true;
    send(url, 512);
    // The poll says it's all delivered: shares still drive, so it waits.
    await w.setProps({ filledTih: 4096 });
    expect(w.vm.model.right).toBe(0);
    // It ended and stops listening: the bar takes the mine's number.
    await w.setProps({ progressUrl: "" });
    expect(w.vm.model.left).toBe(0);
    expect(w.vm.model.right).toBe(4096);
    expect(w.vm.model.flights).toHaveLength(0);
    expect(count(w, "share-left-bit")).toBe(0);
    delete store.driven[url];
  });

  describe("replay", () => {
    const T0 = 1_700_000_000_000;
    const recorded = () =>
      new ShareReplay(
        replayShares([
          { seq: 0, credited_ms: T0, filled_tih: 1024 },
          {
            seq: 1,
            credited_ms: T0 + 1000,
            filled_tih: 2048,
            sent_ms: T0 + 936,
          },
        ])
      );

    it("shows the recorded total where the replay is, and plays shares across", async () => {
      const frames = manualFrames();
      const now = vi.spyOn(performance, "now").mockReturnValue(0);
      const r = recorded();
      const w = await mountBar({ amountTih: 4096, filledTih: 3000, replay: r });
      // Starts before the first share: nothing delivered yet, whatever
      // the live number is.
      expect(w.vm.model.right).toBe(0);
      expect(w.vm.model.left).toBe(4096);
      // Dragged forward over the first share: it goes across.
      r.seek(T0 + 500, 0);
      expect(w.vm.model.right).toBe(0);
      expect(w.vm.model.flights).toHaveLength(1);
      for (let t = 50; t < 3000; t += 50) frames.run(t);
      expect(w.vm.model.right).toBe(1024);
      expect(w.vm.model.flights).toHaveLength(0);
      now.mockReturnValue(10);
      r.play(10);
      frames.run(600);
      expect(w.vm.model.flights).toHaveLength(1);
      for (let t = 650; t < 10_000; t += 50) frames.run(t);
      expect(w.vm.model.right).toBe(2048);
      expect(r.playing).toBe(false);
      // Unchanged live number while it replays.
      await w.setProps({ filledTih: 3500 });
      expect(w.vm.model.right).toBe(2048);
    });

    it("lands shares closer together at a faster speed", async () => {
      const frames = manualFrames();
      const now = vi.spyOn(performance, "now").mockReturnValue(0);
      const r = new ShareReplay(
        replayShares([
          { seq: 0, credited_ms: T0, filled_tih: 1024 },
          { seq: 1, credited_ms: T0 + 8000, filled_tih: 2048 },
          { seq: 2, credited_ms: T0 + 16_000, filled_tih: 3072 },
        ])
      );
      const w = await mountBar({ amountTih: 4096, filledTih: 0, replay: r });
      r.setRate(8, 0);
      r.play(0);
      const landed: number[] = [];
      let seen = 0;
      const until = (end: number, from: number) => {
        for (let t = from; t < end; t += 20) {
          now.mockReturnValue(t);
          frames.run(t);
          if (w.vm.model.right > seen) {
            seen = w.vm.model.right;
            landed.push(t);
          }
        }
      };
      until(2000, 20);
      // 8 s apart on the recorded clock: about 1 s apart at 8x.
      expect(landed).toHaveLength(2);
      expect(landed[1] - landed[0]).toBeGreaterThan(900);
      expect(landed[1] - landed[0]).toBeLessThan(1100);
      // Back to real time mid-play: the bar's clock resets, no stall.
      r.setRate(1, 2000);
      until(20_000, 2020);
      expect(landed).toHaveLength(3);
      expect(w.vm.model.right).toBe(3072);
    });

    it("flies the shares back when dragged back", async () => {
      const frames = manualFrames();
      vi.spyOn(performance, "now").mockReturnValue(0);
      const r = recorded();
      const w = await mountBar({ amountTih: 4096, filledTih: 0, replay: r });
      r.seek(r.endMs, 0);
      for (let t = 50; t < 5000; t += 50) frames.run(t);
      expect(w.vm.model.right).toBe(2048);
      r.seek(T0 + 500, 0);
      // The bar's numbers are where it was dragged to; drawn, the share
      // is on its way back.
      expect(w.vm.model.right).toBe(1024);
      expect(w.vm.retreat).not.toBeNull();
      // 2048 - 1024 changes two digits: it leaves one step later.
      frames.run(100);
      await settle();
      expect(count(w, "share-flight-bit")).toBe(11);
      for (let t = 150; t < 5000; t += 50) frames.run(t);
      await settle();
      expect(w.vm.retreat).toBeNull();
      expect(count(w, "share-flight-bit")).toBe(0);
      expect(count(w, "share-right-bit")).toBe(11);
    });

    it("sends shares across and back while the drag is still going", async () => {
      const frames = manualFrames();
      const now = vi.spyOn(performance, "now").mockReturnValue(0);
      const r = recorded();
      const w = await mountBar({ amountTih: 4096, filledTih: 0, replay: r });
      // Forward steps: each passed share leaves as the finger passes it,
      // without the ones already going starting over.
      r.seek(T0 + 500, 0, true);
      expect(w.vm.model.flights).toHaveLength(1);
      now.mockReturnValue(100);
      r.seek(T0 + 600, 100, true); // passes nothing
      now.mockReturnValue(200);
      r.seek(r.endMs, 200, true);
      expect(w.vm.model.flights).toHaveLength(2);
      expect(w.vm.scrubAt).toBe(200);
      for (let t = 250; t < 3000; t += 50) frames.run(t);
      expect(w.vm.model.right).toBe(2048);
      // Back steps fly back, the second joining the first in the air.
      now.mockReturnValue(3000);
      r.seek(T0 + 500, 3000, true);
      const retreat = w.vm.retreat;
      expect(retreat).not.toBeNull();
      expect(w.vm.model.right).toBe(1024);
      now.mockReturnValue(3050);
      r.seek(T0 - 1, 3050, true);
      expect(w.vm.retreat).toBe(retreat);
      expect(retreat.endLeft).toBe(4096);
      expect(w.vm.model.right).toBe(0);
      // Forward again mid-flight: the ones flying back give way.
      now.mockReturnValue(3100);
      r.seek(T0 + 500, 3100, true);
      expect(w.vm.retreat).toBeNull();
      expect(w.vm.model.flights).toHaveLength(1);
      // Released where it is: the bar carries on and goes back to the
      // recorded clock for playing on.
      const retime = vi.spyOn(w.vm.model, "retime");
      r.seek(T0 + 500, 3150);
      expect(w.vm.scrubAt).toBe(0);
      expect(retime).toHaveBeenCalled();
      expect(w.vm.model.flights).toHaveLength(1);
      for (let t = 3200; t < 6000; t += 50) frames.run(t);
      expect(w.vm.model.right).toBe(1024);
      // A long gap between steps still spreads them over at most DRAG_MS,
      // and a back step after the retreat has landed starts a new one.
      r.seek(r.endMs, 6000, true);
      for (let t = 6050; t < 9000; t += 50) frames.run(t);
      r.seek(T0 + 500, 20_000, true);
      expect(w.vm.retreat).not.toBeNull();
    });

    const toned = () => {
      const r = recorded();
      r.shares.forEach((sh, i) => {
        sh.tone = { step: 14 + i, targetStep: 13 };
        sh.d = 2 ** (14 + i);
      });
      return r;
    };

    it("playing through to the end of a finished one asks for its chime", async () => {
      const frames = manualFrames();
      const now = vi.spyOn(performance, "now").mockReturnValue(0);
      const r = toned();
      const w = await mountBar({ amountTih: 4096, filledTih: 0, replay: r });
      r.seek(r.startMs, 0);
      r.play(0);
      let endedAt = 0;
      for (let t = 50; t < 20000; t += 50) {
        now.mockReturnValue(t);
        frames.run(t);
        if (!endedAt && w.emitted("ended")) endedAt = t;
      }
      expect(w.emitted("ended")).toHaveLength(1);
      // After the last share landed, not when the timeline reached its end.
      expect(endedAt).toBeGreaterThan(r.endMs - r.startMs);
      // Playing, then a jump to the end: that jump's chime, not this one.
      r.seek(r.startMs, 20000);
      r.play(20000);
      for (let t = 20050; t < 21000; t += 50) {
        now.mockReturnValue(t);
        frames.run(t);
      }
      r.seek(r.endMs, 21000);
      for (let t = 21050; t < 30000; t += 50) {
        now.mockReturnValue(t);
        frames.run(t);
      }
      expect(w.emitted("ended")).toHaveLength(1);
    });

    it("a jump plays one chime of the shares it skipped, not each note", async () => {
      const frames = manualFrames();
      const now = vi.spyOn(performance, "now").mockReturnValue(0);
      const audio = await import("src/js/share-audio");
      const chime = vi.spyOn(audio, "playChime").mockReturnValue(true);
      vi.spyOn(audio, "pageHidden").mockReturnValue(false);
      const settings = useSettingsStore();
      settings.shareSounds = true;
      settings.shareChimeStyle = "rising";
      const r = toned();
      const w = await mountBar({ amountTih: 4096, filledTih: 0, replay: r });
      // To the end: the shares cross quietly, then the chime of what was
      // skipped (rising), and no finishing chime on top.
      r.seek(r.endMs, 0);
      expect(w.vm.model.flights.every((f: any) => f.tone === null)).toBe(true);
      expect(chime).not.toHaveBeenCalled();
      // It starts as the first share lands, while the other still flies.
      let flyingAtChime = -1;
      chime.mockImplementation(() => {
        flyingAtChime = w.vm.model.flights.length;
        return true;
      });
      for (let t = 50; t < 5000; t += 50) frames.run(t);
      expect(chime).toHaveBeenCalledTimes(1);
      expect(flyingAtChime).toBe(1);
      expect(chime.mock.calls[0][0]).toEqual([
        { step: 14, targetStep: 13 },
        { step: 15, targetStep: 13 },
      ]);
      expect(w.emitted("ended")).toBeUndefined();
      // Back to the start: the same chime in reverse (falling), once the
      // shares have flown back.
      chime.mockClear();
      now.mockReturnValue(5000);
      r.seek(T0 - 1, 5000);
      expect(chime).not.toHaveBeenCalled();
      // As the first share gets home, before the last.
      let backAtChime = -1;
      chime.mockImplementation(() => {
        backAtChime = performance.now();
        return true;
      });
      const lands = [...w.vm.retreat.lands];
      for (let t = 5050; t < 12000; t += 50) {
        now.mockReturnValue(t);
        frames.run(t);
      }
      expect(backAtChime).toBeGreaterThanOrEqual(Math.min(...lands));
      expect(backAtChime).toBeLessThan(Math.max(...lands));
      expect(chime.mock.calls[0][0]).toEqual([
        { step: 15, targetStep: 13 },
        { step: 14, targetStep: 13 },
      ]);
      // With sounds off, or nothing toned skipped: none.
      chime.mockClear();
      settings.shareSounds = false;
      now.mockReturnValue(12000);
      r.seek(r.endMs, 12000);
      for (let t = 12050; t < 17000; t += 50) frames.run(t);
      expect(chime).not.toHaveBeenCalled();
      settings.shareSounds = true;
      r.shares.forEach((sh) => (sh.tone = null));
      now.mockReturnValue(17000);
      r.seek(T0 - 1, 17000);
      for (let t = 17050; t < 24000; t += 50) frames.run(t);
      expect(chime).not.toHaveBeenCalled();
      // A tap (a drag step, then let go): the same chime, once.
      r.shares.forEach((sh, i) => (sh.tone = { step: 14 + i, targetStep: 13 }));
      now.mockReturnValue(24100);
      r.seek(r.endMs, 24100, true);
      now.mockReturnValue(24150);
      r.seek(r.endMs, 24150);
      for (let t = 24200; t < 30000; t += 50) frames.run(t);
      expect(chime).toHaveBeenCalledTimes(1);
      expect(w.emitted("ended")).toBeUndefined();
      // A drag: quiet while dragging (no note or chime), then on release
      // one chime of every share from where it started, even dragged
      // back past them and on again; at the end, no finishing chime.
      now.mockReturnValue(29000);
      r.seek(T0 + 500, 29000);
      for (let t = 29050; t < 30000; t += 50) frames.run(t);
      chime.mockClear();
      const note = vi.spyOn(audio, "playShareTone");
      note.mockClear();
      now.mockReturnValue(30100);
      r.seek(T0 - 1, 30100, true);
      now.mockReturnValue(30200);
      r.seek(r.endMs, 30200, true);
      for (let t = 30250; t < 33000; t += 50) {
        now.mockReturnValue(t);
        frames.run(t);
      }
      expect(chime).not.toHaveBeenCalled();
      // Its shares arrived while dragging: the chime plays at once.
      now.mockReturnValue(33000);
      r.seek(r.endMs, 33000);
      expect(chime).toHaveBeenCalledTimes(1);
      for (let t = 33050; t < 38000; t += 50) frames.run(t);
      expect(note).not.toHaveBeenCalled();
      expect(chime).toHaveBeenCalledTimes(1);
      // From T0 + 500 to the end: only the second share.
      expect(chime.mock.calls[0][0]).toEqual([{ step: 15, targetStep: 13 }]);
      expect(w.emitted("ended")).toBeUndefined();
      // Dragged and let go where it started: no chime.
      chime.mockClear();
      r.seek(T0 - 1, 38000, true);
      r.seek(r.endMs, 38100, true);
      r.seek(r.endMs, 38200);
      for (let t = 38250; t < 42000; t += 50) frames.run(t);
      expect(chime).not.toHaveBeenCalled();
      settings.shareSounds = false;
    });

    it("plays a jump's chime at once when motion is reduced", async () => {
      manualFrames();
      vi.spyOn(performance, "now").mockReturnValue(0);
      vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as any);
      const audio = await import("src/js/share-audio");
      const chime = vi.spyOn(audio, "playChime").mockReturnValue(true);
      vi.spyOn(audio, "pageHidden").mockReturnValue(false);
      const settings = useSettingsStore();
      settings.shareSounds = true;
      const r = toned();
      await mountBar({ amountTih: 4096, filledTih: 0, replay: r });
      r.seek(r.endMs, 0);
      expect(chime).toHaveBeenCalledTimes(1);
      settings.shareSounds = false;
    });

    it("a jump, or a new drag, cuts off the notes of the one before", async () => {
      const audio = await import("src/js/share-audio");
      const stop = vi.spyOn(audio, "stopShareNotes");
      const frames = manualFrames();
      const now = vi.spyOn(performance, "now").mockReturnValue(0);
      const r = recorded();
      await mountBar({ amountTih: 4096, filledTih: 0, replay: r });
      stop.mockClear();
      r.seek(T0 + 500, 0);
      frames.run(16);
      expect(stop).toHaveBeenCalledTimes(1);
      // The steps of one drag go on as one run.
      now.mockReturnValue(100);
      r.seek(T0 + 600, 100, true);
      frames.run(116);
      now.mockReturnValue(200);
      r.seek(T0 + 700, 200, true);
      frames.run(216);
      expect(stop).toHaveBeenCalledTimes(2);
    });

    it("plays on from a jump only once its shares have finished moving", async () => {
      const frames = manualFrames();
      const now = vi.spyOn(performance, "now").mockReturnValue(0);
      const r = recorded();
      const w = await mountBar({ amountTih: 4096, filledTih: 0, replay: r });
      // Jumped forward over the first share, then set playing (as the
      // timeline does on release): it waits while that share crosses.
      r.seek(T0 + 500, 0);
      r.play(0);
      expect(r.playing).toBe(false);
      expect(w.vm.model.flights).toHaveLength(1);
      now.mockReturnValue(3000);
      // Landed, but its notes still play: it waits for them too.
      const audio = await import("src/js/share-audio");
      const run = vi.spyOn(audio, "runPlaying").mockReturnValue(true);
      for (let t = 50; t <= 2950; t += 50) frames.run(t);
      expect(w.vm.holdPlay).toBe(true);
      run.mockRestore();
      frames.run(3000);
      // Landed and heard, then it plays on from there.
      expect(w.vm.holdPlay).toBe(false);
      expect(r.playing).toBe(true);
      expect(w.vm.model.right).toBe(1024);
      // Dragged back and let go: the same while it flies back.
      r.pause(3000);
      now.mockReturnValue(3100);
      r.seek(T0 + 600, 3100, true);
      r.seek(T0 - 1, 3150, true);
      now.mockReturnValue(3200);
      r.seek(T0 - 1, 3200);
      r.play(3200);
      expect(r.playing).toBe(false);
      expect(w.vm.holdPlay).toBe(true);
      now.mockReturnValue(9000);
      for (let t = 3250; t <= 9000; t += 50) frames.run(t);
      expect(w.vm.holdPlay).toBe(false);
      expect(w.vm.retreat).toBeNull();
    });

    it("dragged back, the shares fly home quietly; the release plays their chime falling", async () => {
      const frames = manualFrames();
      const now = vi.spyOn(performance, "now").mockReturnValue(0);
      const audio = await import("src/js/share-audio");
      const play = vi.spyOn(audio, "playShareTone").mockReturnValue(true);
      const chime = vi.spyOn(audio, "playChime").mockReturnValue(true);
      // (An earlier test's visibilityState spy lingers on document.)
      vi.spyOn(audio, "pageHidden").mockReturnValue(false);
      const settings = useSettingsStore();
      settings.shareSounds = true;
      settings.shareChimeStyle = "rising";
      const r = toned();
      const w = await mountBar({ amountTih: 4096, filledTih: 0, replay: r });
      r.seek(r.endMs, 0);
      for (let t = 50; t < 5000; t += 50) frames.run(t);
      chime.mockClear();
      play.mockClear();
      now.mockReturnValue(5000);
      r.seek(T0 + 500, 5000, true);
      now.mockReturnValue(5100);
      r.seek(T0 - 1, 5100, true);
      expect(w.vm.retreat).not.toBeNull();
      now.mockReturnValue(5150);
      r.seek(T0 - 1, 5150);
      // As the first gets home, before the last.
      let at = -1;
      chime.mockImplementation(() => {
        at = performance.now();
        return true;
      });
      const lands = [...w.vm.retreat.lands];
      for (let t = 5200; t < 12000; t += 50) {
        now.mockReturnValue(t);
        frames.run(t);
      }
      expect(play).not.toHaveBeenCalled();
      expect(chime.mock.calls[0][0]).toEqual([
        { step: 15, targetStep: 13 },
        { step: 14, targetStep: 13 },
      ]);
      expect(at).toBeGreaterThanOrEqual(Math.min(...lands));
      expect(at).toBeLessThan(Math.min(...lands) + 50);
      settings.shareSounds = false;
    });

    it("drag steps jump without flights when motion is reduced", async () => {
      manualFrames();
      vi.spyOn(performance, "now").mockReturnValue(0);
      vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as any);
      const r = recorded();
      const w = await mountBar({ amountTih: 4096, filledTih: 0, replay: r });
      r.seek(r.endMs, 0, true);
      expect(w.vm.model.right).toBe(2048);
      expect(w.vm.model.flights).toHaveLength(0);
      r.seek(T0 + 500, 10, true);
      expect(w.vm.retreat).toBeNull();
      expect(w.vm.model.right).toBe(1024);
    });

    it("jumps without flights when motion is reduced", async () => {
      manualFrames();
      vi.spyOn(performance, "now").mockReturnValue(0);
      vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as any);
      const r = recorded();
      const w = await mountBar({ amountTih: 4096, filledTih: 0, replay: r });
      r.seek(r.endMs, 0);
      expect(w.vm.model.right).toBe(2048);
      expect(w.vm.model.flights).toHaveLength(0);
      r.seek(T0 + 500, 0);
      expect(w.vm.retreat).toBeNull();
      expect(w.vm.model.right).toBe(1024);
    });

    it("goes back to the live redemption when the replay closes", async () => {
      manualFrames();
      vi.spyOn(performance, "now").mockReturnValue(0);
      const { stops } = await shares();
      const w = await mountBar({
        amountTih: 4096,
        filledTih: 3072,
        progressUrl: "https://m/r/replay",
        replay: recorded(),
      });
      // Not listening to the live stream while replaying.
      expect(w.vm.unwatch).toBeNull();
      await w.setProps({ replay: null });
      expect(w.vm.unwatch).not.toBeNull();
      expect(w.vm.model.right).toBe(3072);
      w.unmount();
      wrapper = null;
      expect(stops).toEqual(["https://m/r/replay"]);
    });
  });
});
