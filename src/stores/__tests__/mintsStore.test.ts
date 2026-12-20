import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMintsStore, MintClass } from "src/stores/mints";
import { useProofsStore } from "src/stores/proofs";
import { useSettingsStore } from "src/stores/settings";
import { useNostrMintBackupStore } from "src/stores/nostrMintBackup";

const notes = vi.hoisted(() => ({
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
}));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));
vi.mock("../js/notify", async (orig) => ({ ...(await orig<any>()), ...notes }));

const URL_A = "https://a.example";
const URL_B = "https://b.example";
const PK = "02" + "33".repeat(32);

// A fake mine's HTTP API, per base URL.
type Fake = { info: any; keysets: any[]; fail?: boolean };
let mines: Record<string, Fake>;
const keysFor = (ks: any) => ({
  id: ks.id,
  unit: ks.unit,
  keys: { 1: PK, 2: PK },
});
function fakeFetch() {
  return vi.fn(async (input: any) => {
    const u = new URL(String(input));
    const base = `${u.protocol}//${u.host}`;
    const m = mines[base];
    const json = (body: any) => ({
      ok: true,
      status: 200,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => body,
      text: async () => JSON.stringify(body),
    });
    if (!m || m.fail) throw new Error("connection refused");
    if (u.pathname === "/v1/info") return json(m.info);
    if (u.pathname === "/v1/keysets") return json({ keysets: m.keysets });
    if (u.pathname === "/v1/keys")
      return json({ keysets: m.keysets.map(keysFor) });
    const id = u.pathname.split("/").pop();
    return json({ keysets: m.keysets.filter((k) => k.id === id).map(keysFor) });
  });
}

