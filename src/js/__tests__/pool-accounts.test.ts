import { describe, expect, it, vi } from "vitest";
import {
  OTHER_POOL_ID,
  RIGLY_BLOCK_PARTY_ID,
  RIGLY_BLOCK_PARTY_PREFIX,
} from "src/js/hashu-redeem";
import {
  PoolApiError,
  accountFromPoolSetting,
  accountPoolChoice,
  cardAccounts,
  choiceName,
  choiceUrl,
  isDefaultPool,
  poolChoiceFor,
  setDefaultPool,
  workerParts,
  autoPoolCards,
  withHashpoolCards,
  withCustomPools,
  HASHPOOL_NAME,
  poolNameForHost,
  poolDisplayName,
  fetchBraiins,
  fetchOcean,
  oceanPayouts,
  oceanSince,
  historySeconds,
  realizedMsatPerPih,
  sentSince,
  sentSpans,
  fetchPoolStats,
  fetchPublicPool,
  fetchRigly,
  hasWorkerLabel,
  isBtcAddress,
  needsAddress,
  parseCkRate,
  riglyWorkerName,
  poolDashboardUrl,
  poolHost,
  poolName,
  providerForPoolUrl,
  sentToAccount,
  sharesToTih,
  shortAddress,
  splitWorkerName,
  tihSentByPool,
  unitToHs,
  validatePoolAccount,
  workerHashrate,
} from "src/js/pool-accounts";

const ADDR = "bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh";
const OTHER = "bc1q69w48p75slf0tucyus3kvcxywjv779ley5gj5m";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

/** A fetch that answers by URL substring. */
function routes(map: Record<string, () => Response>) {
  return vi.fn(async (url: string) => {
    const hit = Object.keys(map).find((k) => url.includes(k));
    if (!hit) throw new Error(`unexpected ${url}`);
    return map[hit]();
  }) as any;
}

describe("addresses and names", () => {
  it("checks BTC addresses loosely", () => {
    expect(isBtcAddress(ADDR)).toBe(true);
    expect(isBtcAddress("tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx")).toBe(
      true
    );
    expect(isBtcAddress("1BoatSLRHtKNngkdXEeobR76b53LETtpyT")).toBe(true);
    expect(isBtcAddress("username")).toBe(false);
    expect(isBtcAddress("")).toBe(false);
  });

  it("splits worker names", () => {
    expect(splitWorkerName(`${ADDR}.hashu`)).toEqual({
      address: ADDR,
      label: "hashu",
    });
    expect(splitWorkerName(ADDR)).toEqual({ address: ADDR, label: "" });
  });

  it("prefills from the redemption pool setting", () => {
    expect(accountFromPoolSetting("ocean", `${ADDR}.rig`)).toEqual({
      provider: "ocean",
      address: ADDR,
      worker: "rig",
    });
    expect(accountFromPoolSetting("braiins", "me.hashu")).toBeNull();
    expect(accountFromPoolSetting("public-pool", "not-an-address")).toBeNull();
  });

  it("validates accounts", () => {
    expect(validatePoolAccount({ provider: "ocean", address: ADDR })).toBe(
      null
    );
    expect(validatePoolAccount({ provider: "ocean", address: "x" })).toBe(
      "address"
    );
    expect(validatePoolAccount({ provider: "braiins", token: "short" })).toBe(
      "token"
    );
    expect(
      validatePoolAccount({ provider: "braiins", token: "long-enough-token" })
    ).toBe(null);
    expect(validatePoolAccount({ provider: "nope" as any })).toBe("provider");
  });

  it("labels and links pools", () => {
    expect(shortAddress(ADDR)).toBe("bc1qxy2k…hx0wlh");
    expect(shortAddress("short")).toBe("short");
    expect(poolName("ocean")).toBe("OCEAN");
    expect(poolName("public-pool")).toBe("public-pool.io");
    expect(poolName("braiins")).toBe("Braiins Pool");
    expect(
      poolDashboardUrl({ id: "1", provider: "ocean", address: ADDR })
    ).toBe(`https://ocean.xyz/stats/${ADDR}`);
    expect(
      poolDashboardUrl({ id: "1", provider: "public-pool", address: ADDR })
    ).toContain(`web.public-pool.io/#/app/${ADDR}`);
    expect(poolDashboardUrl({ id: "1", provider: "braiins" })).toContain(
      "pool.braiins.com"
    );
  });

  it("converts units and shares", () => {
    expect(unitToHs(2, "Th/s")).toBe(2e12);
    expect(unitToHs(3, undefined)).toBe(3e9);
    expect(unitToHs("x", "Gh/s")).toBe(0);
    expect(unitToHs(1, "zz/s")).toBe(1e9);
    expect(sharesToTih(1024)).toBe(4);
  });

  it("maps stratum URLs to pools", () => {
    expect(poolHost("stratum+tcp://mine.ocean.xyz:3334")).toBe(
      "mine.ocean.xyz"
    );
    expect(poolHost("garbage")).toBe("");
    expect(providerForPoolUrl("stratum+tcp://mine.ocean.xyz:3334")).toBe(
      "ocean"
    );
    expect(providerForPoolUrl("stratum+ssl://public-pool.io:4333")).toBe(
      "public-pool"
    );
    expect(providerForPoolUrl("stratum+ssl://stratum.braiins.com:3443")).toBe(
      "braiins"
    );
    expect(providerForPoolUrl("stratum+tcp://btc.viabtc.io:3333")).toBeNull();
    expect(providerForPoolUrl("")).toBeNull();
  });
});

