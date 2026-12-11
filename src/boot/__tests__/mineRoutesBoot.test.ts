import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { nextTick } from "vue";
import { useMintsStore } from "src/stores/mints";
import { useSettingsStore } from "src/stores/settings";
import { RETRY_AFTER_MS, mineRoutes, resetRoutes } from "src/js/mine-routes";
import bootMineRoutes, { watchMineRoutes } from "../mine-routes";

const ONION = `http://${"c".repeat(56)}.onion`;
const MINE = "https://mint.hashu.example";
const PUB = "02" + "aa".repeat(32);
const flush = () => new Promise((r) => setTimeout(r, 0));

function fakeFetch(onionUp = true) {
  return vi.fn(async (url: string) => {
    if (url.startsWith(MINE))
      return { ok: true, json: async () => ({ pubkey: PUB, urls: [ONION] }) };
    if (onionUp && url.startsWith(ONION))
      return { ok: true, json: async () => ({ pubkey: PUB }) };
    throw new TypeError("Failed to fetch");
  }) as any;
}

beforeEach(() => {
  localStorage.clear();
  resetRoutes();
  setActivePinia(createPinia());
});

describe("mine routes boot", () => {
  it("checks mines that list an onion and follows the setting", async () => {
    const mints = useMintsStore();
    mints.mints = [
      { url: MINE, keys: [], keysets: [], info: { urls: [ONION] } },
      { url: "https://plain.example", keys: [], keysets: [], info: {} },
    ] as any;
    const f = fakeFetch();
    const stop = watchMineRoutes(undefined, f, () => 0);
    await flush();
    expect(mineRoutes.routes[MINE]).toBe(ONION);
    expect(f.mock.calls.every((c: any[]) => !c[0].includes("plain"))).toBe(
      true
    );

    const settings = useSettingsStore();
    settings.mineOnionRoutes = false;
    await nextTick();
    expect(mineRoutes.enabled).toBe(false);
    settings.mineOnionRoutes = true;
    await nextTick();
    expect(mineRoutes.enabled).toBe(true);
    stop();
  });

  it("rechecks a failed mine on new info once the wait is over", async () => {
    const mints = useMintsStore();
    mints.mints = [
      { url: MINE, keys: [], keysets: [], info: { urls: [ONION] } },
    ] as any;
    let t = 0;
    const f = fakeFetch(false);
    const stop = watchMineRoutes(undefined, f, () => t);
    await flush();
    expect(mineRoutes.failedAt[MINE]).toBe(0);
    const calls = f.mock.calls.length;
    mints.mints[0].lastInfoUpdated = "a";
    await nextTick();
    await flush();
    expect(f.mock.calls.length).toBe(calls); // still waiting
    t = RETRY_AFTER_MS;
    mints.mints[0].lastInfoUpdated = "b";
    await nextTick();
    await flush();
    expect(f.mock.calls.length).toBeGreaterThan(calls);
    stop();
  });

  it("does nothing while turned off", async () => {
    useSettingsStore().mineOnionRoutes = false;
    useMintsStore().mints = [
      { url: MINE, keys: [], keysets: [], info: { urls: [ONION] } },
    ] as any;
    const f = fakeFetch();
    const stop = watchMineRoutes(undefined, f);
    await flush();
    expect(f).not.toHaveBeenCalled();
    stop();
  });

  it("boots with the default store", () => {
    expect(() => (bootMineRoutes as any)({ store: undefined })).not.toThrow();
  });
});
