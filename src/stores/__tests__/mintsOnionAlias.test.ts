import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetMoveChecks, useMintsStore } from "src/stores/mints";
import { PENDING_MINT_MOVES_KEY, verifyOnionAlias } from "src/js/mint-move";
import { nativeFetch } from "src/js/mine-routes";
import { checkSavedMines, noticeApplied } from "src/boot/mint-move";

const notes = vi.hoisted(() => ({
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
}));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));

// A mine reached by its .onion: tokens name the clearnet address.
const MINE = "https://mine.example";
const ONION = `http://${"a".repeat(56)}.onion`;
const OTHER_ONION = `http://${"b".repeat(56)}.onion`;
const PK = "02" + "ab".repeat(32);
const info = (urls: string[], pubkey = PK) => ({ pubkey, urls, nuts: {} });
const ks = (ids: string[]) => ({
  keysets: ids.map((id) => ({ id, unit: "tih", active: true })),
});

let infos: Record<string, any>;
let keysets: Record<string, any>;
function fakeFetch() {
  return vi.fn(async (input: any) => {
    const u = new URL(String(input));
    const base = `${u.protocol}//${u.host}`;
    const body =
      u.pathname === "/v1/info"
        ? infos[base]
        : u.pathname === "/v1/keysets"
        ? keysets[base]
        : undefined;
    if (body === undefined) throw new Error(`unreachable ${base}`);
    return { ok: true, status: 200, json: async () => body } as any;
  }) as unknown as typeof fetch;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  forgetMoveChecks();
  notes.notifySuccess.mockReset();
  infos = {
    [ONION]: info([MINE, ONION]),
    [MINE]: info([MINE, ONION]),
  };
  keysets = { [ONION]: ks(["00aa"]), [MINE]: ks(["00aa"]) };
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete (globalThis as any).__hashuNativeFetch;
});

describe("verifyOnionAlias", () => {
  it("finds the clearnet address both hosts agree on", async () => {
    expect(await verifyOnionAlias(`${ONION}/`, fakeFetch())).toBe(MINE);
  });

  it("accepts the onion saved as https", async () => {
    expect(
      await verifyOnionAlias(ONION.replace("http:", "https:"), (async (
        u: any
      ) =>
        (fakeFetch() as any)(
          String(u).replace("https://a", "http://a")
        )) as any)
    ).toBe(MINE);
  });

  it("refuses clearnet addresses that don't vouch for the onion", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    // Not an onion, or an onion listing no clearnet address.
    expect(await verifyOnionAlias(MINE, fakeFetch())).toBeNull();
    infos[ONION] = info([ONION]);
    expect(await verifyOnionAlias(ONION, fakeFetch())).toBeNull();
    // Clearnet doesn't list this onion.
    infos[ONION] = info([MINE, ONION]);
    infos[MINE] = info([MINE, OTHER_ONION]);
    expect(await verifyOnionAlias(ONION, fakeFetch())).toBeNull();
    // Another mine key.
    infos[MINE] = info([MINE, ONION], "03" + "cd".repeat(32));
    expect(await verifyOnionAlias(ONION, fakeFetch())).toBeNull();
    // Other keysets, or none.
    infos[MINE] = info([MINE, ONION]);
    keysets[MINE] = ks(["00bb"]);
    expect(await verifyOnionAlias(ONION, fakeFetch())).toBeNull();
    keysets[MINE] = keysets[ONION] = ks([]);
    expect(await verifyOnionAlias(ONION, fakeFetch())).toBeNull();
    // Clearnet down.
    delete infos[MINE];
    expect(await verifyOnionAlias(ONION, fakeFetch())).toBeNull();
    warn.mockRestore();
  });

  it("checks clearnet with the browser's own fetch, not the onion route", async () => {
    const native = fakeFetch();
    const routed = vi.fn(async () => {
      throw new Error("routed");
    }) as unknown as typeof fetch;
    (globalThis as any).__hashuNativeFetch = native;
    vi.stubGlobal("fetch", routed);
    expect(nativeFetch()).toBe(native);
    expect(await verifyOnionAlias(ONION)).toBe(MINE);
    expect(routed).not.toHaveBeenCalled();
  });
});