describe("OCEAN", () => {
  it("reads hashrate per worker, earnings and the TIDES window", async () => {
    const f = routes({
      "/user_hashrate/": () =>
        json({
          result: {
            hashrate_300s: "2000",
            hashrate_86400s: "1500",
            lastest_share_ts: "1796144498",
          },
        }),
      "/user_hashrate_full/": () =>
        json({
          result: {
            workers: {
              rig: [{ hashrate_300s: "500" }],
              hashu: [{ hashrate_300s: "1500" }],
            },
          },
        }),
      "/earnpay/": () =>
        json({
          result: {
            earnings: [
              { satoshis_net_earned: 31 },
              { satoshis_net_earned: 11 },
            ],
          },
        }),
      [`/statsnap/${ADDR}.hashu`]: () =>
        json({ result: { snap_type: "worker", shares_in_tides: "1024" } }),
      "/statsnap/": () => json({ result: { shares_in_tides: "2560" } }),
    });
    const s = await fetchOcean(ADDR, "hashu", f);
    expect(s.hashrate).toBe(2000);
    expect(s.hashrate24h).toBe(1500);
    expect(s.workers.map((w) => w.name)).toEqual(["hashu", "rig"]);
    expect(s.earnedSats).toBe(42);
    expect(s.counted).toEqual({ tih: 4, scope: "worker", window: "tides" });
    expect(s.lastShare).toBe(1796144498);
    expect(workerHashrate(s, "HASHU")).toBe(1500);
    expect(workerHashrate(s, "other")).toBeNull();
    expect(workerHashrate(undefined, "hashu")).toBeNull();
    expect(f.mock.calls[0][0]).toContain(
      `api.ocean.xyz/v1/user_hashrate/${ADDR}`
    );
  });

  it("reads OCEAN's payouts, newest first, skipping bad rows", () => {
    expect(
      oceanPayouts([
        {
          ts: "2026-12-01T00:00:00",
          on_chain_txid: "a".repeat(64),
          total_satoshis_net_paid: 5,
        },
        {
          ts: "2026-12-02T00:00:00Z",
          on_chain_txid: "b".repeat(64),
          total_satoshis_net_paid: "7",
        },
        {
          ts: "nope",
          on_chain_txid: "c".repeat(64),
          total_satoshis_net_paid: 1,
        },
        {
          ts: "2026-12-03T00:00:00",
          on_chain_txid: "short",
          total_satoshis_net_paid: 9,
        },
        {
          ts: "2026-12-03T00:00:00",
          on_chain_txid: "d".repeat(64),
          total_satoshis_net_paid: 0,
        },
        null,
      ])
    ).toEqual([
      { ts: 1796169600, txid: "b".repeat(64), sats: 7 },
      { ts: 1796083200, txid: "a".repeat(64), sats: 5 },
      { ts: 0, txid: "c".repeat(64), sats: 1 },
    ]);
    expect(oceanPayouts(undefined)).toEqual([]);
  });

  it("an address with only payouts isn't empty", async () => {
    const f = routes({
      "/user_hashrate/": () => json({ error: "inactive" }),
      "/user_hashrate_full/": () => json({ error: "inactive" }),
      "/earnpay/": () =>
        json({
          result: {
            earnings: [],
            payouts: [
              {
                ts: "2026-12-01T00:00:00",
                on_chain_txid: "e".repeat(64),
                total_satoshis_net_paid: 3,
              },
            ],
          },
        }),
      "/statsnap/": () => json({ result: { shares_in_tides: "0" } }),
    });
    const s = await fetchOcean(ADDR, "", f);
    expect(s.payouts).toHaveLength(1);
    expect(s.empty).toBe(false);
  });

  it("treats an unknown address as empty, not an error", async () => {
    const f = routes({
      "/user_hashrate/": () => json({ error: "No such user" }),
      "/user_hashrate_full/": () => json({ error: "No such user" }),
      "/earnpay/": () => json({ error: "Invalid request" }),
      "/statsnap/": () => json({ error: "No such user/worker" }),
    });
    const s = await fetchOcean(ADDR, "hashu", f);
    expect(s).toMatchObject({ hashrate: 0, workers: [], empty: true });
    expect(s.counted).toBeUndefined();
  });

  it("keeps past earnings when no worker is live", async () => {
    const f = routes({
      "/user_hashrate/": () => json({ error: "inactive" }),
      "/user_hashrate_full/": () => json({ error: "inactive" }),
      "/earnpay/": () =>
        json({ result: { earnings: [{ satoshis_net_earned: 5 }] } }),
      "/statsnap/": () => json({ result: { shares_in_tides: "0" } }),
    });
    const s = await fetchOcean(ADDR, "", f);
    expect(s.earnedSats).toBe(5);
    expect(s.empty).toBe(false);
  });

  it("reads what OCEAN owes, unpaid, in sats", async () => {
    const live = routes({
      "/user_hashrate/": () => json({ result: { hashrate_300s: "1" } }),
      "/user_hashrate_full/": () => json({ result: { workers: {} } }),
      "/earnpay/": () => json({ result: { earnings: [] } }),
      "/statsnap/": () =>
        json({ result: { shares_in_tides: "0", unpaid: "0.00012345" } }),
    });
    expect((await fetchOcean(ADDR, "", live)).balanceSats).toBe(12345);
    const idle = routes({
      "/user_hashrate/": () => json({ error: "inactive" }),
      "/user_hashrate_full/": () => json({ error: "inactive" }),
      "/earnpay/": () => json({ result: { earnings: [] } }),
      "/statsnap/": () => json({ result: { unpaid: "0.00000000" } }),
    });
    expect((await fetchOcean(ADDR, "", idle)).balanceSats).toBe(0);
    // no statsnap answer: unknown, not 0
    const none = routes({
      "/user_hashrate/": () => json({ error: "inactive" }),
      "/user_hashrate_full/": () => json({ error: "inactive" }),
      "/earnpay/": () => json({ result: { earnings: [] } }),
      "/statsnap/": () => json({ error: "No such user/worker" }),
    });
    expect((await fetchOcean(ADDR, "", none)).balanceSats).toBeUndefined();
  });

  it("counts the whole address when the worker is unknown", async () => {
    const f = routes({
      "/user_hashrate/": () => json({ error: "inactive" }),
      "/user_hashrate_full/": () => json({ error: "inactive" }),
      "/earnpay/": () => json({ error: "x" }),
      [`/statsnap/${ADDR}.gone`]: () => json({ error: "No such user/worker" }),
      "/statsnap/": () => json({ result: { shares_in_tides: "512" } }),
    });
    const s = await fetchOcean(ADDR, "gone", f);
    expect(s.counted).toEqual({ tih: 2, scope: "account", window: "tides" });
    expect(s.empty).toBe(false);
  });
});