beforeEach(() => {
  localStorage.clear();
  Object.values(notes).forEach((f) => f.mockReset());
  mines = {
    [URL_A]: {
      info: {
        name: "A",
        motd: "hello",
        nuts: {
          4: {
            methods: [
              { method: "bolt11", unit: "sat" },
              { method: "bolt11", unit: "usd" },
            ],
          },
        },
      },
      keysets: [
        { id: "00aaaaaaaaaaaaaa", unit: "sat", active: true, input_fee_ppk: 0 },
        { id: "00aaaaaaaaaaaaab", unit: "usd", active: true, input_fee_ppk: 0 },
      ],
    },
    [URL_B]: {
      info: { name: "B", nuts: {} },
      keysets: [
        { id: "00bbbbbbbbbbbbbb", unit: "tih", active: true, input_fee_ppk: 0 },
      ],
    },
  };
  vi.stubGlobal("fetch", fakeFetch());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("mints store: adding and activating", () => {
  it("adds a mine by bare host, fetches info, keysets and keys, and activates it", async () => {
    const s = useMintsStore();
    const added = await s.addMint(
      { url: " a.example/ ", nickname: "Alpha" },
      true
    );
    expect(added.url).toBe(URL_A);
    const m = s.mints[0];
    expect(m.info?.name).toBe("A");
    expect(m.keysets.map((k) => k.unit)).toEqual(["sat", "usd"]);
    expect(m.keys.map((k) => k.id).sort()).toEqual(
      m.keysets.map((k) => k.id).sort()
    );
    expect(m.lastKeysetsUpdated).toBeTruthy();
    expect(s.activeMintUrl).toBe(URL_A);
    expect(s.activeUnit).toBe("sat"); // sats first at a plain Cashu mine
    expect(s.addMintBlocking).toBe(false);
    expect(notes.notifySuccess).toHaveBeenCalled();
    // Adding it again changes nothing.
    await s.addMint({ url: URL_A }, true);
    expect(s.mints).toHaveLength(1);
  });

  it("opens a Hashu mine on hashes and switches units it supports", async () => {
    const s = useMintsStore();
    await s.addMint({ url: URL_A });
    await s.addMint({ url: URL_B });
    expect(s.activeMintUrl).toBe(URL_B);
    expect(s.activeUnit).toBe("tih");
    await s.activateMintUrl(URL_A, false, false, "usd");
    expect(s.activeUnit).toBe("usd");
    await s.activateUnit("eur");
    expect(notes.notifyError).toHaveBeenCalled();
    await s.activateUnit("usd"); // already active
    expect(s.toggleUnit()).toBe("sat");
    expect(s.toggleUnit()).toBe("usd");
    await s.activateMintUrl("https://missing.example");
    expect(notes.notifyError).toHaveBeenCalledTimes(2);
    expect(s.selectMintUrl("https://missing.example")).toBe(false);
    expect(s.selectMintUrl(URL_B, "tih")).toBe(true);
    expect(s.activeUnit).toBe("tih");
    expect(s.selectMintUrl(URL_A)).toBe(true);
  });

  it("removes a mine that fails to activate and flags it", async () => {
    const s = useMintsStore();
    mines[URL_A].fail = true;
    await expect(s.addMint({ url: URL_A })).rejects.toThrow();
    expect(s.mints).toHaveLength(0);
    expect(notes.notifyError).toHaveBeenCalled();
    // An existing mine that goes offline is marked errored.
    mines[URL_A].fail = false;
    await s.addMint({ url: URL_A });
    mines[URL_A].fail = true;
    await expect(s.activateMint(s.mints[0], false, true)).rejects.toThrow();
    expect(s.mints[0].errored).toBe(true);
  });

  it("rejects a mine whose keyset ids collide with another mine's", async () => {
    const s = useMintsStore();
    await s.addMint({ url: URL_A });
    mines[URL_B].keysets = [{ ...mines[URL_A].keysets[0] }];
    await expect(s.addMint({ url: URL_B })).rejects.toThrow();
    expect(s.mints.map((m) => m.url)).toEqual([URL_A]);
    // Base64 ids are compared by value too.
    await expect(
      s.checkForMintKeysetIdCollisions(
        { url: "x", keys: [], keysets: [] } as any,
        [{ id: "yjzQhxghPdrr", unit: "sat", active: true } as any]
      )
    ).resolves.toBe(true);
  });

  it("merges updated keysets and notices a changed message of the day", async () => {
    const s = useMintsStore();
    await s.addMint({ url: URL_A });
    mines[URL_A].keysets[0].active = false;
    mines[URL_A].keysets.push({
      id: "00aaaaaaaaaaaaac",
      unit: "sat",
      active: true,
      input_fee_ppk: 0,
    });
    const updated = await s.updateMintInfoAndKeys(s.mints[0]);
    expect(updated.keysets).toHaveLength(3);
    expect(updated.keysets[0].active).toBe(false);
    expect(updated.keys).toHaveLength(3);
    expect(
      s.checkMintInfoMotdChanged({ motd: "hello" } as any, s.mints[0])
    ).toBe(false);
    expect(s.checkMintInfoMotdChanged({ motd: "new" } as any, s.mints[0])).toBe(
      true
    );
    expect(
      s.checkMintInfoMotdChanged({ motd: "x" } as any, { url: "other" } as any)
    ).toBe(false);
    s.mints[0].motdDismissed = true;
    s.triggerMintInfoMotdChanged({ motd: "new" } as any, s.mints[0], false);
    expect(s.mints[0].motdDismissed).toBe(false);
    s.triggerMintInfoMotdChanged({ motd: "hello" } as any, s.mints[0]); // unchanged: stays
  });

  it("moves to another mine when the active one is removed, and backs up", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const backup = useNostrMintBackupStore();
    useSettingsStore().nostrMintBackupEnabled = true;
    backup.backupMintsToNostr = vi.fn(async () => undefined) as any;
    const s = useMintsStore();
    await s.addMint({ url: URL_A });
    await s.addMint({ url: URL_B });
    await s.removeMint(URL_B);
    expect(s.activeMintUrl).toBe(URL_A);
    await vi.advanceTimersByTimeAsync(1000);
    expect(backup.backupMintsToNostr).toHaveBeenCalled();
    await s.removeMint(URL_A);
    expect(s.activeMintUrl).toBe("");
  });
});

describe("mints store: Hashpool's mint by default", () => {
  const HP = "https://mint.hashpool.dev";
  beforeEach(() => {
    mines[HP] = {
      info: { name: "Hashpool", nuts: {} },
      keysets: [
        {
          id: "00cccccccccccccc",
          unit: "msat",
          active: true,
          input_fee_ppk: 0,
        },
      ],
    };
  });

  it("adds it once, without making it the active mint", async () => {
    const s = useMintsStore();
    s.hashpoolDefaultAdded = false;
    await s.addMint({ url: URL_B });
    // Onboarding and the wallet page asking at once share one try.
    const [a, b] = await Promise.all([
      s.addDefaultPoolMint(),
      s.addDefaultPoolMint(),
    ]);
    expect([a, b]).toEqual([true, true]);
    expect(s.mints.map((m) => m.url)).toEqual([URL_B, HP]);
    expect(s.mints[1].info?.name).toBe("Hashpool");
    expect(s.mints[1].keys).toHaveLength(1);
    expect(s.activeMintUrl).toBe(URL_B);
    expect(s.hashpoolDefaultAdded).toBe(true);
    // Removed by the user: it stays removed.
    await s.removeMint(HP);
    expect(await s.addDefaultPoolMint()).toBe(false);
    expect(s.mints.map((m) => m.url)).toEqual([URL_B]);
  });

  it("leaves it out while unreachable and tries again next time", async () => {
    const s = useMintsStore();
    s.hashpoolDefaultAdded = false;
    mines[HP].fail = true;
    expect(await s.addDefaultPoolMint()).toBe(false);
    expect(s.mints).toHaveLength(0);
    expect(s.hashpoolDefaultAdded).toBe(false);
    mines[HP].fail = false;
    // It is offered as the main pool (kept only if none is set).
    const { useHashpoolMinerStore } = await import("src/stores/hashpoolMiner");
    const main = vi
      .spyOn(useHashpoolMinerStore(), "useAsMainPool")
      .mockRejectedValueOnce(new Error("no seed"))
      .mockResolvedValueOnce(true);
    expect(await s.addDefaultPoolMint()).toBe(true);
    expect(s.mints.map((m) => m.url)).toEqual([HP]);
    expect(main).toHaveBeenCalledWith(HP);
    // A failed try still keeps the mint.
    s.hashpoolDefaultAdded = false;
    s.mints = [];
    expect(await s.addDefaultPoolMint()).toBe(true);
    expect(main).toHaveBeenCalledTimes(2);
  });

  it("counts a wallet that already has it as done", async () => {
    const s = useMintsStore();
    s.hashpoolDefaultAdded = false;
    await s.addMint({ url: HP });
    expect(await s.addDefaultPoolMint()).toBe(false);
    expect(s.mints).toHaveLength(1);
    expect(s.hashpoolDefaultAdded).toBe(true);
  });
});

describe("mints store: balances and helpers", () => {
  function seed() {
    const s = useMintsStore();
    s.mints = [
      {
        url: URL_A,
        keys: [{ id: "k1", unit: "sat", keys: {} }],
        keysets: [
          { id: "k1", unit: "sat", active: true },
          { id: "k2", unit: "usd", active: false },
        ],
        info: {
          version: "Nutshell/0.17.0",
          nuts: { 15: { methods: [{ method: "bolt11", unit: "sat" }] } },
        },
      },
      {
        url: URL_B,
        keys: [],
        keysets: [{ id: "t1", unit: "tih", active: true }],
        info: { version: "Nutshell/0.16.0", nuts: {} },
      },
      { url: "https://c.example", keys: [], keysets: [], info: { nuts: {} } },
    ] as any;
    useProofsStore().proofs = [
      { id: "k1", amount: 8, secret: "a", C: "c", reserved: false },
      { id: "k1", amount: 2, secret: "b", C: "c", reserved: true },
      { id: "k2", amount: 100, secret: "d", C: "c", reserved: false },
      { id: "t1", amount: 1024, secret: "e", C: "c", reserved: false },
    ] as any;
    s.activeMintUrl = URL_A;
    s.activeUnit = "sat";
    return s;
  }

  it("sums spendable balances per unit and mine", () => {
    const s = seed();
    expect(s.totalUnitBalance).toBe(8);
    expect(s.totalTihBalance).toBe(1024);
    expect(s.activeKeysets.map((k) => k.id)).toEqual(["k1"]);
    expect(s.activeKeys.map((k) => k.id)).toEqual(["k1"]);
    expect((s.activeInfo as any).version).toBe("Nutshell/0.17.0");
    expect(s.allMintKeysets).toHaveLength(3);
    const a = new MintClass(s.mints[0]);
    expect(a.allBalances).toEqual({ sat: 8, usd: 100 }); // inactive usd kept: it holds funds
    expect(a.keysets.map((k) => k.id)).toEqual(["k1"]);
    expect(a.proofs).toHaveLength(3);
    expect(s.mintUnitProofs(s.mints[0], "sat")).toHaveLength(1);
    expect(s.mintUnitKeysets(s.mints[0], "usd")).toHaveLength(1);
    expect(s.multiMints.map((m) => m.url)).toEqual([URL_A]);
    s.activeMintUrl = "https://none";
    expect(s.activeKeysets).toEqual([]);
    expect(s.activeKeys).toEqual([]);
    expect(s.activeInfo).toEqual({});
  });

  it("labels units the way the settings ask", () => {
    const s = seed();
    const settings = useSettingsStore();
    const label = (u: string) => {
      s.activeUnit = u;
      return s.activeUnitLabel;
    };
    settings.moneyUnit = "bip177" as any;
    expect(label("sat")).toBe("₿");
    settings.moneyUnit = "sats" as any;
    expect(label("sat")).toBe("SAT");
    expect(label("usd")).toBe("USD");
    expect(label("eur")).toBe("EUR");
    expect(label("msat")).toBe("mSAT");
    expect(label("tih")).toBeTruthy();
    expect(label("btc")).toBe("btc");
    s.activeUnit = "usd";
    expect(s.activeUnitCurrencyMultiplyer).toBe(100);
    s.activeUnit = "eur";
    expect(s.activeUnitCurrencyMultiplyer).toBe(100);
    s.activeUnit = "sat";
    expect(s.activeUnitCurrencyMultiplyer).toBe(1);
  });

  it("finds keys, falls back to the first mine, and checks mint errors", async () => {
    const s = seed();
    expect((await s.getKeysForKeyset("k1")).id).toBe("k1");
    await expect(s.getKeysForKeyset("zz")).rejects.toThrow("Keys not found");
    s.activateMintUrl = vi.fn() as any;
    s.activeMintUrl = "https://gone";
    await expect(s.getKeysForKeyset("k1")).rejects.toThrow("Mine not found");
    expect(s.activeMint().mint.url).toBe(URL_A);
    expect(s.activateMintUrl).toHaveBeenCalledWith(URL_A, false, true);
    s.mints = [];
    expect(() => s.activeMint()).toThrow("No active mine");
    expect(() => s.assertMintError({ error: "boom" })).toThrow(
      "Mint error: boom"
    );
    expect(notes.notifyError).toHaveBeenCalled();
    s.assertMintError({});
  });

  it("updates mine records and multinut selection", () => {
    const s = seed();
    s.updateMint(s.mints[1], { ...s.mints[1], nickname: "Bee" } as any);
    expect(s.mints[1].nickname).toBe("Bee");
    s.updateMintMultinutSelection(URL_A, true);
    expect(s.mints[0].multinutSelected).toBe(true);
    s.updateMintMultinutSelection("https://none", true);
  });
});