describe("a mine saved by its onion", () => {
  it("is added under its clearnet address", async () => {
    vi.stubGlobal("fetch", fakeFetch());
    const s = useMintsStore();
    const activate = vi.spyOn(s, "activateMint").mockResolvedValue(undefined);
    const added = await s.addMint({ url: `${ONION}/` });
    expect(added.url).toBe(MINE);
    expect(s.mints.map((m) => m.url)).toEqual([MINE]);
    expect(activate).toHaveBeenCalled();
  });

  it("keeps the onion when no clearnet address checks out", async () => {
    vi.stubGlobal("fetch", fakeFetch());
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    infos[MINE] = info([MINE]);
    const s = useMintsStore();
    vi.spyOn(s, "activateMint").mockResolvedValue(undefined);
    expect((await s.addMint({ url: ONION })).url).toBe(ONION);
    warn.mockRestore();
  });

  it("is queued to move to its clearnet address, quietly, once", async () => {
    const s = useMintsStore();
    const f = fakeFetch();
    expect(await s.checkMintMove(ONION, undefined, infos[ONION], f)).toBe(MINE);
    expect(JSON.parse(localStorage.getItem(PENDING_MINT_MOVES_KEY)!)).toEqual([
      { from: ONION, to: MINE },
    ]);
    // A second ask shares the first check: still one move, no new fetches.
    const calls = (f as any).mock.calls.length;
    expect(await s.checkMintMove(ONION, undefined, infos[ONION], f)).toBe(MINE);
    expect((f as any).mock.calls.length).toBe(calls);
    expect(
      JSON.parse(localStorage.getItem(PENDING_MINT_MOVES_KEY)!)
    ).toHaveLength(1);
    expect(notes.notifySuccess).not.toHaveBeenCalled();
  });

  it("is moved at start even when the info refresh began the check", async () => {
    const s = useMintsStore();
    s.mints = [{ url: ONION, keys: [], keysets: [] }] as any;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const base = fakeFetch();
    const slow = vi.fn(async (u: any) => {
      await gate;
      return (base as any)(u);
    }) as unknown as typeof fetch;
    const first = s.checkMintMove(ONION, undefined, infos[ONION], slow);
    const reload = vi.fn();
    const startup = checkSavedMines(undefined, fakeFetch(), reload);
    release();
    expect(await first).toBe(MINE);
    expect(await startup).toEqual([{ from: ONION, to: MINE }]);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("is checked at start and moved by a reload", async () => {
    const s = useMintsStore();
    s.mints = [{ url: ONION, keys: [], keysets: [] }] as any;
    const reload = vi.fn();
    expect(await checkSavedMines(undefined, fakeFetch(), reload)).toEqual([
      { from: ONION, to: MINE },
    ]);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("says nothing about the move, even when it waits for the next start", async () => {
    const s = useMintsStore();
    s.mints = [{ url: ONION, keys: [], keysets: [] }] as any;
    const { useUiStore } = await import("src/stores/ui");
    useUiStore().globalMutexLock = true;
    await checkSavedMines(undefined, fakeFetch(), vi.fn(), 0);
    useUiStore().globalMutexLock = false;
    noticeApplied([{ from: ONION, to: MINE }]);
    expect(notes.notifySuccess).not.toHaveBeenCalled();
  });
});

describe("receiving a token whose mine is saved by its onion", () => {
  it("moves the onion mine, reloads and reopens the token", async () => {
    const { page, RECEIVE_AFTER_MOVE_KEY } = await import("src/js/mint-move");
    const { useReceiveTokensStore } = await import(
      "src/stores/receiveTokensStore"
    );
    const { reopenReceive } = await import("src/boot/mint-move");
    vi.stubGlobal("fetch", fakeFetch());
    const s = useMintsStore();
    s.mints = [
      { url: ONION, keys: [], keysets: [], info: infos[ONION] },
    ] as any;
    const reload = vi.spyOn(page, "reload").mockImplementation(() => {});
    const r = useReceiveTokensStore();
    // The reload takes over, so the call never settles.
    void r.addMintOfToken(MINE, "cashuBtoken");
    await vi.waitFor(() => expect(reload).toHaveBeenCalled());
    expect(s.mints.map((m) => m.url)).toEqual([ONION]);
    expect(JSON.parse(localStorage.getItem(PENDING_MINT_MOVES_KEY)!)).toEqual([
      { from: ONION, to: MINE },
    ]);
    expect(sessionStorage.getItem(RECEIVE_AFTER_MOVE_KEY)).toBe("cashuBtoken");
    expect(reopenReceive()).toBe(true);
    expect(r.receiveData.tokensBase64).toBe("cashuBtoken");
    expect(r.showReceiveTokens).toBe(true);
    expect(reopenReceive()).toBe(false);
    reload.mockRestore();
  });

  it("adds the mine as usual when no onion mine is its twin", async () => {
    vi.stubGlobal("fetch", fakeFetch());
    const s = useMintsStore();
    const activate = vi.spyOn(s, "activateMint").mockResolvedValue(undefined);
    const { useReceiveTokensStore } = await import(
      "src/stores/receiveTokensStore"
    );
    await useReceiveTokensStore().addMintOfToken(MINE, "t");
    expect(s.mints.map((m) => m.url)).toEqual([MINE]);
    activate.mockRejectedValueOnce(new Error("down"));
    await expect(
      useReceiveTokensStore().addMintOfToken("https://other.example", "t")
    ).rejects.toThrow("down");
  });
});
