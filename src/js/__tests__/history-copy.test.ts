import { describe, expect, it } from "vitest";
import { COPY_KEY, decodeCopy, encodeCopy } from "src/js/history-copy";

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
