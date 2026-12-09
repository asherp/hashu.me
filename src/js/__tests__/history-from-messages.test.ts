import { describe, it, expect } from "vitest";
import { getEncodedToken } from "@cashu/cashu-ts";
import {
  messageReceipts,
  missingReceipts,
  receiptRow,
  secretsInHistory,
  messageRowId,
} from "../history-from-messages";

const KS = "01c1ba9934d5ac81db94560433d5e28b8a8f4078afd32a5e19aaa28563cbebeeb2";
const C = "02" + "11".repeat(32);
const proof = (secret: string, amount: number) => ({
  id: KS,
  amount,
  secret,
  C,
});
const payload = (secrets: string[], memo = "Here you go") =>
  JSON.stringify({
    mint: "https://mint.hashu.io",
    unit: "tih",
    memo,
    proofs: secrets.map((s, i) => proof(s, 2 ** i * 1024)),
  });

const conv = (messages: any[]) =>
  ({
    mine: {
      pubkey: "mine",
      relays: [],
      lastRead: 0,
      mintUrl: "https://mint.hashu.io",
      messages,
    },
  } as any);

describe("history from mine messages", () => {
  it("finds incoming NUT-18 payments, oldest first, and nothing else", () => {
    const receipts = messageReceipts(
      conv([
        { id: "e2", outgoing: false, text: payload(["b"]), created_at: 200 },
        {
          id: "e1",
          outgoing: false,
          text: payload(["a", "a2"]),
          created_at: 100,
        },
        { id: "o", outgoing: true, text: payload(["x"]), created_at: 150 },
        {
          id: "t",
          outgoing: false,
          text: "send me some hash",
          created_at: 120,
        },
        {
          id: "bad",
          outgoing: false,
          text: '{"mint":"m","proofs":[{}]}',
          created_at: 130,
        },
      ])
    );
    expect(receipts.map((r) => r.id)).toEqual([
      messageRowId("e1"),
      messageRowId("e2"),
    ]);
    expect(receipts[0]).toMatchObject({
      amount: 1024 + 2048,
      unit: "tih",
      mint: "https://mint.hashu.io",
      secrets: ["a", "a2"],
    });
    expect(receipts[0].token.startsWith("cashuB")).toBe(true);
    expect(messageReceipts(undefined as any)).toEqual([]);
    expect(messageReceipts({ x: {} } as any)).toEqual([]);
  });

  it("defaults the unit to sat like the chat does", () => {
    const text = JSON.stringify({
      mint: "https://m",
      proofs: [proof("s", 2)],
    });
    const [r] = messageReceipts(
      conv([{ id: "e", outgoing: false, text, created_at: 1 }])
    );
    expect(r.unit).toBe("sat");
  });

  it("skips receipts already in history by id or by proof secret", () => {
    const receipts = messageReceipts(
      conv([
        { id: "e1", outgoing: false, text: payload(["a"]), created_at: 100 },
        { id: "e2", outgoing: false, text: payload(["b"]), created_at: 200 },
        { id: "e3", outgoing: false, text: payload(["c"]), created_at: 300 },
      ])
    );
    const live = getEncodedToken({
      mint: "https://mint.hashu.io",
      unit: "tih",
      proofs: [proof("b", 1024)],
    } as any);
    const history: any[] = [
      { id: messageRowId("e1"), amount: 1024, token: "x", status: "paid" },
      { id: "live", amount: 1024, token: live, status: "paid" },
      // outgoing rows and junk tokens don't count as received
      { id: "out", amount: -1024, token: receipts[2].token, status: "paid" },
      { id: "junk", amount: 5, token: "not a token", status: "paid" },
      { id: "none", amount: 5, status: "paid" },
    ];
    expect(secretsInHistory(history)).toEqual(new Set(["b"]));
    // A pending row counts as in history, but not as received.
    const pending = [{ ...history[1], id: "p", status: "pending" }];
    expect(secretsInHistory(pending)).toEqual(new Set(["b"]));
    expect(secretsInHistory(pending, true)).toEqual(new Set());
    expect(missingReceipts(receipts, history).map((r) => r.id)).toEqual([
      messageRowId("e3"),
    ]);
  });

  it("makes a paid row dated when the mine sent it", () => {
    const [r] = messageReceipts(
      conv([
        {
          id: "e",
          outgoing: false,
          text: payload(["a"]),
          created_at: Date.UTC(2026, 11, 4, 19, 2, 28) / 1000,
        },
      ])
    );
    const row = receiptRow(r);
    expect(row).toMatchObject({
      id: "msg-e",
      status: "paid",
      amount: 1024,
      unit: "tih",
      mint: "https://mint.hashu.io",
      token: r.token,
    });
    expect(row.date).toBe(row.paidDate);
    expect(row.date).toMatch(/^2026-12-0[45] \d\d:\d\d:\d\d$/);
  });
});
