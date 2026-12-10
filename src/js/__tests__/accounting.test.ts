import { describe, expect, it } from "vitest";
import { hashpoolRealizedRows, oceanRealizedRows } from "src/js/accounting";

const OCEAN = "stratum+tcp://mine.ocean.xyz:3334";
const ADDR = "bc1qexampleaddressxxxxxxxxxxxxxxxx";
const sent = (tih: number, worker = `${ADDR}.hashu`) => ({
  host: "mine.ocean.xyz",
  poolUrl: OCEAN,
  workerName: worker,
  tih,
  count: 1,
  active: 0,
  since: 1_790_000_000,
});

describe("oceanRealizedRows", () => {
  const ocean = { id: "o", provider: "ocean", address: ADDR } as any;

  it("prices sats credited since the first redemption per PiH", () => {
    const rows = oceanRealizedRows(
      [ocean],
      {
        o: {
          stats: {
            sinceSent: { from: 1_790_000_000, earnedSats: 100, paidSats: 0 },
          } as any,
        },
      },
      [sent(2048)] as any
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: "OCEAN",
      msatPerPih: 50_000,
      msat: 100_000,
      tih: 2048,
      since: 1_790_000_000,
      loading: false,
    });
    expect(rows[0].who).toContain("…");
  });

  it("has no price while loading or before anything is credited", () => {
    const loading = oceanRealizedRows([ocean], { o: { loading: true } }, [
      sent(2048),
    ] as any);
    expect(loading[0]).toMatchObject({ msatPerPih: null, loading: true });
  });

  it("skips other pools and addresses nothing was sent to", () => {
    const rows = oceanRealizedRows(
      [
        { id: "b", provider: "braiins", token: "t" } as any,
        { ...ocean, id: "z", address: "bc1qother" },
        { ...ocean, id: "n", address: undefined },
      ],
      {},
      [sent(1024)] as any
    );
    expect(rows).toEqual([]);
  });

  it("handles no accounts", () => {
    expect(oceanRealizedRows(undefined as any, {}, [])).toEqual([]);
  });
});

describe("hashpoolRealizedRows", () => {
  const conv = {
    unit: "hash_x_1",
    ehash: 10,
    msat: 150_000,
    ts: 2000,
    start: 1000,
    end: 2000,
  };

  it("prices converted epochs by the TiH sent while they ran", () => {
    const rows = hashpoolRealizedRows([
      {
        mintUrl: "https://mint.hashpool.dev/",
        conversions: [conv],
        spans: [{ from: 1100, to: 1200, tih: 3072 }],
      },
    ]);
    expect(rows[0]).toMatchObject({
      name: "Hashpool",
      who: "mint.hashpool.dev",
      msatPerPih: 50_000,
      epochs: 1,
      tih: 3072,
      since: 1000,
    });
  });

  it("shows what was sent with no price before a conversion", () => {
    const rows = hashpoolRealizedRows([
      {
        mintUrl: "https://mint.hashpool.dev",
        conversions: [],
        spans: [{ from: 1, to: 2, tih: 1024 }],
      },
      { mintUrl: "https://other", conversions: [conv], spans: [] },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ msatPerPih: null, tih: 1024, msat: 0 });
    expect(hashpoolRealizedRows(undefined as any)).toEqual([]);
  });
});
