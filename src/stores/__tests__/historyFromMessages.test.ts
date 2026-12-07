import "fake-indexeddb/auto";
// Rebuilding "Received" rows from the hashes a mine sent in chat, after the
// browser cleared the history database: only payments the mine reports
// fully spent come back, once each.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cashuDb } from "src/stores/dexie";
import { useTokensStore } from "src/stores/tokens";
import { useMintMessagesStore } from "src/stores/mintMessages";
import { rebuildHistoryFromMessages } from "src/stores/historyFromMessages";

const state: Record<string, "spent" | "half" | "unspent" | "throw"> = {};
// The mine's NUT-07 answer, per payment (by its first secret); "throw" is
// a mine that can't be reached, so that payment gets no answer.
vi.mock("src/js/message-claims", () => ({
  checkPayments: async (payments: { secrets: string[] }[]) => {
    const out = new Map();
    for (const p of payments) {
      const s = state[p.secrets[0]];
      if (s === "throw") continue;
      out.set(p, s === "spent" ? "spent" : "unspent");
    }
    return out;
  },
}));

const KS = "01c1ba9934d5ac81db94560433d5e28b8a8f4078afd32a5e19aaa28563cbebeeb2";
const C = "02" + "11".repeat(32);
const msg = (id: string, secrets: string[], created_at: number) => ({
  id,
  outgoing: false,
  created_at,
  text: JSON.stringify({
    mint: "https://mint.hashu.io",
    unit: "tih",
    proofs: secrets.map((secret) => ({ id: KS, amount: 1024, secret, C })),
  }),
});

const settle = () => new Promise((r) => setTimeout(r, 20));

beforeEach(async () => {
  localStorage.clear();
  await cashuDb.ecashHistory.clear();
  for (const k of Object.keys(state)) delete state[k];
});

describe("rebuildHistoryFromMessages", () => {
  it("adds claimed payments once, skips unclaimed and unreachable ones", async () => {
    Object.assign(state, {
      a: "spent",
      b: "unspent",
      c: "throw",
      d: "half",
      e: "spent",
    });
    const messages = useMintMessagesStore();
    messages.conversations = {
      mine: {
        pubkey: "mine",
        relays: [],
        lastRead: 0,
        messages: [
          msg("e1", ["a"], 100),
          msg("e2", ["b"], 200),
          msg("e3", ["c"], 300),
          msg("e4", ["d", "d2"], 400),
          msg("e5", ["e", "e2"], 500),
        ],
      },
    } as any;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const tokens = useTokensStore();
    await tokens.initEcashHistory();
    expect(await rebuildHistoryFromMessages()).toBe(2);
    expect(tokens.historyTokens.map((t) => [t.id, t.amount])).toEqual([
      ["msg-e1", 1024],
      ["msg-e5", 2048],
    ]);
    await settle();
    expect(
      (await cashuDb.ecashHistory.toArray()).map((t) => t.id).sort()
    ).toEqual(["msg-e1", "msg-e5"]);
    // Second run: nothing new.
    expect(await rebuildHistoryFromMessages()).toBe(0);
    warn.mockRestore();
  });

  it("does nothing without mine chats", async () => {
    const tokens = useTokensStore();
    expect(await rebuildHistoryFromMessages()).toBe(0);
  });
});
