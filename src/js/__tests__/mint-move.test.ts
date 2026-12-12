import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  nip19,
} from "nostr-tools";
import {
  ANNOUNCE_KIND,
  MINT_MOVES_KEY,
  PENDING_MINT_MOVES_KEY,
  applyMoveToDb,
  applyMoveToStorage,
  applyPendingMintMoves,
  clearnetUrls,
  listingNamesMove,
  mintMoves,
  normalizeMintUrl,
  proposedPrimary,
  queueMintMove,
  resolveMintUrl,
  rewriteMintUrl,
  verifyMintMove,
} from "src/js/mint-move";

const OLD = "https://mint.example";
const NEW = "https://mine.example";
const MINT_PK = "02" + "ab".repeat(32);
const ONION = "http://" + "a".repeat(56) + ".onion";

const sk = generateSecretKey();
const author = getPublicKey(sk);
const npub = nip19.npubEncode(author);

function listing(us: string[], key = sk, d = MINT_PK) {
  return finalizeEvent(
    {
      kind: ANNOUNCE_KIND,
      created_at: 1_800_000_000,
      tags: [["d", d], ...us.map((u) => ["u", u]), ["t", "hashu"]],
      content: "{}",
    },
    key
  );
}

function info(urls: string[], over: any = {}) {
  return {
    pubkey: MINT_PK,
    urls,
    contact: [{ method: "nostr", info: npub }],
    ...over,
  };
}

// Two hosts of one mine: both list the new address first.
type Host = { info?: any; keysets?: any; reliability?: any; down?: boolean };
let hosts: Record<string, Host>;
function fakeFetch() {
  return vi.fn(async (input: any) => {
    const u = new URL(String(input));
    const h = hosts[`${u.protocol}//${u.host}`];
    const body =
      !h || h.down
        ? undefined
        : u.pathname === "/v1/info"
        ? h.info
        : u.pathname === "/v1/keysets"
        ? h.keysets
        : u.pathname === "/v1/hashu/reliability"
        ? h.reliability
        : undefined;
    return {
      ok: body !== undefined,
      status: body !== undefined ? 200 : 404,
      json: async () => body,
    } as any;
  }) as unknown as typeof fetch;
}
const keysets = { keysets: [{ id: "00aa" }, { id: "00bb" }] };

beforeEach(() => {
  localStorage.clear();
  const ev = listing([NEW, OLD, ONION]);
  hosts = {
    [OLD]: {
      info: info([NEW, OLD, ONION]),
      keysets,
      reliability: { announcement: { event: ev } },
    },
    [NEW]: {
      info: info([`${NEW}/`, OLD]),
      keysets: { keysets: [{ id: "00bb" }, { id: "00aa" }] },
      reliability: { announcement: { event: ev } },
    },
  };
});

describe("addresses", () => {
  it("normalizes and keeps clearnet URLs in order", () => {
    expect(normalizeMintUrl(" https://a.example// ")).toBe("https://a.example");
    expect(normalizeMintUrl(undefined)).toBe("");
    expect(
      clearnetUrls([NEW, `${NEW}/`, ONION, "ftp://x", "nope", 3, OLD])
    ).toEqual([NEW, OLD]);
    expect(clearnetUrls(null)).toEqual([]);
  });

  it("proposes the first listed address when the saved one follows it", () => {
    expect(proposedPrimary(`${OLD}/`, info([NEW, OLD]))).toBe(NEW);
    // Still primary, not listed, or nothing listed: no move.
    expect(proposedPrimary(OLD, info([OLD, NEW]))).toBeNull();
    expect(proposedPrimary(OLD, info([NEW]))).toBeNull();
    expect(proposedPrimary(OLD, info([]))).toBeNull();
    expect(proposedPrimary(OLD, null)).toBeNull();
  });
});

