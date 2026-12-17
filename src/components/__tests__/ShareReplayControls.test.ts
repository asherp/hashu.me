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

async function mountControls(held: number, stored: any[] = rows) {
  const store = useRedemptionSharesStore();
  store.records[URL_] = { ...emptyRecord(URL_), held };
  vi.spyOn(store, "sharesOf").mockResolvedValue(stored as any);
  const w = await mountApp(ShareReplayControls, {
    props: {
      progressUrl: URL_,
      replay: null,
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
    // Dragging only moves the thumb; the replay seeks on release, so the
    // bar sends every share from A to B.
    const seek = vi.spyOn(r, "seek");
    const slider = w.findComponent({ name: "QSlider" });
    slider.vm.$emit("update:model-value", T0 + 200);
    slider.vm.$emit("update:model-value", T0 + 500);
    slider.vm.$emit("update:model-value", null);
    await settle();
    expect(seek).not.toHaveBeenCalled();
    expect(w.vm.pos).toBe(T0 + 500);
    w.vm.refresh();
    expect(w.vm.pos).toBe(T0 + 500);
    slider.vm.$emit("change", T0 + 500);
    expect(seek).toHaveBeenCalledTimes(1);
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
