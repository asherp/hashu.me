import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  nip19,
} from "nostr-tools";
import { forgetMoveChecks, useMintsStore } from "src/stores/mints";
import { useUiStore } from "src/stores/ui";
import token from "src/js/token";
import { MINT_MOVES_KEY, PENDING_MINT_MOVES_KEY } from "src/js/mint-move";
import bootMintMove, {
  MOVE_RELOADED_KEY,
  checkSavedMines,
} from "src/boot/mint-move";

const notes = vi.hoisted(() => ({
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
}));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));

const OLD = "https://mint.example";
const NEW = "https://mine.example";
const MINT_PK = "02" + "ab".repeat(32);
const sk = generateSecretKey();
const npub = nip19.npubEncode(getPublicKey(sk));
const info = (urls: string[]) => ({
  name: "Hashu",
  pubkey: MINT_PK,
  urls,
  contact: [{ method: "nostr", info: npub }],
  nuts: {},
});
const listing = finalizeEvent(
  {
    kind: 38172,
    created_at: 1_800_000_000,
    tags: [
      ["d", MINT_PK],
      ["u", NEW],
      ["u", OLD],
    ],
    content: "{}",
  },
  sk
);
const keysets = {
  keysets: [{ id: "00aa", unit: "tih", active: true, input_fee_ppk: 0 }],
};