describe("public-pool", () => {
  it("sums sessions per worker name", async () => {
    const f = routes({
      "/api/client/": () =>
        json({
          bestDifficulty: "123456.7",
          workersCount: 3,
          workers: [
            { name: "hashu", hashRate: 100, lastSeen: "2026-12-01T10:00:00Z" },
            { name: "hashu", hashRate: 50, lastSeen: "2026-12-01T10:05:00Z" },
            { name: "bitaxe", hashRate: 400, lastSeen: "bad" },
          ],
        }),
    });
    const s = await fetchPublicPool(ADDR, "", f);
    expect(s.hashrate).toBe(550);
    expect(s.workers).toEqual([
      { name: "bitaxe", hashrate: 400 },
      {
        name: "hashu",
        hashrate: 150,
        lastShare: Date.parse("2026-12-01T10:05:00Z") / 1000,
      },
    ]);
    expect(s.bestDifficulty).toBeCloseTo(123456.7);
    expect(s.empty).toBe(false);
    expect(f.mock.calls[0][0]).toBe(
      `https://public-pool.io:40557/api/client/${ADDR}`
    );
  });

  it("is empty for an address it hasn't seen", async () => {
    const f = routes({ "/api/client/": () => json({ workers: [] }) });
    expect((await fetchPublicPool(ADDR, "", f)).empty).toBe(true);
  });

  it("turns the worker's 24 h chart back into shares", async () => {
    // Each bucket is shares × 2^32 / 600: 2560 and 1536 shares = 16 TiH.
    const bucket = (shares: number) => ({
      label: "t",
      data: (shares * 2 ** 32) / 600,
    });
    const f = routes({
      [`/api/client/${ADDR}/hashu`]: () =>
        json({ name: "hashu", chartData: [bucket(2560), bucket(1536)] }),
      "/api/client/": () => json({ workers: [] }),
    });
    const s = await fetchPublicPool(ADDR, "hashu", f);
    expect(s.counted?.scope).toBe("worker");
    expect(s.counted?.window).toBe("24h");
    expect(s.counted?.tih).toBeCloseTo(16, 9);
  });

  it("leaves the count out when the worker chart fails", async () => {
    const f = routes({
      [`/api/client/${ADDR}/hashu`]: () => new Response("x", { status: 500 }),
      "/api/client/": () => json({ workers: [] }),
    });
    expect((await fetchPublicPool(ADDR, "hashu", f)).counted).toBeUndefined();
  });
});

describe("Braiins", () => {
  const profile = {
    username: "satoshi",
    btc: {
      hash_rate_unit: "Gh/s",
      hash_rate_5m: 7000,
      hash_rate_24h: 6000,
      today_reward: "0.00001234",
      current_balance: "0.001",
    },
  };
  const workers = {
    btc: {
      workers: {
        "satoshi.hashu": {
          hash_rate_unit: "Gh/s",
          hash_rate_5m: 5000,
          last_share: 1796144000,
        },
        bare: { hash_rate_5m: 2 },
      },
    },
  };

  it("sends the token and reads profile and workers", async () => {
    const f = routes({
      "/accounts/profile/": () => json(profile),
      "/accounts/workers/": () => json(workers),
      "/accounts/hash_rate_daily/": () =>
        json({
          btc: [
            { date: 1, hash_rate_unit: "Gh/s", total_shares: 21600000 },
            { date: 2, hash_rate_unit: "Gh/s", total_shares: 21200000 },
          ],
        }),
    });
    const s = await fetchBraiins(" tok-123456 ", f);
    expect(s.counted).toEqual({
      tih: 42800000 / 256,
      scope: "account",
      window: "days",
      days: 2,
    });
    expect(f.mock.calls[0][1]).toEqual({
      headers: { "Pool-Auth-Token": "tok-123456" },
    });
    expect(s.hashrate).toBe(7e12);
    expect(s.hashrate24h).toBe(6e12);
    expect(s.earnedSats).toBe(1234);
    expect(s.balanceSats).toBe(100000);
    expect(s.username).toBe("satoshi");
    expect(s.workers[0]).toEqual({
      name: "hashu",
      hashrate: 5e12,
      lastShare: 1796144000,
    });
    expect(s.workers[1].name).toBe("bare");
    expect(s.lastShare).toBe(1796144000);
  });

  it("reports a refused token as an auth error", async () => {
    const f = routes({
      "/accounts/": () => new Response("no", { status: 403 }),
    });
    await expect(fetchBraiins("tok-123456", f)).rejects.toMatchObject({
      code: "auth",
    });
  });

  it("reports other failures by kind", async () => {
    await expect(
      fetchBraiins(
        "tok",
        routes({ "/accounts/": () => new Response("x", { status: 500 }) })
      )
    ).rejects.toMatchObject({ code: "http" });
    await expect(
      fetchBraiins(
        "tok",
        routes({ "/accounts/": () => new Response("not json") })
      )
    ).rejects.toMatchObject({ code: "format" });
    await expect(
      fetchBraiins(
        "tok",
        vi.fn(async () => {
          throw new TypeError("Failed to fetch");
        }) as any
      )
    ).rejects.toMatchObject({ code: "blocked" });
    await expect(
      fetchBraiins("tok", routes({ "/accounts/": () => json({}) }))
    ).rejects.toMatchObject({ code: "format" });
  });
});

describe("fetchPoolStats", () => {
  it("picks the reader by provider", async () => {
    const f = routes({
      "/api/client/": () => json({ workers: [] }),
      "/accounts/profile/": () => json({ btc: { hash_rate_5m: 1 } }),
      "/accounts/workers/": () => json({}),
      "/user_hashrate/": () => json({ error: "x" }),
      "/user_hashrate_full/": () => json({}),
      "/earnpay/": () => json({}),
      "/statsnap/": () => json({}),
    });
    await fetchPoolStats(
      { id: "a", provider: "public-pool", address: ADDR },
      f
    );
    await fetchPoolStats({ id: "b", provider: "braiins", token: "t" }, f);
    await fetchPoolStats({ id: "c", provider: "ocean", address: ADDR }, f);
    const urls = f.mock.calls.map((c: any[]) => c[0]).join(" ");
    expect(urls).toContain("public-pool.io");
    expect(urls).toContain("pool.braiins.com");
    expect(urls).toContain("api.ocean.xyz");
  });
});

