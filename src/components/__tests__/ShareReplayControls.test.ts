import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { VueWrapper } from "@vue/test-utils";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import {
  emptyRecord,
  useRedemptionSharesStore,
} from "src/stores/redemptionShares";
import { ShareReplay } from "src/js/share-replay";
import * as notify from "src/js/notify";

const URL_ = "https://mine.example/checkout/api/redemption/rp";
const T0 = 1_700_000_000_000;

let ShareReplayControls: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  ShareReplayControls = (await import("../ShareReplayControls.vue")).default;
});
afterEach(() => {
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
  const w = await mountApp(ShareReplayControls, {
    props: {
      progressUrl: URL_,
      replay: null,
      ...extra,
      "onUpdate:replay": (r: any) => w.setProps({ replay: r }),
    },
  });
  wrapper = w;
  await settle();
  return w;
}

const find = (w: VueWrapper<any>, id: string) =>
  w.find(`[data-testid="${id}"]`);

describe("ShareReplayControls", () => {
  it("offers Replay only when shares are held", async () => {
    const w = await mountControls(0);
    expect(find(w, "share-replay-start").isVisible()).toBe(false);
    useRedemptionSharesStore().records[URL_].held = 2;
    await settle();
    expect(find(w, "share-replay-start").isVisible()).toBe(true);
  });

  it("starts a real-time replay, pauses, seeks and closes", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const now = vi.spyOn(performance, "now").mockReturnValue(0);
    const w = await mountControls(2);
    await find(w, "share-replay-start").trigger("click");
    await settle();
    const r: ShareReplay = w.props("replay");
    expect(r).toBeInstanceOf(ShareReplay);
    expect(r.shares).toHaveLength(2);
    expect(r.playing).toBe(true);
    expect(find(w, "share-replay-play").attributes("aria-label")).toBe("Pause");
    expect(find(w, "share-replay-time").text()).not.toBe("");
    // The timeline follows the clock while it plays.
    now.mockReturnValue(500);
    vi.advanceTimersByTime(300);
    expect(w.vm.pos).toBe(r.startMs + 500);
    await find(w, "share-replay-play").trigger("click");
    expect(r.playing).toBe(false);
    await settle();
    expect(find(w, "share-replay-play").attributes("aria-label")).toBe("Play");
    // Every drag step seeks as a scrub, so the shares passed go across
    // as the finger moves; the release seeks for good.
    const seek = vi.spyOn(r, "seek");
    const slider = w.findComponent({ name: "QSlider" });
    slider.vm.$emit("update:model-value", T0 + 200);
    slider.vm.$emit("update:model-value", T0 + 500);
    slider.vm.$emit("update:model-value", null);
    await settle();
    expect(seek.mock.calls).toEqual([
      [T0 + 200, 500, true],
      [T0 + 500, 500, true],
    ]);
    expect(r.scrubbing).toBe(true);
    expect(w.vm.pos).toBe(T0 + 500);
    w.vm.refresh();
    expect(w.vm.pos).toBe(T0 + 500);
    slider.vm.$emit("change", T0 + 500);
    expect(seek).toHaveBeenCalledTimes(3);
    expect(r.scrubbing).toBe(false);
    expect(r.positionAt(0)).toBe(T0 + 500);
    expect(w.vm.pos).toBe(T0 + 500);
    w.vm.seek(null);
    expect(w.vm.pos).toBe(T0 + 500);
    await find(w, "share-replay-play").trigger("click");
    expect(r.playing).toBe(true);
    await find(w, "share-replay-close").trigger("click");
    await settle();
    expect(r.playing).toBe(false);
    expect(w.props("replay")).toBeNull();
    expect(find(w, "share-replay-start").exists()).toBe(true);
    // Nothing to do without a replay.
    w.vm.toggle();
    w.vm.close();
  });

  it("a drag pauses playing; the release plays on", async () => {
    vi.spyOn(performance, "now").mockReturnValue(0);
    const w = await mountControls(2);
    w.vm.dragTo(T0); // no replay yet: nothing
    w.vm.seek(T0);
    await find(w, "share-replay-start").trigger("click");
    await settle();
    const r: ShareReplay = w.props("replay");
    expect(r.playing).toBe(true);
    w.vm.dragTo(T0 + 100);
    expect(r.playing).toBe(false);
    w.vm.dragTo(T0 + 300);
    w.vm.seek(T0 + 300);
    expect(r.playing).toBe(true);
    expect(r.positionAt(0)).toBe(T0 + 300);
    w.vm.close();
  });

  it("while open: runs to the estimate, up to now, and takes new shares", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    vi.spyOn(performance, "now").mockReturnValue(0);
    vi.spyOn(Date, "now").mockReturnValue(T0 + 5000);
    const w = await mountControls(2, rows, { open: true, etaMs: T0 + 60_000 });
    await find(w, "share-replay-start").trigger("click");
    await settle();
    const r: ShareReplay = w.props("replay");
    expect(r.open).toBe(true);
    expect(w.vm.endMs).toBe(T0 + 60_000);
    expect(w.vm.liveMs).toBe(T0 + 5000);
    const slider = w.findComponent({ name: "QSlider" });
    expect(slider.props("max")).toBe(T0 + 60_000);
    expect(slider.props("innerMax")).toBe(T0 + 5000);
    // Paused while open: it still ticks, as now moves on.
    r.pause(0);
    await settle();
    expect(w.vm.timer).not.toBeNull();
    // A new share recorded: it joins.
    const store = useRedemptionSharesStore();
    vi.mocked(store.sharesOf).mockResolvedValue([
      ...rows,
      { key: URL_, seq: 2, credited_ms: T0 + 4000, filled_tih: 3 },
    ] as any);
    store.records[URL_].held = 3;
    await settle();
    expect(r.shares).toHaveLength(3);
    // A new estimate, then it ends.
    await w.setProps({ etaMs: T0 + 90_000 });
    expect(r.etaMs).toBe(T0 + 90_000);
    await w.setProps({ open: false });
    await settle();
    expect(r.open).toBe(false);
    expect(w.vm.endMs).toBe(T0 + 4000);
    expect(w.vm.timer).toBeNull();
    // No replay: new shares and estimates do nothing.
    w.vm.close();
    await settle();
    store.records[URL_].held = 4;
    await w.setProps({ etaMs: T0 + 1 });
    await settle();
    await w.vm.addNew();
  });

  it("stops the replay when it moves to another redemption or unmounts", async () => {
    const w = await mountControls(2);
    await find(w, "share-replay-start").trigger("click");
    await settle();
    const r: ShareReplay = w.props("replay");
    await w.setProps({ progressUrl: URL_ + "x" });
    await settle();
    expect(r.playing).toBe(false);
    expect(w.props("replay")).toBeNull();
    await w.setProps({ replay: r });
    r.play(performance.now());
    w.unmount();
    wrapper = null;
    expect(r.playing).toBe(false);
  });

  it("says so when no share has a recorded time", async () => {
    const warn = vi
      .spyOn(notify, "notifyWarning")
      .mockImplementation(() => undefined as any);
    const w = await mountControls(1, [
      { key: URL_, seq: 0, credited_ms: null, filled_tih: null },
    ]);
    await find(w, "share-replay-start").trigger("click");
    await settle();
    expect(warn).toHaveBeenCalledWith("No share times recorded");
    expect(w.props("replay")).toBeNull();
  });
});
