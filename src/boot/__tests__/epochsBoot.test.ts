import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { nextTick } from "vue";
import { AUTO_CLAIM_MS, useEpochsStore } from "src/stores/epochs";
import { useSettingsStore } from "src/stores/settings";
import bootEpochs, { autoClaimMessage, startAutoClaim } from "../epochs";

const notify = vi.hoisted(() => ({ success: vi.fn() }));
vi.mock("src/js/notify", async (importOriginal) => ({
  ...(await importOriginal<any>()),
  notifySuccess: notify.success,
}));

const MINT = "https://mine.example";

let stop: (() => void) | null = null;
beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
  notify.success.mockClear();
});
afterEach(() => {
  stop?.();
  stop = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("auto-claim while the app is open", () => {
  it("words a claim and a conversion like the buttons do", () => {
    expect(
      autoClaimMessage({
        mint: MINT,
        epoch: 469,
        kind: "claim",
        ehash: { a: 20, b: 4 },
      })
    ).toBe("Claimed 24 ehash for epoch 469");
    expect(
      autoClaimMessage({
        mint: MINT,
        epoch: 469,
        kind: "convert",
        amount: 16,
        to: 470,
      })
    ).toMatch(/^Converted .* to epoch 470$/);
    expect(
      autoClaimMessage({
        mint: MINT,
        epoch: 469,
        kind: "convert",
        amount: 16,
        to: 471,
        current: 470,
      })
    ).toMatch(/^Converted .* to epoch 471 \(epoch 470 is sold out\)$/);
  });

  it("runs at start, every 10 minutes, on foreground, and when turned on", async () => {
    vi.useFakeTimers();
    const spy = vi
      .spyOn(useEpochsStore(), "autoClaimAll")
      .mockResolvedValue([
        { mint: MINT, epoch: 469, kind: "claim", ehash: { a: 3 } },
      ]);
    const settings = useSettingsStore();
    settings.hashuExpiredMode = "later";
    stop = startAutoClaim(undefined, 100);
    expect(spy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(spy).toHaveBeenLastCalledWith(false);
    await Promise.resolve();
    await Promise.resolve();
    expect(notify.success).toHaveBeenCalledWith(
      "Claimed 3 ehash for epoch 469"
    );
    spy.mockClear();
    vi.advanceTimersByTime(AUTO_CLAIM_MS);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockClear();
    document.dispatchEvent(new Event("visibilitychange"));
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockClear();
    settings.hashuExpiredMode = "ehash";
    await nextTick();
    expect(spy).toHaveBeenCalledWith(true);
    spy.mockClear();
    settings.hashuExpiredMode = "later";
    await nextTick();
    expect(spy).not.toHaveBeenCalled();
    // one mine's own choice, set to an automatic one, runs at once too
    settings.setExpiredMode(MINT, "roll");
    await nextTick();
    expect(spy).toHaveBeenCalledWith(true);
    spy.mockClear();
    settings.setExpiredMode(MINT, "later");
    await nextTick();
    expect(spy).not.toHaveBeenCalled();
    settings.hashuExpiredModes = {};
  });

  it("skips the timer while hidden and logs a failed run", async () => {
    vi.useFakeTimers();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const spy = vi
      .spyOn(useEpochsStore(), "autoClaimAll")
      .mockRejectedValue(new Error("boom"));
    const vis = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("hidden");
    stop = startAutoClaim(undefined, 100);
    vi.advanceTimersByTime(100);
    spy.mockClear();
    vi.advanceTimersByTime(AUTO_CLAIM_MS);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(spy).not.toHaveBeenCalled();
    vis.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();
    await Promise.resolve();
    expect(err).toHaveBeenCalled();
  });

  it("starts from the boot file", () => {
    vi.useFakeTimers();
    const spy = vi
      .spyOn(useEpochsStore(), "autoClaimAll")
      .mockResolvedValue([]);
    (bootEpochs as any)({ store: undefined });
    vi.advanceTimersByTime(4000);
    expect(spy).toHaveBeenCalledWith(false);
  });
});