describe("TiH sent to each pool", () => {
  const ocean = "stratum+tcp://mine.ocean.xyz:3334";
  const pp = "stratum+tcp://public-pool.io:21496";
  const braiins = "stratum+ssl://stratum.braiins.com:3443";
  const entries = [
    // reported per pool by the mine, after a failover
    {
      poolUrl: ocean,
      workerName: `${ADDR}.hashu`,
      chargedTih: 3000,
      active: false,
      poolTih: [
        { pool_url: ocean, worker_name: `${ADDR}.hashu`, tih: 2000 },
        { pool_url: pp, worker_name: `${ADDR}.hashu`, tih: 1000 },
        { pool_url: pp, worker_name: `${ADDR}.hashu`, tih: 0 },
      ],
    },
    // finished, never reported: counts what delivery cost
    {
      poolUrl: "stratum+tcp://mine.ocean.xyz:3335",
      workerName: `${ADDR}.hashu`,
      chargedTih: 1024,
      active: false,
      poolTih: [],
    },
    // still running, reported so far
    {
      poolUrl: braiins,
      workerName: "satoshi.hashu",
      chargedTih: null,
      active: true,
      poolTih: [{ pool_url: braiins, worker_name: "satoshi.hashu", tih: 512 }],
    },
    // still running, nothing reported: not counted yet
    {
      poolUrl: ocean,
      workerName: `${OTHER}.x`,
      chargedTih: null,
      active: true,
      poolTih: [],
    },
  ];

  it("sums by pool host and worker, largest first", () => {
    const rows = tihSentByPool(entries);
    expect(rows).toEqual([
      {
        host: "mine.ocean.xyz",
        poolUrl: ocean,
        workerName: `${ADDR}.hashu`,
        tih: 3024,
        redemptions: 2,
        active: false,
      },
      {
        host: "public-pool.io",
        poolUrl: pp,
        workerName: `${ADDR}.hashu`,
        tih: 1000,
        redemptions: 1,
        active: false,
      },
      {
        host: "stratum.braiins.com",
        poolUrl: braiins,
        workerName: "satoshi.hashu",
        tih: 512,
        redemptions: 1,
        active: true,
      },
    ]);
    expect(tihSentByPool(undefined as any)).toEqual([]);
  });

  it("matches rows to a pool card", () => {
    const rows = tihSentByPool(entries);
    const sum = (r: { tih: number }[]) => r.reduce((s, x) => s + x.tih, 0);
    expect(
      sum(sentToAccount(rows, { id: "1", provider: "ocean", address: ADDR }))
    ).toBe(3024);
    expect(
      sum(sentToAccount(rows, { id: "1", provider: "ocean", address: OTHER }))
    ).toBe(0);
    expect(
      sum(
        sentToAccount(rows, {
          id: "2",
          provider: "public-pool",
          address: ADDR,
        })
      )
    ).toBe(1000);
    const b = { id: "3", provider: "braiins" as const, token: "t" };
    expect(sum(sentToAccount(rows, b))).toBe(512);
    expect(sum(sentToAccount(rows, b, "SATOSHI"))).toBe(512);
    expect(sum(sentToAccount(rows, b, "someone"))).toBe(0);
  });
});

describe("Rigly Block Party", () => {
  const PRE = RIGLY_BLOCK_PARTY_PREFIX;
  const POOL = "stratum+tcp://solo.ckpool.org:3333";
  const party = (workers: any[]) =>
    json({
      status: "success",
      data: {
        overview: { hashrate5m: "420T", workers: 43 },
        workers,
      },
    });
  const me = {
    workername: `${PRE}.${ADDR}`,
    alliance_miner_id: ADDR,
    hashrate_5m_th: 5.6,
    hashrate_5m_display: "5.58T",
    percentage: 1.33,
    reward_share_btc: 0.0419,
    hashrate_1d: "2.66T",
    lastshare: 1796273535,
    shares: 25600,
    bestever: 8273145419,
  };

  it("reads ckpool rate strings", () => {
    expect(parseCkRate("709G")).toBe(709e9);
    expect(parseCkRate("2.33P")).toBeCloseTo(2.33e15);
    expect(parseCkRate("10.8K")).toBeCloseTo(10800);
    expect(parseCkRate("0")).toBe(0);
    expect(parseCkRate("12")).toBe(12);
    expect(parseCkRate("fast")).toBe(0);
    expect(parseCkRate(undefined)).toBe(0);
  });

  it("is read by payout address, with no worker label", () => {
    expect(needsAddress("rigly")).toBe(true);
    expect(hasWorkerLabel("rigly")).toBe(false);
    expect(hasWorkerLabel("ocean")).toBe(true);
    expect(riglyWorkerName(` ${ADDR} `)).toBe(`${PRE}.${ADDR}`);
    expect(poolName("rigly")).toBe("Rigly Block Party");
    expect(
      poolDashboardUrl({ id: "r", provider: "rigly", address: ADDR })
    ).toBe("https://blockparty.rigly.io/");
    expect(validatePoolAccount({ provider: "rigly", address: ADDR })).toBe(
      null
    );
    expect(validatePoolAccount({ provider: "rigly", address: "x" })).toBe(
      "address"
    );
  });

  it("prefills from a Block Party redemption setting", () => {
    expect(
      accountFromPoolSetting("rigly-block-party", `${PRE}.${ADDR}`)
    ).toEqual({ provider: "rigly", address: ADDR, worker: "" });
    expect(accountFromPoolSetting("rigly-block-party", `${PRE}.nope`)).toBe(
      null
    );
    expect(
      accountFromPoolSetting("rigly-block-party", `${OTHER}.${ADDR}`)
    ).toBe(null);
  });

  it("finds this address's worker and its share of the party", async () => {
    const f = routes({
      "blockparty.rigly.io": () =>
        party([
          { workername: `${PRE}.${OTHER}`, hashrate_5m_display: "400T" },
          { ...me, workername: me.workername.toUpperCase() },
        ]),
    });
    const s = await fetchRigly(ADDR, f);
    expect(f.mock.calls[0][0]).toBe(
      "https://blockparty.rigly.io/api/auctions/get-ck-workers"
    );
    expect(s.hashrate).toBeCloseTo(5.58e12);
    expect(s.hashrate24h).toBeCloseTo(2.66e12);
    expect(s.workers).toEqual([
      { name: ADDR, hashrate: s.hashrate, lastShare: 1796273535 },
    ]);
    expect(s.bestDifficulty).toBe(8273145419);
    expect(s.counted).toEqual({ tih: 100, scope: "worker", window: "all" });
    expect(s.party).toEqual({
      hashrate: 420e12,
      miners: 43,
      sharePct: 1.33,
      rewardSats: 4_190_000,
    });
    expect(s.empty).toBeUndefined();
  });

  it("falls back to whole TH/s and leaves out a zero count", async () => {
    const f = routes({
      "rigly.io": () =>
        party([{ workername: `${PRE}.${ADDR}`, hashrate_5m_th: 2 }]),
    });
    const s = await fetchRigly(ADDR, f);
    expect(s.hashrate).toBe(2e12);
    expect(s.counted).toBeUndefined();
    expect(s.lastShare).toBeUndefined();
    expect(s.bestDifficulty).toBeUndefined();
  });

  it("is empty when the address isn't in the party", async () => {
    const s = await fetchRigly(
      ADDR,
      routes({
        "rigly.io": () =>
          json({ data: { workers: [{ workername: `${PRE}.${OTHER}` }] } }),
      })
    );
    expect(s.empty).toBe(true);
    expect(s.workers).toEqual([]);
    expect(s.party).toEqual({
      hashrate: 0,
      miners: 1,
      sharePct: 0,
      rewardSats: 0,
    });
  });

  it("reports an unexpected answer as a format error", async () => {
    await expect(
      fetchRigly(ADDR, routes({ "rigly.io": () => json({ status: "x" }) }))
    ).rejects.toMatchObject({ code: "format" });
  });

  it("is picked by fetchPoolStats", async () => {
    const f = routes({ "rigly.io": () => party([me]) });
    const s = await fetchPoolStats(
      { id: "r", provider: "rigly", address: ADDR },
      f
    );
    expect(s.party?.miners).toBe(43);
  });

  it("matches only Block Party redemptions to its card", () => {
    const rows = tihSentByPool([
      {
        poolUrl: POOL,
        workerName: `${PRE}.${ADDR}`,
        chargedTih: 3000,
        active: false,
        poolTih: [],
      },
      // plain solo.ckpool to the same address is not the party
      {
        poolUrl: POOL,
        workerName: `${ADDR}.hashu`,
        chargedTih: 5000,
        active: false,
        poolTih: [],
      },
      {
        poolUrl: POOL,
        workerName: `${PRE}.${OTHER}`,
        chargedTih: 7000,
        active: false,
        poolTih: [],
      },
    ]);
    expect(providerForPoolUrl(POOL)).toBe(null);
    const got = sentToAccount(rows, {
      id: "r",
      provider: "rigly",
      address: ADDR,
    });
    expect(got.map((r) => r.tih)).toEqual([3000]);
    expect(
      sentToAccount(rows, { id: "o", provider: "ocean", address: ADDR })
    ).toEqual([]);
  });
});

