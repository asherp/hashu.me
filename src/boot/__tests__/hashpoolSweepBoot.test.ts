import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";
import { SWEEP_EVERY_MS, startSweepClaims } from "../hashpool";

beforeEach(() => setActivePinia(createPinia()));

describe("fetching ehash the mines passed on", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("runs shortly after start and every minute while in front", async () => {
    vi.useFakeTimers();
    const spy = vi
      .spyOn(useHashpoolMinerStore(), "claimSwept")
      .mockResolvedValue(0);
    const stop = startSweepClaims(undefined, 10);
    vi.advanceTimersByTime(10);
    expect(spy).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(SWEEP_EVERY_MS);
    expect(spy).toHaveBeenCalledTimes(2);
    let state = "hidden";
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => state,
    });
    vi.advanceTimersByTime(SWEEP_EVERY_MS);
    expect(spy).toHaveBeenCalledTimes(2);
    state = "visible";
    spy.mockRejectedValue(new Error("x"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.advanceTimersByTime(SWEEP_EVERY_MS);
    await Promise.resolve();
    await Promise.resolve();
    expect(err).toHaveBeenCalled();
    stop();
    vi.advanceTimersByTime(SWEEP_EVERY_MS);
    expect(spy).toHaveBeenCalledTimes(3);
  });
});
