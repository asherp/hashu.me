import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { nextTick } from "vue";
import { useHashpoolStore } from "src/stores/hashpool";
import { useMintsStore } from "src/stores/mints";
import { ehashTih, setEhashShareScale } from "src/js/hashu";
import bootHashpool, { watchEhashScale } from "../hashpool";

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
    const pool = useHashpoolStore();
    pool.byMint = { [POOL]: { epochs: [day(14)], fetchedAt: 1 } } as any;
    (bootHashpool as any)({ store: undefined });
    expect(ehashTih()).toBe(64);
  });
});