describe("auto pool cards", () => {
  const OCEAN_URL = "stratum+tcp://mine.ocean.xyz:3334";
  const CK = "stratum+tcp://solo.ckpool.org:3333";
  const BRAIINS_URL = "stratum+ssl://stratum.braiins.com:3443";
  const ADDR2 = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
  const PRE = RIGLY_BLOCK_PARTY_PREFIX;
  const row = (poolUrl: string, workerName: string, chargedTih: number) => ({
    poolUrl,
    workerName,
    chargedTih,
    active: false,
    poolTih: [],
  });
  const rows = () =>
    tihSentByPool([
      row(OCEAN_URL, `${ADDR}.hashu`, 3000),
      row(OCEAN_URL, `${ADDR}.rig2`, 5000),
      row(OCEAN_URL, `${ADDR2}.hashu`, 1024),
      row(CK, `${PRE}.${ADDR}`, 2048),
      row(CK, `${ADDR}.solo`, 4096),
      row(BRAIINS_URL, "alice.hashu", 6000),
      row("stratum+tcp://btc.f2pool.com:1314", "bob.1", 1500),
      row("stratum+tcp://pool.example.org:3333", "x.1", 1100),
      row("stratum+tcp://pool.example.org:3333", "y.2", 1200),
    ]);

  it("groups what was sent by pool and payout address, largest first", () => {
    const cards = autoPoolCards(rows(), []);
    expect(cards.map((c) => [c.key, c.tih])).toEqual([
      [`ocean:${ADDR}`, 8000],
      ["host:stratum.braiins.com", 6000],
      ["host:solo.ckpool.org", 4096],
      ["host:pool.example.org", 2300],
      [`rigly:${ADDR}`, 2048],
      ["host:btc.f2pool.com", 1500],
      [`ocean:${ADDR2}`, 1024],
    ]);
    const ocean = cards[0];
    expect(ocean).toMatchObject({
      name: "OCEAN",
      provider: "ocean",
      owner: ADDR,
      workers: [`${ADDR}.rig2`, `${ADDR}.hashu`],
      redemptions: 2,
      setup: { provider: "ocean", address: ADDR, worker: "rig2" },
    });
    const braiins = cards[1];
    expect(braiins).toMatchObject({
      name: "Braiins Pool",
      provider: "braiins",
      owner: "alice",
      setup: null,
    });
    expect(cards[2]).toMatchObject({ provider: null, setup: null });
    expect(cards[2].name).toBe("solo.ckpool.org");
    expect(cards[3]).toMatchObject({
      name: "pool.example.org",
      workers: ["y.2", "x.1"],
    });
    expect(cards[4]).toMatchObject({
      name: "Rigly Block Party",
      provider: "rigly",
      setup: { provider: "rigly", address: ADDR },
    });
    expect(cards[4].setup).not.toHaveProperty("worker");
    expect(cards[5].name).toBe("F2Pool");
  });

  it("leaves out what a card the user added shows, and hidden cards", () => {
    const cards = autoPoolCards(
      rows(),
      [
        { id: "a", provider: "ocean", address: ADDR },
        { id: "b", provider: "rigly", address: ADDR },
        { id: "c", provider: "braiins", token: "tok-123456" },
      ],
      ["host:btc.f2pool.com"]
    );
    expect(cards.map((c) => c.key)).toEqual([
      "host:solo.ckpool.org",
      "host:pool.example.org",
      `ocean:${ADDR2}`,
    ]);
  });

  it("marks a pool still being delivered to, and skips empty input", () => {
    const sent = tihSentByPool([
      {
        poolUrl: OCEAN_URL,
        workerName: `${ADDR}.hashu`,
        chargedTih: null,
        active: true,
        poolTih: [
          { pool_url: OCEAN_URL, worker_name: `${ADDR}.hashu`, tih: 50 },
        ],
      },
    ]);
    expect(autoPoolCards(sent, [])[0].active).toBe(true);
    expect(autoPoolCards(undefined as any, undefined as any)).toEqual([]);
    expect(
      autoPoolCards([{ ...sent[0], tih: 0 }], [], undefined as any)
    ).toEqual([]);
  });

  it("names an unknown host by itself", () => {
    expect(poolNameForHost("mine.ocean.xyz")).toBe("OCEAN");
    expect(poolNameForHost("nowhere.example")).toBe("nowhere.example");
  });

  it("names a redemption's pool for sentences", () => {
    const CK = "stratum+tcp://solo.ckpool.org:3333";
    const addr = "bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh";
    expect(poolDisplayName("stratum+ssl://stratum.braiins.com:3443")).toBe(
      "Braiins Pool"
    );
    expect(poolDisplayName("stratum+tcp://mine.ocean.xyz:3334", addr)).toBe(
      "OCEAN"
    );
    expect(poolDisplayName(CK, `${RIGLY_BLOCK_PARTY_PREFIX}.${addr}`)).toBe(
      "Rigly Block Party"
    );
    expect(poolDisplayName(CK, addr)).toBe("solo.ckpool.org");
    expect(
      poolDisplayName("stratum+tcp://pool.hashpool.dev:34255", "k", [
        {
          mintUrl: "https://mint.hashpool.dev",
          host: "pool.hashpool.dev",
          port: 34255,
        },
      ])
    ).toBe("Hashpool");
    expect(poolDisplayName("stratum+tcp://pool.example:3333")).toBe(
      "pool.example"
    );
    expect(poolDisplayName("")).toBe("");
    expect(poolDisplayName(undefined as any)).toBe("");
  });
});

