import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { nextTick } from "vue";
import { useHashpoolStore } from "src/stores/hashpool";
import { useMintsStore } from "src/stores/mints";
import { ehashTih, setEhashShareScale } from "src/js/hashu";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";
import { useSettingsStore } from "src/stores/settings";
import bootHashpool, {
  AUTO_SYNC_EVERY_MS,
  startAutoSync,
  watchEhashScale,
} from "../hashpool";

const KEY = "02" + "ab".repeat(32);
const OPEN = `hash_${KEY}_1883276439067173`;
const POOL = "https://pool.example";
const day = (share_scale: number | null) => ({
  unit: OPEN,
  number: 20,
  share_scale,
  issued_total: null,
  spent_total: null,
  pot_sats: null,
  paid_msat: null,
  settled_at: null,
});

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
  useMintsStore().mints = [
    {
      url: POOL,
      keys: [],
      keysets: [],
      info: { nuts: { 4: { methods: [{ method: "ehash", unit: OPEN }] } } },
    } as any,
  ];
});
afterEach(() => setEhashShareScale(null));

describe("hashpool boot", () => {
  it("keeps ehash's size in step with the Hashpool mine's open day", async () => {
    const pool = useHashpoolStore();
    pool.byMint = { [POOL]: { epochs: [day(13)], fetchedAt: 1 } } as any;
    const stop = watchEhashScale();
    expect(ehashTih()).toBe(32);
    pool.byMint = { [POOL]: { epochs: [day(null)], fetchedAt: 1 } } as any;
    await nextTick();
    expect(ehashTih()).toBeNull();
    stop();
  });

  it("starts the watch from the boot file", () => {
    vi.useFakeTimers();
    const spy = vi
      .spyOn(useHashpoolMinerStore(), "autoSyncAll")
      .mockResolvedValue(undefined);
    const pool = useHashpoolStore();
    pool.byMint = { [POOL]: { epochs: [day(14)], fetchedAt: 1 } } as any;
    (bootHashpool as any)({ store: undefined });
    expect(ehashTih()).toBe(64);
    vi.advanceTimersByTime(3000);
    expect(spy).toHaveBeenCalledWith(false);
    vi.useRealTimers();
  });
});

describe("auto collect and convert while the app is open", () => {
  let stop: (() => void) | null = null;
  afterEach(() => {
    stop?.();
    stop = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("runs at start, every 10 minutes, on foreground, and when turned on", async () => {
    vi.useFakeTimers();
    const spy = vi
      .spyOn(useHashpoolMinerStore(), "autoSyncAll")
      .mockResolvedValue(undefined);
    const settings = useSettingsStore();
    settings.hashpoolAutoConvert = false;
    stop = startAutoSync(undefined, 100);
    expect(spy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(spy).toHaveBeenLastCalledWith(false);
    spy.mockClear();
    vi.advanceTimersByTime(AUTO_SYNC_EVERY_MS);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockClear();
    document.dispatchEvent(new Event("visibilitychange"));
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockClear();
    settings.hashpoolAutoConvert = true;
    await nextTick();
    expect(spy).toHaveBeenCalledWith(true);
    spy.mockClear();
    settings.hashpoolAutoConvert = false;
    await nextTick();
    expect(spy).not.toHaveBeenCalled();
    // Turning auto collect on runs it too.
    settings.hashpoolAutoCollect = false;
    await nextTick();
    expect(spy).not.toHaveBeenCalled();
    settings.hashpoolAutoCollect = true;
    await nextTick();
    expect(spy).toHaveBeenCalledWith(true);
  });

  it("skips the timer while hidden and logs a failed run", async () => {
    vi.useFakeTimers();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const spy = vi
      .spyOn(useHashpoolMinerStore(), "autoSyncAll")
      .mockRejectedValue(new Error("boom"));
    const vis = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("hidden");
    stop = startAutoSync(undefined, 100);
    vi.advanceTimersByTime(100);
    spy.mockClear();
    vi.advanceTimersByTime(AUTO_SYNC_EVERY_MS);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(spy).not.toHaveBeenCalled();
    vis.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();
    await Promise.resolve();
    expect(err).toHaveBeenCalled();
  });
});