describe("checking a move", () => {
  const before = () => info([OLD]);

  it("accepts a move both hosts and the signed listing agree on", async () => {
    expect(await verifyMintMove(OLD, before(), fakeFetch())).toBe(NEW);
  });

  it("finds the listing on the new host when the old one has none", async () => {
    hosts[OLD].reliability = {};
    expect(await verifyMintMove(OLD, before(), fakeFetch())).toBe(NEW);
  });

  it("needs a saved Nostr key and mine key", async () => {
    expect(
      await verifyMintMove(OLD, info([OLD], { contact: [] }), fakeFetch())
    ).toBeNull();
    expect(
      await verifyMintMove(OLD, info([OLD], { pubkey: undefined }), fakeFetch())
    ).toBeNull();
    expect(await verifyMintMove("", before(), fakeFetch())).toBeNull();
  });

  it("refuses a listing signed by another key", async () => {
    const other = listing([NEW, OLD], generateSecretKey());
    hosts[OLD].reliability = { announcement: { event: other } };
    hosts[NEW].reliability = { announcement: { event: other } };
    expect(await verifyMintMove(OLD, before(), fakeFetch())).toBeNull();
  });

  it("refuses a listing with another order, mine or a broken signature", async () => {
    for (const ev of [
      listing([OLD, NEW]),
      listing([NEW]),
      listing([NEW, OLD], sk, "02" + "cd".repeat(32)),
      { ...listing([NEW, OLD]), content: "tampered" },
      { ...listing([NEW, OLD]), kind: 0 },
    ]) {
      hosts[OLD].reliability = { announcement: { event: ev } };
      hosts[NEW].reliability = {};
      expect(await verifyMintMove(OLD, before(), fakeFetch())).toBeNull();
    }
  });

  it("refuses a new host that is another mine", async () => {
    hosts[NEW].info = info([NEW, OLD], { pubkey: "02" + "cd".repeat(32) });
    expect(await verifyMintMove(OLD, before(), fakeFetch())).toBeNull();
    hosts[NEW].info = info([NEW, OLD], {
      contact: [
        {
          method: "nostr",
          info: nip19.npubEncode(getPublicKey(generateSecretKey())),
        },
      ],
    });
    expect(await verifyMintMove(OLD, before(), fakeFetch())).toBeNull();
    hosts[NEW].info = info([NEW]);
    expect(await verifyMintMove(OLD, before(), fakeFetch())).toBeNull();
    hosts[NEW].info = info([OLD, NEW]);
    expect(await verifyMintMove(OLD, before(), fakeFetch())).toBeNull();
  });

  it("refuses other keysets, no keysets, or an old host that changed", async () => {
    hosts[NEW].keysets = { keysets: [{ id: "00aa" }] };
    expect(await verifyMintMove(OLD, before(), fakeFetch())).toBeNull();
    hosts[NEW].keysets = keysets;
    hosts[OLD].keysets = { keysets: [] };
    hosts[NEW].keysets = { keysets: [] };
    expect(await verifyMintMove(OLD, before(), fakeFetch())).toBeNull();
    hosts[OLD].keysets = keysets;
    hosts[NEW].keysets = keysets;
    hosts[OLD].info = info([NEW, OLD], { pubkey: "02" + "cd".repeat(32) });
    expect(await verifyMintMove(OLD, before(), fakeFetch())).toBeNull();
    hosts[OLD].info = info([OLD, NEW]);
    expect(await verifyMintMove(OLD, before(), fakeFetch())).toBeNull();
  });

  it("gives up quietly when a host is down", async () => {
    hosts[NEW].down = true;
    expect(await verifyMintMove(OLD, before(), fakeFetch())).toBeNull();
  });

  it("reads listings defensively", () => {
    expect(listingNamesMove(null, author, MINT_PK, NEW, OLD)).toBe(false);
    expect(
      listingNamesMove(
        { ...listing([NEW, OLD]), tags: undefined },
        author,
        MINT_PK,
        NEW,
        OLD
      )
    ).toBe(false);
    expect(
      listingNamesMove(
        { ...listing([NEW, OLD]), sig: "zz" },
        author,
        MINT_PK,
        NEW,
        OLD
      )
    ).toBe(false);
  });
});