describe("default pool from pool cards", () => {
  const CK = "stratum+tcp://solo.ckpool.org:3333";
  const OCEAN_URL = "stratum+tcp://mine.ocean.xyz:3334";
  const row = (poolUrl: string, workerName: string, tih: number) => ({
    host: poolHost(poolUrl),
    poolUrl,
    workerName,
    tih,
    redemptions: 1,
    active: false,
  });
  const rigly = `${RIGLY_BLOCK_PARTY_PREFIX}.${ADDR}`;

  it("reads the account before the dot, but after it for Rigly", () => {
    expect(workerParts(OCEAN_URL, `${ADDR}.rig1`)).toEqual({
      account: ADDR,
      label: "rig1",
    });
    expect(workerParts(CK, rigly)).toEqual({ account: ADDR, label: "" });
    // solo.ckpool with an ordinary label: account first
    expect(workerParts(CK, `${ADDR}.solo`)).toEqual({
      account: ADDR,
      label: "solo",
    });
  });

  it("groups a card's workers by account, most TiH first", () => {
    const groups = cardAccounts([
      row("stratum+tcp://btc.viabtc.io:3333", "alice.a", 10),
      row("stratum+tcp://btc.viabtc.io:3333", "bob.x", 50),
      row("stratum+tcp://btc.viabtc.io:3333", "alice.b", 30),
      row("stratum+tcp://btc.viabtc.io:3333", "alice.c", 0),
    ]);
    expect(groups.map((g) => [g.account, g.tih])).toEqual([
      ["bob", 50],
      ["alice", 40],
    ]);
    expect(groups[1].workers.map((w) => w.label)).toEqual(["b", "a"]);
    expect(cardAccounts(undefined as any)).toEqual([]);
  });

  it("maps a pool and worker to the pool picker's choice", () => {
    expect(poolChoiceFor(CK, rigly)).toEqual({
      poolId: RIGLY_BLOCK_PARTY_ID,
      poolUrl: "",
      workerName: rigly,
    });
    expect(poolChoiceFor(CK, ` ${ADDR}.solo `)).toEqual({
      poolId: "ckpool-solo",
      poolUrl: "",
      workerName: `${ADDR}.solo`,
    });
    // an old port still picks the preset (its current URL)
    expect(
      poolChoiceFor("stratum+tcp://public-pool.io:21496", ADDR).poolId
    ).toBe("public-pool");
    // a Hashpool mine's stratum is that mine, not a typed-in URL
    const HPS = [
      { mintUrl: "https://mint.hp", host: "stratum.hp", port: 34256 },
    ];
    expect(
      poolChoiceFor("stratum+tcp://stratum.hp:34256 ", "02ab.hashu", HPS)
    ).toEqual({
      poolId: "hashpool:https://mint.hp",
      poolUrl: "stratum+tcp://stratum.hp:34256",
      workerName: "02ab.hashu",
    });
    expect(poolChoiceFor("stratum+tcp://stratum.hp:34256", "w").poolId).toBe(
      OTHER_POOL_ID
    );
    expect(
      poolChoiceFor("stratum+tcp://pool.example.com:3333 ", "me.x")
    ).toEqual({
      poolId: OTHER_POOL_ID,
      poolUrl: "stratum+tcp://pool.example.com:3333",
      workerName: "me.x",
    });
    expect(poolChoiceFor(undefined as any, undefined as any).poolId).toBe(
      OTHER_POOL_ID
    );
  });

  it("builds a choice from a card the wallet hasn't redeemed to", () => {
    expect(
      accountPoolChoice({ id: "a", provider: "ocean", address: ADDR })
    ).toEqual({ poolId: "ocean", poolUrl: "", workerName: ADDR });
    // the card's highlighted label isn't added: the mine labels it
    expect(
      accountPoolChoice({
        id: "a",
        provider: "public-pool",
        address: ADDR,
        worker: "rig",
      })?.workerName
    ).toBe(ADDR);
    expect(
      accountPoolChoice({ id: "a", provider: "rigly", address: ADDR })
    ).toEqual({ poolId: RIGLY_BLOCK_PARTY_ID, poolUrl: "", workerName: rigly });
    expect(accountPoolChoice({ id: "a", provider: "rigly" })?.workerName).toBe(
      `${RIGLY_BLOCK_PARTY_PREFIX}.`
    );
    expect(
      accountPoolChoice({ id: "b", provider: "braiins", token: "t" })
    ).toBe(null);
    expect(
      accountPoolChoice({ id: "b", provider: "braiins", token: "t" }, "asher")
    ).toEqual({ poolId: "braiins", poolUrl: "", workerName: "asher" });
  });

  it("tells whether settings send to a pool and worker", () => {
    const s = {
      hashuPoolId: "ocean",
      hashuPoolUrl: "",
      hashuWorkerName: `${ADDR}.Hashu`,
    };
    expect(isDefaultPool(s, OCEAN_URL, ` ${ADDR}.hashu`)).toBe(true);
    expect(isDefaultPool(s, OCEAN_URL, `${ADDR}.rig`)).toBe(false);
    expect(isDefaultPool(s, CK, `${ADDR}.hashu`)).toBe(false);
    expect(
      isDefaultPool(
        { hashuPoolId: OTHER_POOL_ID, hashuPoolUrl: "", hashuWorkerName: "" },
        "",
        ""
      )
    ).toBe(false);
    expect(
      isDefaultPool(
        {
          hashuPoolId: OTHER_POOL_ID,
          hashuPoolUrl: undefined as any,
          hashuWorkerName: undefined as any,
        },
        "",
        ""
      )
    ).toBe(false);
  });

  it("saves a choice like moving its card to the top: the old pool becomes backup 1", () => {
    const s = {
      hashuPoolId: "ocean",
      hashuPoolUrl: "",
      hashuWorkerName: `${ADDR}.hashu`,
      hashuWorkerPassword: "pw",
      hashuFallbackPools: [
        {
          poolId: "ckpool-solo",
          poolUrl: "",
          workerName: `${ADDR}.solo`,
          workerPassword: "",
        },
        {
          poolId: OTHER_POOL_ID,
          poolUrl: "stratum+tcp://pool.example.com:3333",
          workerName: "me.x",
          workerPassword: "",
        },
      ],
    };
    setDefaultPool(s, {
      poolId: "ocean",
      poolUrl: "",
      workerName: `${ADDR}.b`,
    });
    expect(s.hashuWorkerPassword).toBe("pw");
    // the worker it replaces is backup 1 now, with its password
    expect(s.hashuFallbackPools.map((b) => b.workerName)).toEqual([
      `${ADDR}.hashu`,
      `${ADDR}.solo`,
      "me.x",
    ]);
    expect(s.hashuFallbackPools[0].workerPassword).toBe("pw");
    setDefaultPool(s, poolChoiceFor(CK, `${ADDR}.SOLO`));
    expect(s).toMatchObject({
      hashuPoolId: "ckpool-solo",
      hashuPoolUrl: "",
      hashuWorkerName: `${ADDR}.SOLO`,
      hashuWorkerPassword: "",
    });
    // the backup that moved up leaves the backups; at most 3 stay
    expect(s.hashuFallbackPools.map((b) => b.workerName)).toEqual([
      `${ADDR}.b`,
      `${ADDR}.hashu`,
      "me.x",
    ]);
    // picking the main pool again changes nothing
    const before = s.hashuFallbackPools;
    setDefaultPool(s, poolChoiceFor(CK, `${ADDR}.solo`));
    expect(s.hashuFallbackPools).toBe(before);
    // no backups saved at all
    const bare: any = {
      hashuPoolId: OTHER_POOL_ID,
      hashuPoolUrl: undefined,
      hashuWorkerName: "",
      hashuWorkerPassword: "",
      hashuFallbackPools: undefined,
    };
    setDefaultPool(bare, { poolId: "ocean", poolUrl: "", workerName: ADDR });
    expect(bare.hashuFallbackPools).toBeUndefined();
    expect(bare.hashuPoolId).toBe("ocean");
    const nb: any = {
      ...bare,
      hashuFallbackPools: [{ poolId: "x", workerName: "y" }],
    };
    setDefaultPool(nb, { poolId: "ocean", poolUrl: "", workerName: ADDR });
    expect(nb.hashuFallbackPools).toHaveLength(1);
  });

  it("names a choice by its preset, else its host", () => {
    expect(choiceName(poolChoiceFor(CK, rigly))).toBe("Rigly Block Party");
    expect(choiceName({ poolId: "ocean", poolUrl: "", workerName: "" })).toBe(
      "OCEAN"
    );
    expect(
      choiceName({
        poolId: OTHER_POOL_ID,
        poolUrl: "stratum+tcp://pool.example.com:3333",
        workerName: "",
      })
    ).toBe("pool.example.com");
    expect(
      choiceName({ poolId: OTHER_POOL_ID, poolUrl: "nope", workerName: "" })
    ).toBe("nope");
    expect(choiceUrl({ poolId: "ocean", poolUrl: "", workerName: "" })).toBe(
      OCEAN_URL
    );
  });

  it("keeps each auto card's own rows", () => {
    const cards = autoPoolCards(
      [
        row(CK, rigly, 20),
        row(CK, `${ADDR}.solo`, 5),
        row(CK, `${ADDR}.s2`, 9),
      ],
      []
    );
    expect(cards.map((c) => [c.key, c.sent.map((r) => r.workerName)])).toEqual([
      [`rigly:${ADDR}`, [rigly]],
      ["host:solo.ckpool.org", [`${ADDR}.s2`, `${ADDR}.solo`]],
    ]);
  });
});