let infos: Record<string, any>;
function fakeFetch() {
  return vi.fn(async (input: any) => {
    const u = new URL(String(input));
    const base = `${u.protocol}//${u.host}`;
    const body =
      u.pathname === "/v1/info"
        ? infos[base]
        : u.pathname === "/v1/keysets"
        ? keysets
        : u.pathname === "/v1/hashu/reliability"
        ? { announcement: { event: listing } }
        : undefined;
    return {
      ok: body !== undefined,
      status: body !== undefined ? 200 : 404,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => body,
      text: async () => JSON.stringify(body),
    } as any;
  }) as unknown as typeof fetch;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  forgetMoveChecks();
  notes.notifySuccess.mockReset();
  infos = { [OLD]: info([NEW, OLD]), [NEW]: info([NEW, OLD]) };
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("a saved mine that moved", () => {
  it("is queued once, with a notice, when the mine lists a new address first", async () => {
    const s = useMintsStore();
    const before = info([OLD]);
    const f = fakeFetch();
    expect(await s.checkMintMove(OLD, before, infos[OLD], f)).toBe(NEW);
    expect(JSON.parse(localStorage.getItem(PENDING_MINT_MOVES_KEY)!)).toEqual([
      { from: OLD, to: NEW },
    ]);
    expect(notes.notifySuccess).toHaveBeenCalledTimes(1);
    expect(String(notes.notifySuccess.mock.calls[0][0])).toContain(
      "mine.example"
    );
    // Once per session.
    expect(await s.checkMintMove(OLD, before, infos[OLD], f)).toBeNull();
  });

  it("is left alone with no saved info, no new address, or a failed check", async () => {
    const s = useMintsStore();
    const f = fakeFetch();
    expect(await s.checkMintMove(OLD, undefined, infos[OLD], f)).toBeNull();
    expect(
      await s.checkMintMove(NEW, info([NEW]), info([NEW, OLD]), f)
    ).toBeNull();
    infos[NEW] = info([NEW]);
    expect(await s.checkMintMove(OLD, info([OLD]), infos[OLD], f)).toBeNull();
    expect(localStorage.getItem(PENDING_MINT_MOVES_KEY)).toBeNull();
    expect(notes.notifySuccess).not.toHaveBeenCalled();
  });

  it("is checked when the wallet refreshes the mine's info", async () => {
    vi.stubGlobal("fetch", fakeFetch());
    const s = useMintsStore();
    s.mints = [{ url: OLD, keys: [], keysets: [], info: info([OLD]) }] as any;
    const spy = vi.spyOn(s, "checkMintMove").mockResolvedValue(null);
    await s.fetchMintInfo(s.mints[0]);
    expect(spy).toHaveBeenCalledWith(OLD, info([OLD]), infos[OLD]);
    expect(s.mints[0].info?.urls).toEqual([NEW, OLD]);
  });

  it("moves at start, and tokens naming the old address go to the new one", async () => {
    localStorage.setItem("cashu.activeMintUrl", OLD);
    localStorage.setItem(
      PENDING_MINT_MOVES_KEY,
      JSON.stringify([{ from: OLD, to: NEW }])
    );
    // No IndexedDB here: the history part warns, storage still moves.
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await (bootMintMove as any)({});
    log.mockRestore();
    warn.mockRestore();
    expect(localStorage.getItem("cashu.activeMintUrl")).toBe(NEW);
    expect(JSON.parse(localStorage.getItem(MINT_MOVES_KEY)!)).toEqual({
      [OLD]: NEW,
    });
    expect(token.getMint({ mint: `${OLD}/`, proofs: [{}] } as any)).toBe(NEW);
    expect(
      token.getMint({ mint: "https://x.example", proofs: [{}] } as any)
    ).toBe("https://x.example");
  });

  it("starts anyway when the move can't be applied", async () => {
    localStorage.setItem(
      PENDING_MINT_MOVES_KEY,
      JSON.stringify([{ from: OLD, to: NEW }])
    );
    const removeItem = localStorage.removeItem;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    (localStorage as any).removeItem = () => {
      throw new Error("storage gone");
    };
    try {
      await (bootMintMove as any)({});
    } finally {
      (localStorage as any).removeItem = removeItem;
    }
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("checking saved mines at start", () => {
  const saved = () =>
    [
      { url: OLD, keys: [], keysets: [], info: info([OLD]) },
      // No Nostr key to check a move against: not asked.
      {
        url: "https://plain.example",
        keys: [],
        keysets: [],
        info: { nuts: {} },
      },
      { url: "https://new.example", keys: [], keysets: [] },
    ] as any;

  it("reloads once to apply a move it checked", async () => {
    const s = useMintsStore();
    s.mints = saved();
    const f = fakeFetch();
    const reload = vi.fn();
    expect(await checkSavedMines(undefined, f, reload)).toEqual([
      { from: OLD, to: NEW },
    ]);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(MOVE_RELOADED_KEY)).toBe("1");
    expect(JSON.parse(localStorage.getItem(PENDING_MINT_MOVES_KEY)!)).toEqual([
      { from: OLD, to: NEW },
    ]);
    // Only mines with a Nostr key were asked.
    const asked = (f as any).mock.calls.map((c: any) => String(c[0]));
    expect(
      asked.some((u: string) => u.startsWith("https://plain.example"))
    ).toBe(false);
    // No toast: the reload applies it and says so.
    expect(notes.notifySuccess).not.toHaveBeenCalled();
  });

  it("reloads once the wallet lets go of its lock", async () => {
    const s = useMintsStore();
    s.mints = saved();
    const reload = vi.fn();
    const ui = useUiStore();
    ui.globalMutexLock = true;
    setTimeout(() => (ui.globalMutexLock = false), 30);
    expect(
      await checkSavedMines(undefined, fakeFetch(), reload, 5000)
    ).toHaveLength(1);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("waits for the next start while the wallet stays busy, or after one reload", async () => {
    const s = useMintsStore();
    s.mints = saved();
    const reload = vi.fn();
    useUiStore().globalMutexLock = true;
    expect(
      await checkSavedMines(undefined, fakeFetch(), reload, 0)
    ).toHaveLength(1);
    expect(reload).not.toHaveBeenCalled();
    expect(String(notes.notifySuccess.mock.calls[0][0])).toContain("next time");
    useUiStore().globalMutexLock = false;
    forgetMoveChecks();
    sessionStorage.setItem(MOVE_RELOADED_KEY, "1");
    expect(await checkSavedMines(undefined, fakeFetch(), reload)).toHaveLength(
      1
    );
    expect(reload).not.toHaveBeenCalled();
  });

  it("also applies a move the wallet's own info refresh checked first", async () => {
    const s = useMintsStore();
    s.mints = saved();
    await s.checkMintMove(OLD, info([OLD]), infos[OLD], fakeFetch());
    const reload = vi.fn();
    expect(await checkSavedMines(undefined, fakeFetch(), reload)).toEqual([
      { from: OLD, to: NEW },
    ]);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("skips a mine that doesn't answer, and finds nothing when none moved", async () => {
    const s = useMintsStore();
    s.mints = saved();
    const reload = vi.fn();
    const down = vi.fn(async (u: any) => {
      if (String(u).startsWith(OLD)) throw new Error("offline");
      return { ok: false, status: 500, json: async () => ({}) } as any;
    }) as unknown as typeof fetch;
    expect(await checkSavedMines(undefined, down, reload)).toEqual([]);
    const notFound = vi.fn(
      async () => ({ ok: false, status: 404 } as any)
    ) as unknown as typeof fetch;
    expect(await checkSavedMines(undefined, notFound, reload)).toEqual([]);
    infos[OLD] = info([OLD]);
    expect(await checkSavedMines(undefined, fakeFetch(), reload)).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
  });

  it("says which mines moved once a move was applied", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", fakeFetch());
    localStorage.setItem(
      PENDING_MINT_MOVES_KEY,
      JSON.stringify([{ from: OLD, to: NEW }])
    );
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await (bootMintMove as any)({});
    await vi.advanceTimersByTimeAsync(2000);
    log.mockRestore();
    warn.mockRestore();
    expect(String(notes.notifySuccess.mock.calls[0][0])).toContain(
      "has moved to mine.example"
    );
  });
});
