import { describe, expect, it } from "vitest";
import {
  COPY_BUDGET,
  COPY_KEY,
  decodeCopy,
  encodeCopy,
  encodeWithin,
  SHARES_COPY_KEY,
} from "src/js/history-copy";

describe("history copy", () => {
  it("round-trips the tables, gzipped", async () => {
    const rows = Array.from({ length: 200 }, (_, i) => ({
      id: `p${i}`,
      quote: `q${i}`,
      status: "paid",
    }));
    const tables = {
      "cashu.dexie.db.paymentHistory": JSON.stringify(rows),
      "cashu.dexie.db.ecashHistory": "[]",
    };
    const text = await encodeCopy(tables);
    expect(text.startsWith("gz1:")).toBe(true);
    expect(text.length).toBeLessThan(JSON.stringify(tables).length / 3);
    expect(await decodeCopy(text)).toEqual(tables);
    expect(COPY_KEY.startsWith("hashu.dexie.")).toBe(true);
  });

  it("is null for anything that isn't a copy", async () => {
    expect(await decodeCopy(null)).toBeNull();
    expect(await decodeCopy("[]")).toBeNull();
    expect(await decodeCopy("gz1:not base64!")).toBeNull();
    expect(await decodeCopy("gz1:" + btoa("plain"))).toBeNull();
  });

  it("keeps only string tables", async () => {
    const text = await encodeCopy({ a: "[]" });
    const odd = await encodeCopy(["x"] as any);
    expect(await decodeCopy(odd)).toBeNull();
    const mixed = await encodeCopy({ a: "[]", b: 5 } as any);
    expect(await decodeCopy(mixed)).toEqual({ a: "[]" });
    expect(await decodeCopy(text)).toEqual({ a: "[]" });
  });
});

describe("encodeWithin", () => {
  const rnd = () => Math.random().toString(36).slice(2);
  const rows = (n: number) => ({
    "cashu.dexie.db.paymentHistory": Array.from({ length: n }, (_, i) => ({
      id: `p${i}-${rnd()}`,
      quote: `q${i}`,
      // Oldest first, so the copy has to sort.
      date: new Date(Date.UTC(2026, 0, 1) + i * 3600e3).toISOString(),
      memo: rnd() + rnd(),
    })),
    "cashu.dexie.db.meltQuotes": Array.from({ length: n }, (_, i) => ({
      quote: `q${i}`,
      request: rnd() + rnd(),
    })),
    "cashu.dexie.db.mintQuotes": [],
    "cashu.dexie.db.ecashHistory": Array.from({ length: n }, (_, i) => ({
      id: `e${i}`,
      date: new Date(Date.UTC(2026, 0, 1) + i * 3600e3).toISOString(),
      token: rnd() + rnd() + rnd(),
    })),
  });

  it("keeps everything when it fits", async () => {
    const { text, kept } = await encodeWithin(rows(50), JSON.stringify);
    expect(kept).toBe(1);
    const back = await decodeCopy(text);
    expect(JSON.parse(back!["cashu.dexie.db.paymentHistory"])).toHaveLength(50);
    expect(COPY_BUDGET).toBeLessThan(2_500_000);
  });

  it("keeps the newest rows, and their quotes, when it doesn't", async () => {
    const all = rows(400);
    const full = (await encodeWithin(all, JSON.stringify)).text!.length;
    const { text, kept } = await encodeWithin(
      all,
      JSON.stringify,
      Math.floor(full * 0.6)
    );
    expect(kept).toBe(0.5);
    const back = await decodeCopy(text);
    const pays = JSON.parse(back!["cashu.dexie.db.paymentHistory"]);
    const quotes = JSON.parse(back!["cashu.dexie.db.meltQuotes"]);
    expect(pays).toHaveLength(200);
    expect(pays[0].id.startsWith("p399-")).toBe(true);
    expect(quotes).toHaveLength(200);
    expect(new Set(quotes.map((q: any) => q.quote))).toEqual(
      new Set(pays.map((p: any) => p.quote))
    );
    expect(JSON.parse(back!["cashu.dexie.db.ecashHistory"])[0].id).toBe("e399");
  });

  it("adds as many shares as fit, luckiest first", async () => {
    const all = rows(20);
    const lucky = Array.from({ length: 300 }, (_, i) => ({
      key: "k",
      seq: i,
      header: rnd() + rnd() + rnd() + rnd(),
    }));
    const bare = (await encodeWithin(all, JSON.stringify)).text!.length;
    const { text, kept, shares } = await encodeWithin(
      all,
      JSON.stringify,
      bare + 4000,
      lucky
    );
    expect(kept).toBe(1);
    expect(shares).toBeGreaterThan(0);
    expect(shares).toBeLessThan(300);
    expect(text!.length).toBeLessThanOrEqual(bare + 4000);
    const back = JSON.parse((await decodeCopy(text))![SHARES_COPY_KEY]);
    expect(back).toHaveLength(shares);
    // The weakest are the ones left out.
    expect(back.map((s: any) => s.seq)).toEqual(
      Array.from({ length: shares }, (_, i) => i)
    );
    // All fit: all kept.
    expect(
      (await encodeWithin(all, JSON.stringify, COPY_BUDGET, lucky)).shares
    ).toBe(300);
  });

  it("gives up when even a few rows don't fit", async () => {
    expect(await encodeWithin(rows(10), JSON.stringify, 10)).toEqual({
      text: null,
      kept: 0,
      shares: 0,
    });
  });
});
