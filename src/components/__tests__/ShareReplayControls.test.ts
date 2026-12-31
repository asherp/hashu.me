import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { VueWrapper } from "@vue/test-utils";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import {
  emptyRecord,
  useRedemptionSharesStore,
} from "src/stores/redemptionShares";
import { ShareReplay } from "src/js/share-replay";
import { useSettingsStore } from "src/stores/settings";

const URL_ = "https://mine.example/checkout/api/redemption/rp";
const T0 = 1_700_000_000_000;

let ShareReplayControls: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  ShareReplayControls = (await import("../ShareReplayControls.vue")).default;
});
afterEach(() => {
  useSettingsStore().replayRate = 1;
  wrapper?.unmount();
  wrapper = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const rows = [
  { key: URL_, seq: 0, credited_ms: T0, filled_tih: 1, sent_ms: null },
  { key: URL_, seq: 1, credited_ms: T0 + 1000, filled_tih: 2, sent_ms: null },
];

async function mountControls(
  held: number,
  stored: any[] = rows,
  extra: Record<string, unknown> = {}
) {
  const store = useRedemptionSharesStore();
  store.records[URL_] = { ...emptyRecord(URL_), held };
  vi.spyOn(store, "sharesOf").mockResolvedValue(stored as any);
  const { "onUpdate:replay": also, ...rest } = extra as any;
  // It can emit while it mounts (shares already held): applied after.
  let w: VueWrapper<any> | null = null;
  let early: { r: any } | null = null;
  w = await mountApp(ShareReplayControls, {
    props: {
      progressUrl: URL_,
      replay: null,
      ...rest,
      "onUpdate:replay": (r: any) => {
        also?.(r);
        if (w) void w.setProps({ replay: r });
        else early = { r };
      },
    },
  });
  wrapper = w;
  await settle();
  if (early) await w.setProps({ replay: (early as { r: any }).r });
  return w!;
}

const find = (w: VueWrapper<any>, id: string) =>
  w.find(`[data-testid="${id}"]`);

describe("ShareReplayControls", () => {
  it("shows the timeline, at now, as soon as shares are held", async () => {
    const w = await mountControls(0);
    expect(find(w, "share-replay").exists()).toBe(false);
    useRedemptionSharesStore().records[URL_].held = 2;
    await settle();
    expect(find(w, "share-replay").exists()).toBe(true);
    // Live: at the last share, nothing handed to the bar. No play or
    // close buttons (they read as stopping the redemption): only the
    // speed and sound buttons.
    expect(w.vm.pos).toBe(T0 + 1000);
    expect(w.props("replay")).toBeNull();
    expect(w.findAll("button")).toHaveLength(2);
    expect(find(w, "share-replay-speed").text()).toBe("1×");
    expect(find(w, "share-sound-toggle").exists()).toBe(true);
    expect(w.vm.clock).toBe(
      new Date(T0 + 1000).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    );
  });

  it("dragging from now starts the replay there; the release plays on", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const now = vi.spyOn(performance, "now").mockReturnValue(0);
    const w = await mountControls(2);
    const slider = w.findComponent({ name: "QSlider" });
    // Before the prop comes back, a second step reuses the same replay.
    slider.vm.$emit("update:model-value", T0 + 500);
    const r: ShareReplay = w.vm.handed;
    expect(r).toBeInstanceOf(ShareReplay);
    // From now (the end) back to T0 + 500: the last share flies back.
    expect(r.dragged?.dir).toBe(-1);
    expect(r.dragged?.shares).toHaveLength(1);
    expect(r.scrubbing).toBe(true);
    const seek = vi.spyOn(r, "seek");
    slider.vm.$emit("update:model-value", T0 + 100);
    slider.vm.$emit("update:model-value", null);
    expect(w.vm.handed).toBe(r);
    await settle();
    expect(w.props("replay")).toBe(r);
    expect(seek.mock.calls).toEqual([[T0 + 100, 0, true]]);
    expect(w.vm.pos).toBe(T0 + 100);
    w.vm.refresh();
    expect(w.vm.pos).toBe(T0 + 100);
    // Released: plays on from there in real time.
    slider.vm.$emit("change", T0 + 100);
    expect(r.scrubbing).toBe(false);
    expect(r.playing).toBe(true);
    expect(w.emitted("ended")).toBeUndefined();
    now.mockReturnValue(300);
    vi.advanceTimersByTime(300);
    expect(w.vm.pos).toBe(T0 + 400);
    w.vm.seek(null);
    // A drag while it plays pauses it until the release.
    w.vm.dragTo(T0 + 200);
    expect(r.playing).toBe(false);
    w.vm.seek(T0 + 200);
    expect(r.playing).toBe(true);
    // Back at now, it hands back to live once the shares have landed.
    now.mockReturnValue(10_000);
    vi.advanceTimersByTime(300);
    expect(w.vm.pos).toBe(T0 + 1000);
    expect(w.props("replay")).toBe(r);
    now.mockReturnValue(12_100);
    vi.advanceTimersByTime(300);
    await settle();
    expect(w.props("replay")).toBeNull();
    expect(w.vm.handed).toBeNull();
    expect(r.playing).toBe(false);
    expect(w.vm.timer).toBeNull();
    // Dragged on past now: there again, it waits again.
    w.vm.dragTo(T0 + 900);
    w.vm.seek(T0 + 900);
    now.mockReturnValue(12_200);
    w.vm.refresh();
    expect(w.vm.atNowSince).toBe(0);
    w.vm.close();
  });

  it("a tap that steps and lets go at once (touch) is one jump from now", async () => {
    vi.spyOn(performance, "now").mockReturnValue(0);
    const w = await mountControls(2);
    const slider = w.findComponent({ name: "QSlider" });
    // Both before the prop comes back.
    slider.vm.$emit("update:model-value", T0 + 500);
    slider.vm.$emit("change", T0 + 500);
    const r: ShareReplay = w.vm.handed;
    // The bar, given it now, sees a jump back from the end: the last
    // share flies back.
    expect(r.dragged?.dir).toBe(-1);
    expect(r.dragged?.shares).toHaveLength(1);
    expect(r.scrubbing).toBe(false);
    expect(r.positionAt(0)).toBe(T0 + 500);
    await settle();
    expect(w.props("replay")).toBe(r);
    w.vm.close();
  });

  it("the speed button cycles 1x, 2x, 4x... 64x, then back to 1x", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const now = vi.spyOn(performance, "now").mockReturnValue(0);
    const w = await mountControls(2);
    const r: ShareReplay = w.vm.timeline;
    const speed = () => find(w, "share-replay-speed");
    await speed().trigger("click");
    expect(speed().text()).toBe("2×");
    expect(r.rate).toBe(2);
    // Plays from the start at 2x: 300 ms on the clock moves it 600 ms.
    w.vm.seek(T0);
    await settle();
    expect(r.playing).toBe(true);
    now.mockReturnValue(300);
    vi.advanceTimersByTime(300);
    expect(w.vm.pos).toBe(T0 + 600);
    // Faster mid-play carries on from where it is.
    await speed().trigger("click");
    expect(speed().text()).toBe("4×");
    now.mockReturnValue(400);
    w.vm.refresh();
    expect(w.vm.pos).toBe(T0 + 1000);
    for (const label of ["8×", "16×", "32×", "64×", "1×"]) {
      await speed().trigger("click");
      expect(speed().text()).toBe(label);
    }
    expect(r.rate).toBe(1);
    w.vm.close();
  });

  it("a timeline loaded later takes the speed already picked", async () => {
    const w = await mountControls(0);
    w.vm.nextSpeed();
    expect(w.vm.rate).toBe(2);
    useRedemptionSharesStore().records[URL_].held = 2;
    await settle();
    expect(w.vm.timeline.rate).toBe(2);
  });

  it("the speed is one wallet setting: kept, and shared by every redemption", async () => {
    const a = await mountControls(2);
    const other = "https://mine.example/checkout/api/redemption/other";
    useRedemptionSharesStore().records[other] = {
      ...emptyRecord(other),
      held: 2,
    };
    const b = await mountApp(ShareReplayControls, {
      props: { progressUrl: other, replay: null },
    });
    await settle();
    await find(a, "share-replay-speed").trigger("click");
    await find(a, "share-replay-speed").trigger("click");
    expect(useSettingsStore().replayRate).toBe(4);
    expect(localStorage.getItem("hashu.settings.replayRate")).toBe("4");
    // The other redemption's sheet follows, timeline and all.
    expect(find(b, "share-replay-speed").text()).toBe("4×");
    expect(b.vm.timeline.rate).toBe(4);
    expect(a.vm.timeline.rate).toBe(4);
    b.unmount();
  });

  it("the speed button is hidden while an open redemption is at Live", async () => {
    useSettingsStore().replayRate = 8;
    const now = vi.spyOn(performance, "now").mockReturnValue(0);
    const w = await mountControls(2, rows, { open: true, etaMs: T0 + 60_000 });
    const speed = () => find(w, "share-replay-speed");
    expect(w.vm.atLive).toBe(true);
    // Next to live shares, "8×" read as 8 times the hashrate.
    expect(speed().exists()).toBe(false);
    expect(find(w, "share-sound-toggle").exists()).toBe(true);
    // Dragged back into a replay: on again, at the saved speed.
    w.vm.dragTo(T0 + 100);
    await settle();
    expect(w.vm.atLive).toBe(false);
    w.vm.seek(T0 + 100);
    await settle();
    expect(speed().text()).toBe("8×");
    expect(w.vm.timeline.rate).toBe(8);
    // Back to live: hidden again.
    now.mockReturnValue(1);
    w.vm.close();
    await settle();
    expect(speed().exists()).toBe(false);
    // A finished one is never at Live.
    await w.setProps({ open: false });
    expect(speed().exists()).toBe(true);
  });

  it("a saved speed it doesn't offer plays in real time", async () => {
    useSettingsStore().replayRate = 3;
    const w = await mountControls(2);
    expect(find(w, "share-replay-speed").text()).toBe("1×");
    expect(w.vm.timeline.rate).toBe(1);
    w.vm.nextSpeed();
    expect(useSettingsStore().replayRate).toBe(2);
  });

  it("finished: released at the end, it stays there", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const now = vi.spyOn(performance, "now").mockReturnValue(0);
    const w = await mountControls(2);
    const slider = w.findComponent({ name: "QSlider" });
    slider.vm.$emit("update:model-value", T0 + 100);
    slider.vm.$emit("update:model-value", T0 + 1000);
    await settle();
    const r: ShareReplay = w.props("replay");
    slider.vm.$emit("change", T0 + 1000);
    expect(r.playing).toBe(false);
    expect(w.vm.pos).toBe(T0 + 1000);
    expect(r.filledAt(r.positionAt(0))).toBe(2);
    expect(w.emitted("ended")).toEqual([[URL_]]);
    now.mockReturnValue(300);
    vi.advanceTimersByTime(300);
    expect(w.vm.pos).toBe(T0 + 1000);
    // Then back to live, still at the end.
    now.mockReturnValue(2_400);
    vi.advanceTimersByTime(300);
    await settle();
    expect(w.props("replay")).toBeNull();
    expect(w.vm.pos).toBe(T0 + 1000);
  });

  it("turns share sounds on and off, off at first", async () => {
    const audio = await import("src/js/share-audio");
    const unlock = vi.spyOn(audio, "unlockShareAudio");
    const stopNotes = vi.spyOn(audio, "stopShareNotes");
    const stopChime = vi.spyOn(audio, "stopChime");
    const { useSettingsStore } = await import("src/stores/settings");
    const settings = useSettingsStore();
    settings.shareSounds = false;
    const w = await mountControls(2);
    const btn = find(w, "share-sound-toggle");
    expect(btn.attributes("aria-pressed")).toBe("false");
    await btn.trigger("click");
    expect(settings.shareSounds).toBe(true);
    expect(find(w, "share-sound-toggle").attributes("aria-pressed")).toBe(
      "true"
    );
    await find(w, "share-sound-toggle").trigger("click");
    expect(settings.shareSounds).toBe(false);
    expect(unlock).toHaveBeenCalledTimes(1);
    // Off cuts short what is still playing.
    expect(stopNotes).toHaveBeenCalledTimes(1);
    expect(stopChime).toHaveBeenCalledTimes(1);
  });

  it("goes back to live when the replay is cleared from outside", async () => {
    vi.spyOn(performance, "now").mockReturnValue(0);
    const w = await mountControls(2);
    w.vm.dragTo(T0 + 100);
    w.vm.seek(T0 + 100);
    await settle();
    expect(w.vm.pos).toBe(T0 + 100);
    await w.setProps({ replay: null });
    await settle();
    expect(w.vm.handed).toBeNull();
    expect(w.vm.pos).toBe(T0 + 1000);
  });

  it("while open: runs to the estimate, up to now, and takes new shares", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    vi.spyOn(performance, "now").mockReturnValue(0);
    vi.spyOn(Date, "now").mockReturnValue(T0 + 5000);
    const w = await mountControls(2, rows, { open: true, etaMs: T0 + 60_000 });
    const t: ShareReplay = w.vm.timeline;
    expect(t.open).toBe(true);
    expect(w.vm.endMs).toBe(T0 + 60_000);
    expect(w.vm.liveMs).toBe(T0 + 5000);
    expect(w.vm.pos).toBe(T0 + 5000);
    // Live: the clock shows the estimated finish; dragging, the playhead.
    const time = (ms: number) =>
      new Date(ms).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
    expect(w.vm.clock).toBe(time(T0 + 60_000));
    w.vm.dragTo(T0 + 500);
    expect(w.vm.clock).toBe(time(T0 + 500));
    w.vm.close();
    w.vm.dragging = false;
    await settle();
    expect(w.vm.clock).toBe(time(T0 + 60_000));
    const slider = w.findComponent({ name: "QSlider" });
    expect(slider.props("max")).toBe(T0 + 60_000);
    expect(slider.props("innerMax")).toBe(T0 + 5000);
    // Live while open: it ticks, as now moves on.
    expect(w.vm.timer).not.toBeNull();
    // A new share recorded: it joins.
    const store = useRedemptionSharesStore();
    vi.mocked(store.sharesOf).mockResolvedValue([
      ...rows,
      { key: URL_, seq: 2, credited_ms: T0 + 4000, filled_tih: 3 },
    ] as any);
    store.records[URL_].held = 3;
    await settle();
    expect(t.shares).toHaveLength(3);
    // A new estimate, then it ends.
    await w.setProps({ etaMs: T0 + 90_000 });
    expect(t.etaMs).toBe(T0 + 90_000);
    // Paused: the finish moves on with now, the playhead stays at now.
    await w.setProps({ etaMs: null, pausedLeftMs: 30_000 });
    expect(t.pausedLeftMs).toBe(30_000);
    expect(w.vm.endMs).toBe(T0 + 35_000);
    expect(w.vm.pos).toBe(T0 + 5000);
    await w.setProps({ etaMs: T0 + 90_000, pausedLeftMs: null });
    await w.setProps({ open: false });
    await settle();
    expect(t.open).toBe(false);
    expect(w.vm.endMs).toBe(T0 + 4000);
    expect(w.vm.timer).toBeNull();
  });

  it("while open: the thumb sits at the share delivered, so a later estimate doesn't pull it back", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    vi.spyOn(performance, "now").mockReturnValue(0);
    const now = vi.spyOn(Date, "now").mockReturnValue(T0 + 5000);
    // 2 of 8 TiH delivered: a quarter of the way.
    const w = await mountControls(2, rows, {
      open: true,
      etaMs: T0 + 20_000,
      amountTih: 8,
    });
    const slider = w.findComponent({ name: "QSlider" });
    const at = () => {
      const min = slider.props("min") as number;
      const max = slider.props("max") as number;
      return (w.vm.pos - min) / (max - min);
    };
    expect(at()).toBeCloseTo(0.25, 6);
    // A rig leaves: the finish moves a minute later. Still a quarter.
    const before = at();
    await w.setProps({ etaMs: T0 + 80_000 });
    await settle();
    expect(at()).toBeGreaterThanOrEqual(before);
    // Time goes by with nothing new delivered: it holds still.
    now.mockReturnValue(T0 + 9000);
    w.vm.refresh();
    await settle();
    expect(at()).toBeCloseTo(0.25, 6);
    // The clock still shows the real estimate.
    expect(w.vm.endMs).toBe(T0 + 80_000);
    // A share lands (4 of 8): half way.
    const store = useRedemptionSharesStore();
    vi.mocked(store.sharesOf).mockResolvedValue([
      ...rows,
      { key: URL_, seq: 2, credited_ms: T0 + 8000, filled_tih: 4 },
    ] as any);
    store.records[URL_].held = 3;
    await settle();
    w.vm.refresh();
    await settle();
    expect(at()).toBeCloseTo(0.5, 6);
    // Dragged back: the slider still reads real times.
    w.vm.dragTo(T0 + 500);
    expect(w.vm.clock).toBe(
      new Date(T0 + 500).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    );
    // Finished: the track ends at the last share again.
    w.vm.close();
    w.vm.dragging = false;
    await w.setProps({ open: false });
    await settle();
    expect(slider.props("max")).toBe(T0 + 8000);
  });

  it("follows the redemption it's for, and stops on unmount", async () => {
    vi.spyOn(performance, "now").mockReturnValue(0);
    const w = await mountControls(2);
    w.vm.dragTo(T0);
    w.vm.seek(T0);
    await settle();
    const r: ShareReplay = w.props("replay");
    expect(r.playing).toBe(true);
    const store = useRedemptionSharesStore();
    store.records[URL_ + "x"] = { ...emptyRecord(URL_ + "x"), held: 0 };
    await w.setProps({ progressUrl: URL_ + "x" });
    await settle();
    expect(r.playing).toBe(false);
    expect(w.props("replay")).toBeNull();
    expect(w.vm.timeline).toBeNull();
    expect(find(w, "share-replay").exists()).toBe(false);
    await w.setProps({ replay: r });
    r.play(performance.now());
    w.unmount();
    wrapper = null;
    expect(r.playing).toBe(false);
  });

  it("hands back live when it goes away (the sheet closed)", async () => {
    vi.spyOn(performance, "now").mockReturnValue(0);
    const emitted: any[] = [];
    const w = await mountControls(2, rows, {
      "onUpdate:replay": (r: any) => emitted.push(r),
    });
    w.vm.dragTo(T0);
    w.vm.seek(T0);
    await settle();
    expect(emitted[0]).toBeInstanceOf(ShareReplay);
    w.unmount();
    wrapper = null;
    expect(emitted[emitted.length - 1]).toBeNull();
  });

  it("drops another redemption's replay it was handed", async () => {
    vi.spyOn(performance, "now").mockReturnValue(0);
    // An earlier redemption's replay, left at its end.
    const other = new ShareReplay([
      { creditedMs: T0 - 9e6, filledTih: 5, flightMs: null },
    ]);
    other.seek(other.endMs, 0);
    other.play(0);
    const w = await mountControls(2, rows, { replay: other });
    expect(w.props("replay")).toBeNull();
    expect(other.playing).toBe(false);
    // This one's timeline drives the clock and the drag.
    expect(w.vm.pos).toBe(T0 + 1000);
    w.vm.dragTo(T0);
    w.vm.seek(T0 + 500);
    await settle();
    const r: ShareReplay = w.props("replay");
    expect(r).toBe(w.vm.timeline);
    expect(r.filledAt(r.positionAt(0))).toBe(1);
  });

  it("shows nothing when no share has a recorded time", async () => {
    const w = await mountControls(1, [
      { key: URL_, seq: 0, credited_ms: null, filled_tih: null },
    ]);
    expect(find(w, "share-replay").exists()).toBe(false);
    // Nothing to do without a timeline.
    w.vm.dragTo(T0);
    w.vm.seek(T0);
    w.vm.close();
    expect(w.props("replay")).toBeNull();
  });

  it("ignores shares loaded for a redemption it has moved off", async () => {
    let done!: (v: any) => void;
    const w = await mountControls(0);
    vi.mocked(useRedemptionSharesStore().sharesOf).mockReturnValue(
      new Promise((res) => (done = res))
    );
    useRedemptionSharesStore().records[URL_].held = 2;
    await settle();
    await w.setProps({ progressUrl: URL_ + "y" });
    done(rows);
    await settle();
    expect(w.vm.timeline).toBeNull();
  });
});