describe("realized hash price inputs", () => {
  const OCEAN_URL = "stratum+tcp://mine.ocean.xyz:3334";
  const local = (y: number, mo: number, d: number, h = 0, mi = 0, se = 0) =>
    Math.floor(new Date(y, mo - 1, d, h, mi, se).getTime() / 1000);

  it("reads history dates as local time", () => {
    expect(historySeconds("2026-12-01 10:00:00")).toBe(local(2026, 12, 1, 10));
    expect(historySeconds("2026-12-01T10:05")).toBe(local(2026, 12, 1, 10, 5));
    expect(historySeconds("yesterday")).toBe(0);
    expect(historySeconds(undefined)).toBe(0);
  });

  it("keeps the earliest redemption start per pool row", () => {
    const rows = tihSentByPool([
      {
        poolUrl: OCEAN_URL,
        workerName: `${ADDR}.hashu`,
        chargedTih: 10,
        active: false,
        poolTih: [],
        date: "2026-12-03 00:00:00",
      },
      {
        poolUrl: OCEAN_URL,
        workerName: `${ADDR}.hashu`,
        chargedTih: 10,
        active: false,
        poolTih: [],
        date: "2026-12-02 00:00:00",
      },
      {
        poolUrl: OCEAN_URL,
        workerName: `${ADDR}.hashu`,
        chargedTih: 10,
        active: false,
        poolTih: [],
      },
    ]);
    expect(rows[0].since).toBe(local(2026, 12, 2));
    expect(sentSince(rows)).toBe(local(2026, 12, 2));
    expect(sentSince([])).toBeUndefined();
    expect(sentSince([{ ...rows[0], since: undefined }])).toBeUndefined();
  });

  it("lists each redemption's TiH at one host with when it ran", () => {
    const now = local(2026, 12, 6);
    const spans = sentSpans(
      [
        {
          poolUrl: OCEAN_URL,
          workerName: "w",
          chargedTih: null,
          active: true,
          poolTih: [
            { pool_url: OCEAN_URL, worker_name: "w", tih: 5 },
            {
              pool_url: "stratum+tcp://other.example:1",
              worker_name: "w",
              tih: 7,
            },
            { pool_url: OCEAN_URL, worker_name: "w", tih: 0 },
          ],
          date: "2026-12-05 00:00:00",
        },
        {
          poolUrl: OCEAN_URL,
          workerName: "w",
          chargedTih: 8,
          active: false,
          poolTih: [],
          date: "2026-12-01 00:00:00",
          paidDate: "2026-12-02 00:00:00",
        },
        // finished, no paid date: an instant
        {
          poolUrl: OCEAN_URL,
          workerName: "w",
          chargedTih: 3,
          active: false,
          poolTih: [],
          date: "2026-12-03 00:00:00",
        },
        // no date, other host, nothing charged: left out
        {
          poolUrl: OCEAN_URL,
          workerName: "w",
          chargedTih: 3,
          active: false,
          poolTih: [],
        },
        {
          poolUrl: "stratum+tcp://other.example:1",
          workerName: "w",
          chargedTih: 3,
          active: false,
          poolTih: [],
          date: "2026-12-03 00:00:00",
        },
        {
          poolUrl: OCEAN_URL,
          workerName: "w",
          chargedTih: null,
          active: true,
          poolTih: [],
          date: "2026-12-03 00:00:00",
        },
      ],
      "MINE.ocean.xyz",
      now
    );
    expect(spans).toEqual([
      { from: local(2026, 12, 5), to: now, tih: 5 },
      { from: local(2026, 12, 1), to: local(2026, 12, 2), tih: 8 },
      { from: local(2026, 12, 3), to: local(2026, 12, 3), tih: 3 },
    ]);
    expect(sentSpans(undefined as any, "x")).toEqual([]);
  });

  it("prices sats over TiH in msat per PiH, or nothing", () => {
    expect(realizedMsatPerPih(100, 2048)).toBe(50_000);
    expect(realizedMsatPerPih(0, 2048)).toBeNull();
    expect(realizedMsatPerPih(100, 0)).toBeNull();
  });

  it("sums OCEAN's credits and payouts from a time on", () => {
    const from = Date.parse("2026-12-01T00:00:00Z") / 1000;
    expect(
      oceanSince(
        {
          result: {
            earnings: [
              { ts: "2026-11-30T23:59:59", satoshis_net_earned: 500 },
              { ts: "2026-12-02T00:00:00", satoshis_net_earned: 30 },
              { ts: "2026-12-03T00:00:00Z", satoshis_net_earned: "12" },
            ],
            payouts: [
              {
                ts: "2026-11-30T00:00:00",
                on_chain_txid: "a".repeat(64),
                total_satoshis_net_paid: 400,
              },
              {
                ts: "2026-12-04T00:00:00",
                on_chain_txid: "b".repeat(64),
                total_satoshis_net_paid: 40,
              },
            ],
          },
        },
        from
      )
    ).toEqual({ from, earnedSats: 42, paidSats: 40 });
    expect(oceanSince(null, from)).toEqual({
      from,
      earnedSats: 0,
      paidSats: 0,
    });
  });

  it("asks OCEAN for earnings since a time when given one", async () => {
    const urls: string[] = [];
    const f = vi.fn(async (url: string) => {
      urls.push(url);
      if (/\/earnpay\/[^/]+\/\d+\/\d+$/.test(url))
        return json({
          result: {
            earnings: [{ ts: "2026-12-02T00:00:00", satoshis_net_earned: 9 }],
          },
        });
      return json({ error: "no" });
    }) as any;
    const from = Date.parse("2026-12-01T00:00:00Z") / 1000;
    const s = await fetchPoolStats(
      { id: "x", provider: "ocean", address: ADDR },
      f,
      from + 0.5
    );
    expect(s.sinceSent).toEqual({ from, earnedSats: 9, paidSats: 0 });
    expect(urls.some((u) => u.includes(`/earnpay/${ADDR}/${from}/`))).toBe(
      true
    );
    const without = await fetchOcean(ADDR, "", f);
    expect(without.sinceSent).toBeUndefined();
  });
});

