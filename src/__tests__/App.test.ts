import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { useHashpoolStore } from "src/stores/hashpool";
import { useMintsStore } from "src/stores/mints";
import { ehashTih, setEhashShareScale } from "src/js/hashu";

const KEY = "02" + "ab".repeat(32);
const OPEN = `hash_${KEY}_1883276439067173`;
const POOL = "https://pool.example";

let App: any;
beforeAll(async () => {
  await bootApp();
  App = (await import("../App.vue")).default;
});
afterEach(() => setEhashShareScale(null));

describe("App", () => {
  it("keeps ehash's size in step with the Hashpool mine's open day", async () => {
    useMintsStore().mints = [
      {
        url: POOL,
        keys: [],
        keysets: [],
        info: { nuts: { 4: { methods: [{ method: "ehash", unit: OPEN }] } } },
      } as any,
    ];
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
    const pool = useHashpoolStore();
    pool.byMint = { [POOL]: { epochs: [day(13)], fetchedAt: 1 } } as any;
    const w = await mountApp(App, {
      global: { stubs: { RouterView: true } },
    });
    await settle();
    expect(ehashTih()).toBe(32);
    pool.byMint = { [POOL]: { epochs: [day(null)], fetchedAt: 1 } } as any;
    await settle();
    expect(ehashTih()).toBeNull();
    w.unmount();
  });
});