describe("moving the wallet's records", () => {
  it("rewrites URLs in values, keys and built keys, not other text", () => {
    const [v, c] = rewriteMintUrl(
      {
        url: `${OLD}/`,
        [OLD]: { on: true },
        [`${OLD} tih`]: 1,
        list: [OLD, "https://other.example", `${OLD}|q1`, 7, null],
        note: `see ${OLD}`,
        name: "mint.example",
      },
      OLD,
      NEW
    );
    expect(c).toBe(true);
    expect(v).toEqual({
      url: NEW,
      [NEW]: { on: true },
      [`${NEW} tih`]: 1,
      list: [NEW, "https://other.example", `${NEW}|q1`, 7, null],
      note: `see ${OLD}`,
      name: "mint.example",
    });
    expect(rewriteMintUrl({ a: 1 }, OLD, NEW)).toEqual([{ a: 1 }, false]);
    // Both addresses already had an entry: the new one's wins.
    expect(rewriteMintUrl({ [OLD]: 1, [NEW]: 2 }, OLD, NEW)[0]).toEqual({
      [NEW]: 2,
    });
  });

  it("rewrites the wallet's storage and merges a mine saved twice", () => {
    localStorage.setItem("cashu.activeMintUrl", OLD);
    localStorage.setItem(
      "cashu.mints",
      JSON.stringify([
        { url: OLD, nickname: "Hashu" },
        { url: NEW },
        { url: "https://other.example" },
        { nourl: true },
      ])
    );
    localStorage.setItem("hashu.autoMine", JSON.stringify({ [OLD]: true }));
    localStorage.setItem("hashu.untouched", JSON.stringify({ a: 1 }));
    localStorage.setItem("someone.else", OLD);
    const changed = applyMoveToStorage(localStorage, { from: OLD, to: NEW });
    expect(changed.sort()).toEqual(
      ["cashu.activeMintUrl", "cashu.mints", "hashu.autoMine"].sort()
    );
    expect(localStorage.getItem("cashu.activeMintUrl")).toBe(NEW);
    expect(JSON.parse(localStorage.getItem("cashu.mints")!)).toEqual([
      { url: NEW, nickname: "Hashu" },
      { url: "https://other.example" },
      { nourl: true },
    ]);
    expect(JSON.parse(localStorage.getItem("hashu.autoMine")!)).toEqual({
      [NEW]: true,
    });
    expect(localStorage.getItem("someone.else")).toBe(OLD);
  });

  it("rewrites history records but keeps the encoded token", async () => {
    const tables: Record<string, any[]> = {
      paymentHistory: [{ id: 1, mint: OLD }],
      ecashHistory: [{ id: 2, mint: OLD, token: OLD }],
      mintQuotes: [{ quote: "q", unit: "tih" }],
      meltQuotes: [],
    };
    const db = {
      table: (name: string) => ({
        toCollection: () => ({
          modify: async (fn: (r: any) => void) => {
            tables[name].forEach(fn);
            return tables[name].length;
          },
        }),
      }),
    };
    await applyMoveToDb(db, { from: OLD, to: NEW });
    expect(tables.paymentHistory[0].mint).toBe(NEW);
    expect(tables.ecashHistory[0]).toEqual({ id: 2, mint: NEW, token: OLD });
    expect(tables.mintQuotes[0]).toEqual({ quote: "q", unit: "tih" });
  });

  it("applies queued moves at start, once, and resolves old addresses", async () => {
    const db = {
      table: () => ({
        toCollection: () => ({ modify: async () => 0 }),
      }),
    };
    expect(await applyPendingMintMoves(localStorage, db)).toEqual([]);
    localStorage.setItem("cashu.activeMintUrl", OLD);
    expect(queueMintMove({ from: OLD, to: NEW })).toBe(true);
    expect(queueMintMove({ from: OLD, to: NEW })).toBe(false);
    localStorage.setItem(
      PENDING_MINT_MOVES_KEY,
      JSON.stringify([
        { from: `${OLD}/`, to: NEW },
        { from: "", to: NEW },
        { from: NEW, to: NEW },
      ])
    );
    expect(await applyPendingMintMoves(localStorage, db)).toEqual([
      { from: OLD, to: NEW },
    ]);
    expect(localStorage.getItem("cashu.activeMintUrl")).toBe(NEW);
    expect(localStorage.getItem(PENDING_MINT_MOVES_KEY)).toBeNull();
    expect(mintMoves()).toEqual({ [OLD]: NEW });
    expect(resolveMintUrl(`${OLD}/`)).toBe(NEW);
    expect(resolveMintUrl("https://other.example")).toBe(
      "https://other.example"
    );
    // Moves chain; a loop stops.
    localStorage.setItem(
      MINT_MOVES_KEY,
      JSON.stringify({
        [OLD]: NEW,
        [NEW]: "https://third.example",
        "https://x": "https://x",
      })
    );
    expect(resolveMintUrl(OLD)).toBe("https://third.example");
    expect(resolveMintUrl("https://x")).toBe("https://x");
  });

  it("keeps going when the history can't be moved", async () => {
    const db = {
      table: () => ({
        toCollection: () => ({
          modify: async () => {
            throw new Error("db closed");
          },
        }),
      }),
    };
    queueMintMove({ from: OLD, to: NEW });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await applyPendingMintMoves(localStorage, db)).toHaveLength(1);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("reads damaged storage as empty", () => {
    localStorage.setItem(MINT_MOVES_KEY, "{not json");
    expect(mintMoves()).toEqual({});
    localStorage.setItem(MINT_MOVES_KEY, "[1]");
    expect(mintMoves()).toEqual({});
    expect(mintMoves(null)).toEqual({});
    expect(queueMintMove({ from: OLD, to: NEW }, null)).toBe(false);
    localStorage.setItem(PENDING_MINT_MOVES_KEY, "{}");
    expect(queueMintMove({ from: OLD, to: NEW })).toBe(true);
  });
});