describe("Hashpool stratum cards", () => {
  const HP = {
    mintUrl: "https://mint.hashpool.dev",
    host: "stratum.hashpool.dev",
    port: 34256,
  };
  const sent = {
    host: "stratum.hashpool.dev",
    poolUrl: "stratum+tcp://stratum.hashpool.dev:34256",
    workerName: "02ab.hashu",
    tih: 4096,
    redemptions: 1,
    active: false,
  } as any;

  it("ties the stratum's card to its mine", () => {
    const cards = withHashpoolCards(autoPoolCards([sent], []), [HP]);
    expect(cards).toHaveLength(1);
    expect(cards[0].mintUrl).toBe(HP.mintUrl);
    expect(cards[0].name).toBe(HASHPOOL_NAME);
    expect(cards[0].tih).toBe(4096);
  });

  it("adds an empty card for a mine nothing was sent to, unless hidden", () => {
    const cards = withHashpoolCards([], [HP]);
    expect(cards).toEqual([
      expect.objectContaining({
        key: "host:stratum.hashpool.dev",
        poolUrl: "stratum+tcp://stratum.hashpool.dev:34256",
        mintUrl: HP.mintUrl,
        tih: 0,
        sent: [],
      }),
    ]);
    expect(withHashpoolCards([], [HP], ["host:stratum.hashpool.dev"])).toEqual(
      []
    );
    // other pools' cards are left as they are
    const other = autoPoolCards(
      [{ ...sent, host: "x.example", poolUrl: "stratum+tcp://x.example:3333" }],
      []
    );
    expect(withHashpoolCards(other, [])[0].mintUrl).toBeUndefined();
  });
});

describe("Custom pool cards", () => {
  const URL = "stratum+tcp://pool.example:3333";
  it("adds an empty card for a pool added by its stratum URL", () => {
    expect(withCustomPools([], [URL])).toEqual([
      expect.objectContaining({
        key: "host:pool.example",
        host: "pool.example",
        poolUrl: URL,
        name: "pool.example",
        provider: null,
        tih: 0,
        sent: [],
      }),
    ]);
  });
  it("keeps a card the pool already has, and hidden cards hidden", () => {
    const sent = {
      host: "pool.example",
      poolUrl: URL,
      workerName: "me.hashu",
      tih: 2048,
      redemptions: 1,
      active: false,
    } as any;
    const cards = withCustomPools(autoPoolCards([sent], []), [URL]);
    expect(cards).toHaveLength(1);
    expect(cards[0].tih).toBe(2048);
    expect(withCustomPools([], [URL], ["host:pool.example"])).toEqual([]);
    expect(withCustomPools([], ["not a url"])).toEqual([]);
  });
  it("names a known pool by its preset", () => {
    const [c] = withCustomPools([], ["stratum+tcp://btc.viabtc.io:3333"]);
    expect(c.name).toBe("ViaBTC");
  });
});

describe("cardWorkerAt", () => {
  const braiins = "stratum+ssl://stratum.braiins.com:3443";
  it("gives the first card's worker at the pool's host", async () => {
    const { cardWorkerAt } = await import("src/js/pool-accounts");
    const cards = [
      { choice: null },
      { choice: { poolId: "ocean", poolUrl: "", workerName: "bc1q.x" } },
      { choice: { poolId: "braiins", poolUrl: "", workerName: " " } },
      { choice: { poolId: "braiins", poolUrl: "", workerName: "alice.rig" } },
      { choice: { poolId: "braiins", poolUrl: "", workerName: "bob" } },
    ];
    expect(cardWorkerAt(cards, braiins)).toBe("alice.rig");
    expect(cardWorkerAt(cards, "stratum+tcp://other.example:3333")).toBe("");
    expect(cardWorkerAt(cards, "")).toBe("");
  });
});
