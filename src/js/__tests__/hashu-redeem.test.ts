import { describe, expect, it, vi } from "vitest";
import {
  pausedSecondsLeft,
  hashingMs,
  balanceRedeemEta,
  POOL_PRESETS,
  fallbackPoolsFor,
  hashrateRequest,
  isStratumUrl,
  poolListed,
  parseHashrateRequest,
  redemptionId,
  redemptionUrl,
  redemptionEntries,
  redemptionsByPool,
  type RedemptionEntry,
  poolLabel,
  redemptionActionUrl,
  stopHashFor,
  stopSecretFor,
  poolTihOf,
  samePoolTih,
  poolCheckUrl,
  poolCheckAllows,
  poolCheckClear,
  poolCheckKey,
  PLAIN_POOL_POLICIES,
  RIGLY_BLOCK_PARTY_ID,
  RIGLY_BLOCK_PARTY_PREFIX,
  workerInputFor,
  workerNameFor,
  workerNameValid,
  servingBackup,
} from "src/js/hashu-redeem";

describe("hashrate melt request", () => {
  it("serializes pool, worker, amount and nonce in the mint's field order", () => {
    expect(
      JSON.parse(
        hashrateRequest("stratum+tcp://h:1", "w", 1024, "", "n", [], "", "sig")
      ).pool_key_signature
    ).toBe("sig");
    const r = hashrateRequest(
      " stratum+tcp://mine.ocean.xyz:3334 ",
      " bc1qxyz.hashu ",
      4096,
      "",
      "00ff"
    );
    expect(r).toBe(
      '{"pool_url":"stratum+tcp://mine.ocean.xyz:3334","worker_name":"bc1qxyz.hashu","amount_tih":4096,"nonce":"00ff"}'
    );
    expect(parseHashrateRequest(r)?.worker_name).toBe("bc1qxyz.hashu");
  });

  it("includes a password only when given", () => {
    const r = JSON.parse(
      hashrateRequest("stratum+tcp://h:1", "w", 1024, " x ", "n")
    );
    expect(r.worker_password).toBe("x");
  });

  it("uses a fresh nonce each time", () => {
    const a = hashrateRequest("stratum+tcp://h:1", "w", 1024);
    const b = hashrateRequest("stratum+tcp://h:1", "w", 1024);
    expect(a).not.toBe(b);
  });

  it("rejects non-JSON requests", () => {
    expect(parseHashrateRequest("lnbc1...")).toBeNull();
    expect(parseHashrateRequest(undefined)).toBeNull();
  });
});

describe("backup pools", () => {
  it("adds fallback_pools after the nonce, only when there are some", () => {
    const r = hashrateRequest("stratum+tcp://h:1", "w", 1024, "", "n", [
      { pool_url: "stratum+tcp://b:2", worker_name: "w2" },
    ]);
    expect(r).toBe(
      '{"pool_url":"stratum+tcp://h:1","worker_name":"w","amount_tih":1024,"nonce":"n","fallback_pools":[{"pool_url":"stratum+tcp://b:2","worker_name":"w2"}]}'
    );
    expect(
      hashrateRequest("stratum+tcp://h:1", "w", 1, "", "n", [])
    ).not.toContain("fallback");
  });

  it("sends only complete saved backups, presets resolved, at most max", () => {
    const ocean = POOL_PRESETS.find((p) => p.id === "ocean")!;
    const out = fallbackPoolsFor(
      [
        {
          poolId: "ocean",
          poolUrl: "",
          workerName: " bc1q.b ",
          workerPassword: "",
        },
        {
          poolId: "other",
          poolUrl: "stratum+tcp://half",
          workerName: "w",
          workerPassword: "",
        },
        {
          poolId: "other",
          poolUrl: "stratum+ssl://b:443",
          workerName: "",
          workerPassword: "",
        },
        {
          poolId: "other",
          poolUrl: " stratum+ssl://c:443 ",
          workerName: "w3",
          workerPassword: " pw ",
        },
        {
          poolId: "other",
          poolUrl: "stratum+tcp://d:1",
          workerName: "w4",
          workerPassword: "",
        },
      ],
      2
    );
    expect(out).toEqual([
      { pool_url: ocean.url, worker_name: "bc1q.b" },
      {
        pool_url: "stratum+ssl://c:443",
        worker_name: "w3",
        worker_password: "pw",
      },
    ]);
    expect(fallbackPoolsFor(undefined)).toEqual([]);
  });
});

describe("pool URLs", () => {
  it("accepts stratum URLs only", () => {
    expect(isStratumUrl("stratum+tcp://btc.f2pool.com:1314")).toBe(true);
    expect(isStratumUrl("stratum+ssl://pool.example:443")).toBe(true);
    expect(isStratumUrl("https://pool.example")).toBe(false);
    expect(isStratumUrl("stratum+tcp://pool.example")).toBe(false);
  });

  it("accepts Stratum V2 URLs with an authority key", () => {
    const key = "9auqWEzQDVyd2oe1JVGFLMLHZtCo2FFqZwtKA5gd9xbuEu7PH72";
    expect(isStratumUrl(`stratum2+tcp://v2.stratum.braiins.com/${key}`)).toBe(
      true
    );
    expect(isStratumUrl(`stratum2+tcp://pool.example:3336/${key}`)).toBe(true);
    expect(isStratumUrl("stratum2+tcp://pool.example:3336")).toBe(false);
    expect(isStratumUrl("stratum2+tcp://pool.example:3336/0OIl")).toBe(false);
  });

  it("presets are all valid stratum URLs", () => {
    for (const p of POOL_PRESETS) expect(isStratumUrl(p.url)).toBe(true);
  });
});

describe("redemption id", () => {
  it("is the first 16 bytes of SHA-256(request), hex", async () => {
    // sha256("abc") = ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad
    expect(await redemptionId("abc")).toBe("ba7816bf8f01cfea414140de5dae2223");
    expect(redemptionUrl("https://mint.hashu.io/", "ab")).toBe(
      "https://mint.hashu.io/checkout/api/redemption/ab"
    );
  });
});

describe("resolvePoolUrl", () => {
  it("uses the preset's URL, else the custom one", async () => {
    const { resolvePoolUrl, POOL_PRESETS, OTHER_POOL_ID } = await import(
      "src/js/hashu-redeem"
    );
    expect(resolvePoolUrl("ocean", "ignored")).toBe(POOL_PRESETS[0].url);
    expect(
      resolvePoolUrl(OTHER_POOL_ID, " stratum+tcp://pool.example:3333 ")
    ).toBe("stratum+tcp://pool.example:3333");
  });
});

describe("new pool key priming", () => {
  const KEY = "02" + "ab".repeat(32);
  const prime = {
    pools: ["stratum.hp"],
    gateS: 300,
    maxHs: 2 ** 40,
    capFactor: 3,
    minTih: 1024,
  };
  const hp = [{ mintUrl: "https://mint.hp", host: "stratum.hp" }];

  it("applies to this wallet's Hashpool keys that haven't earned", async () => {
    const { primeApplies } = await import("src/js/hashu-redeem");
    const url = "stratum+tcp://Stratum.HP:34256";
    const no = () => false;
    expect(primeApplies(prime, url, `${KEY}.w`, hp, no, 1200)).toBe(prime);
    expect(primeApplies(null, url, `${KEY}.w`, hp, no, 1200)).toBeNull();
    expect(
      primeApplies(prime, "stratum+tcp://x:1", `${KEY}.w`, hp, no, 1200)
    ).toBeNull();
    expect(primeApplies(prime, url, `${KEY}.w`, [], no, 1200)).toBeNull();
    expect(primeApplies(prime, url, "asherp.w", hp, no, 1200)).toBeNull();
    const earned = (m: string, p: string) =>
      m === "https://mint.hp" && p === KEY;
    expect(primeApplies(prime, url, `${KEY}.w`, hp, earned, 1200)).toBeNull();
    // Smaller than the mine primes.
    expect(primeApplies(prime, url, `${KEY}.w`, hp, no, 1023)).toBeNull();
  });

  it("adds the unpaid minutes and runs no faster than the pool pays", async () => {
    const { estimateRedeemSeconds } = await import("src/js/hashu-redeem");
    const T = 2 ** 40;
    const d = { hashrate_hs: 100 * T, queue_tih: 0, open_redemptions: 0 };
    expect(estimateRedeemSeconds(1200, d)).toBe(12);
    // 1200 TiH at 3 TiH/s: 400 s, after the 300 s gate.
    expect(estimateRedeemSeconds(1200, d, prime)).toBe(700);
    // The mine's own finish curve is the base when it sends one.
    const curve = {
      ...d,
      finish_curve: [
        [1024, 20],
        [2048, 40],
      ] as [number, number][],
    };
    expect(estimateRedeemSeconds(1200, curve, prime)).toBe(700);
    expect(
      estimateRedeemSeconds(2048, { ...curve, hashrate_hs: T }, prime)
    ).toBe(300 + 2048 / 3);
    // Slower than the cap anyway: only the gate is added.
    expect(estimateRedeemSeconds(1200, { ...d, hashrate_hs: T }, prime)).toBe(
      1500
    );
  });
});

describe("redemption time estimates", () => {
  it("counts the queue ahead at the mint's hashrate", async () => {
    const { estimateRedeemSeconds } = await import("src/js/hashu-redeem");
    const d = { hashrate_hs: 2 ** 40, queue_tih: 100, open_redemptions: 1 };
    expect(estimateRedeemSeconds(1024, d)).toBe(1124);
    expect(estimateRedeemSeconds(1024, { ...d, hashrate_hs: 0 })).toBeNull();
  });

  it("takes at least the mine's shortest run, after the wait", async () => {
    const { estimateRedeemSeconds } = await import("src/js/hashu-redeem");
    const T = 2 ** 40;
    const d = {
      hashrate_hs: 100 * T,
      queue_tih: 0,
      open_redemptions: 1,
      start_in_s: 10,
      min_run_s: 300,
    };
    // Small: the mine spreads it over 5 min, after a 10 s wait.
    expect(estimateRedeemSeconds(1024, d)).toBe(310);
    // Big enough that every rig takes over 5 min: amount / hashrate.
    expect(estimateRedeemSeconds(60_000, d)).toBe(600);
    expect(estimateRedeemSeconds(60_000, { ...d, queue_tih: 6000 })).toBe(660);
    // Never falls as the amount grows.
    let last = 0;
    for (let a = 1024; a <= 100_000; a += 1024) {
      const s = estimateRedeemSeconds(a, d)!;
      expect(s).toBeGreaterThanOrEqual(last);
      last = s;
    }
    // Older mines: amount / hashrate only.
    expect(estimateRedeemSeconds(1024, { ...d, min_run_s: null })).toBe(10.24);
  });

  it("reads a new redemption's time off the mine's finish table", async () => {
    const { estimateRedeemSeconds } = await import("src/js/hashu-redeem");
    const d = {
      hashrate_hs: 2 ** 40,
      queue_tih: 100_000,
      open_redemptions: 1,
      start_in_s: 10,
      min_run_s: 300,
      finish_curve: [
        [1024, 600],
        [2048, 1000],
        [4096, 3000],
      ] as [number, number][],
    };
    expect(estimateRedeemSeconds(1024, d)).toBe(600);
    expect(estimateRedeemSeconds(512, d)).toBe(600);
    expect(estimateRedeemSeconds(1536, d)).toBe(800);
    expect(estimateRedeemSeconds(3072, d)).toBe(2000);
    // Past the table: today's math.
    expect(estimateRedeemSeconds(8192, d)).toBe(108_192);
    expect(estimateRedeemSeconds(1024, { ...d, finish_curve: [] })).toBe(
      101_024
    );
  });

  it("takes the mine's finish estimate for a running one", async () => {
    const { secondsLeft } = await import("src/js/hashu-redeem");
    const p = { state: "active", amount_tih: 2048, filled_tih: 1024 };
    expect(secondsLeft({ ...p, finish_in_s: 420 })).toBe(420);
    // Even while it waits its turn for a rig.
    expect(secondsLeft({ ...p, finish_in_s: 0 })).toBe(0);
    expect(secondsLeft({ ...p, filled_tih: 2048, finish_in_s: 5 })).toBeNull();
    // Without one and no rate: unknown.
    expect(secondsLeft({ ...p, finish_in_s: null })).toBeNull();
  });

  it("takes a redemption's rate over its last minute", async () => {
    const { trackRate, secondsLeft } = await import("src/js/hashu-redeem");
    const T = 2 ** 40;
    const track = {
      opened_ms: 0,
      points: [
        [0, 0],
        [60_000, 30 * T],
        [120_000, 90 * T],
      ] as [number, number][],
    };
    expect(trackRate(track, 120_000)).toBe(T);
    expect(
      secondsLeft({
        state: "active",
        amount_tih: 1114,
        filled_tih: 90,
        track,
        now_ms: 120_000,
      })
    ).toBe(1024);
    expect(
      secondsLeft({ state: "completed", amount_tih: 1, filled_tih: 1, track })
    ).toBeNull();
  });

  it("prefers the mine's rig rate, as its operator sees it", async () => {
    const { redemptionRate, secondsLeft } = await import("src/js/hashu-redeem");
    const T = 2 ** 40;
    const track = {
      opened_ms: 0,
      points: [
        [0, 0],
        [60_000, 60 * T],
      ] as [number, number][],
    };
    const p = {
      state: "active",
      amount_tih: 1024,
      filled_tih: 0,
      track,
      now_ms: 60_000,
    };
    // Delivered over the last minute: 1 TiH/s.
    expect(redemptionRate(p)).toBe(T);
    expect(redemptionRate({ ...p, rigs_hashrate_hs: null })).toBe(T);
    expect(redemptionRate({ ...p, rigs_hashrate_hs: 0 })).toBe(T);
    // The rigs on it now: 2 TiH/s, and the ETA goes by it.
    expect(redemptionRate({ ...p, rigs_hashrate_hs: 2 * T })).toBe(2 * T);
    expect(secondsLeft({ ...p, rigs_hashrate_hs: 2 * T })).toBe(512);
    // Neither: unknown.
    expect(redemptionRate({ ...p, track: null })).toBe(0);
    expect(secondsLeft({ ...p, track: null })).toBeNull();
    expect(secondsLeft({ ...p, track: null, rigs_hashrate_hs: 2 * T })).toBe(
      512
    );
    // In a chosen speed unit.
    const { formatHashrate } = await import("src/js/hashu-redeem");
    expect(formatHashrate(15.7e12, "TH/s", "en-US")).toBe("15.7 TH/s");
    expect(formatHashrate(15.7e12, "PiH/s", "en-US")).toBe("0.014 PiH/s");
    expect(formatHashrate(2 ** 40 * 5, "TiH/s", "en-US")).toBe("5 TiH/s");
    expect(formatHashrate(3e18, "EH/s", "en-US")).toBe("3 EH/s");
    // Auto scale stays in the unit's family.
    expect(formatHashrate(15.7e12, "PiH/s", "en-US", true)).toBe("14.3 TiH/s");
    expect(formatHashrate(2 ** 50 * 3, "TiH/s", "en-US", true)).toBe("3 PiH/s");
    expect(formatHashrate(548e9, "PH/s", "en-US", true)).toBe("0.55 TH/s");
    expect(formatHashrate(2e18, "TH/s", "en-US", true)).toBe("2 EH/s");
    expect(formatHashrate(0, "PH/s", "en-US", true)).toBe("0 PH/s");
    const { autoScaleSpeedUnit } = await import("src/js/hashu-redeem");
    expect(autoScaleSpeedUnit("TH/s", 1.5e15)).toBe("PH/s");
    expect(formatHashrate(2 ** 70 * 2, "EiH/s", "en-US", true)).toBe("2 ZiH/s");
    const { hashrateUnitFor } = await import("src/js/hashu-redeem");
    expect(hashrateUnitFor("ZiH").label).toBe("ZiH/s");
    for (const u of ["EHH", "EHD", "EHSD"] as const) {
      expect(hashrateUnitFor(u).label).toBe("EH/s");
    }
  });

  it("formats rates and durations", async () => {
    const { formatHashrate, formatDuration } = await import(
      "src/js/hashu-redeem"
    );
    expect(formatHashrate(1.2e12)).toBe("1.2 TH/s");
    expect(formatHashrate(0)).toBe("0 H/s");
    // In the scale of the chosen display unit.
    expect(formatHashrate(7.04e12, "THD", "en-US")).toBe("7 TH/s");
    expect(formatHashrate(7.04e12, "PHD", "en-US")).toBe("0.007 PH/s");
    expect(formatHashrate(7.04e12, "PHSD", "en-US")).toBe("0.007 PH/s");
    expect(formatHashrate(1.25e15, "PHH", "en-US")).toBe("1.3 PH/s");
    expect(formatHashrate(250e12, "THH", "en-US")).toBe("250 TH/s");
    expect(formatHashrate(7.04e12, "TiH", "en-US")).toBe("6.4 TiH/s");
    expect(formatHashrate(2 ** 50 * 3, "PiH", "en-US")).toBe("3 PiH/s");
    expect(formatHashrate(0, "PHD", "en-US")).toBe("0 PH/s");
    expect(formatDuration(45)).toBe("45 s");
    expect(formatDuration(720)).toBe("12 min");
    expect(formatDuration(12_000)).toBe("3 h 20 min");
    expect(formatDuration(2 * 86400 + 5 * 3600)).toBe("2 d 5 h");
  });
});

describe("balanceRedeemEta", () => {
  const delivery = {
    hashrate_hs: 1.1e12,
    window_s: 120,
    queue_tih: 0,
    open_redemptions: 0,
  } as any;
  it("estimates the whole balance at the current hashrate", () => {
    const r = balanceRedeemEta(4096, delivery, 1024);
    expect(r.kind).toBe("eta");
    expect((r as any).seconds).toBeCloseTo((4096 * 2 ** 40) / 1.1e12);
  });
  it("says when there is nothing to redeem, too little, or no hashrate", () => {
    expect(balanceRedeemEta(0, delivery, 1024)).toEqual({ kind: "empty" });
    expect(balanceRedeemEta(512, delivery, 1024)).toEqual({
      kind: "below_min",
      minTih: 1024,
    });
    expect(
      balanceRedeemEta(4096, { ...delivery, hashrate_hs: 0 }, 1024)
    ).toEqual({ kind: "no_hashrate" });
  });
});

describe("redemptions list", () => {
  const req = (n: string) =>
    hashrateRequest(
      "stratum+tcp://mine.ocean.xyz:3334",
      "bc1q.rig",
      4096,
      "",
      n
    );
  const history = [
    {
      quote: "ln",
      type: "bolt11",
      amount: -10,
      status: "paid",
      date: "2026-11-20 10:00:00",
      mint: "https://m",
    },
    {
      quote: "old",
      type: "hashrate",
      request: req("01"),
      amount: -3000,
      status: "paid",
      date: "2026-11-20 10:00:00",
      paidDate: "2026-11-20 12:00:00",
      mint: "https://mint.hashu.io",
      meltQuote: { amount: 1024, fee_reserve: 3072 },
    },
    {
      quote: "open",
      type: "hashrate",
      request: req("02"),
      amount: -4096,
      status: "pending",
      date: "2026-11-21 09:00:00",
      mint: "https://mint.hashu.io",
      meltQuote: { amount: 1024, fee_reserve: 3072 },
    },
  ];

  it("keeps only hashrate melts, newest first, with charge and change", () => {
    const e = redemptionEntries(history);
    expect(e.map((x) => x.quote)).toEqual(["open", "old"]);
    expect(e[0]).toMatchObject({
      active: true,
      amountTih: 4096,
      chargedTih: null,
      workerName: "bc1q.rig",
      poolUrl: "stratum+tcp://mine.ocean.xyz:3334",
    });
    expect(e[1]).toMatchObject({
      active: false,
      chargedTih: 3000,
      changeTih: 1096,
    });
  });

  it("labels pools by host and port", () => {
    expect(poolLabel("stratum+tcp://mine.ocean.xyz:3334")).toBe(
      "mine.ocean.xyz:3334"
    );
    expect(poolLabel("stratum2+tcp://pool.example/9abc")).toBe("pool.example");
  });
});

describe("redeemer stop key", () => {
  const seed = new Uint8Array(64).fill(7);

  it("derives the same secret from the seed and nonce every time", async () => {
    const a = await stopSecretFor(seed, "00ff");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await stopSecretFor(seed, "00ff")).toBe(a);
    expect(await stopSecretFor(seed, "0100")).not.toBe(a);
    expect(await stopSecretFor(new Uint8Array(64).fill(8), "00ff")).not.toBe(a);
  });

  it("puts only the secret's SHA-256 in the request, last", async () => {
    const secret = "05".repeat(32);
    const hash = await stopHashFor(secret);
    // sha256 of 32 bytes of 0x05, as the mint's test computes it.
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toBe(secret);
    const r = hashrateRequest(
      "stratum+tcp://p:3333",
      "w",
      2048,
      "",
      "00ff",
      [],
      hash
    );
    expect(r).toBe(
      `{"pool_url":"stratum+tcp://p:3333","worker_name":"w","amount_tih":2048,"nonce":"00ff","stop_hash":"${hash}"}`
    );
    expect(parseHashrateRequest(r)?.stop_hash).toBe(hash);
  });

  it("posts actions next to the progress URL", () => {
    expect(
      redemptionActionUrl("https://m/checkout/api/redemption/ab/", "pause")
    ).toBe("https://m/checkout/api/redemption/ab/pause");
  });
});

describe("per-pool totals", () => {
  it("reads the mint's pool_tih and drops junk", () => {
    expect(
      poolTihOf({
        pool_tih: [
          { pool_url: "stratum+tcp://a:1", worker_name: "w", tih: 3 },
          { pool_url: 5, tih: 1 },
          { pool_url: "stratum+tcp://b:2", tih: "2" },
        ],
      })
    ).toEqual([
      { pool_url: "stratum+tcp://a:1", worker_name: "w", tih: 3 },
      { pool_url: "stratum+tcp://b:2", worker_name: "", tih: 2 },
    ]);
    expect(poolTihOf({})).toEqual([]);
    expect(poolTihOf(null)).toEqual([]);
  });

  it("compares totals in order", () => {
    const a = [{ pool_url: "p", worker_name: "w", tih: 1 }];
    expect(samePoolTih(a, [{ ...a[0] }])).toBe(true);
    expect(samePoolTih(a, [{ ...a[0], tih: 2 }])).toBe(false);
    expect(samePoolTih(a, [])).toBe(false);
  });

  it("history entries carry the saved totals", () => {
    const request = hashrateRequest("stratum+tcp://a:1", "w", 10, "", "00");
    const [e] = redemptionEntries([
      {
        quote: "q",
        method: "hashrate",
        request,
        amount: -10,
        status: "pending",
        poolTih: [{ pool_url: "stratum+tcp://b:2", worker_name: "v", tih: 4 }],
      },
    ]);
    expect(e.poolTih).toEqual([
      { pool_url: "stratum+tcp://b:2", worker_name: "v", tih: 4 },
    ]);
  });
});

describe("pool check", () => {
  it("builds the pool-check URL", () => {
    expect(poolCheckUrl("https://mint.hashu.io/")).toBe(
      "https://mint.hashu.io/checkout/api/pool-check"
    );
  });
  it("lets plain links through unless they are blocked", () => {
    const plain = { ok: true, transport: "plain", encrypted: false } as const;
    expect(poolCheckAllows(plain, "block")).toBe(false);
    expect(poolCheckAllows(plain, "warn")).toBe(true);
    expect(poolCheckAllows(plain, "allow")).toBe(true);
    const tls = { ok: true, transport: "tls", encrypted: true } as const;
    expect(poolCheckAllows(tls, "block")).toBe(true);
    expect(poolCheckAllows({ ...plain, ok: false }, "allow")).toBe(false);
    expect(poolCheckAllows({ ...tls, refused: true }, "allow")).toBe(false);
    expect(PLAIN_POOL_POLICIES).toEqual(["allow", "warn", "block"]);
  });
  it("goes ahead only for an accepted worker on an encrypted link", () => {
    expect(
      poolCheckClear({ ok: true, transport: "tls", encrypted: true })
    ).toBe(true);
    expect(
      poolCheckClear({ ok: true, transport: "plain", encrypted: false })
    ).toBe(false);
    expect(
      poolCheckClear({ ok: false, transport: "sv2", encrypted: true })
    ).toBe(false);
    expect(
      poolCheckClear({
        ok: true,
        transport: "tls",
        encrypted: true,
        refused: true,
      })
    ).toBe(false);
  });
  it("keys a check by pool, worker and password", () => {
    expect(poolCheckKey(" stratum+ssl://p:1 ", "w ", "x")).toBe(
      poolCheckKey("stratum+ssl://p:1", "w", "x")
    );
    expect(poolCheckKey("stratum+ssl://p:1", "w", "x")).not.toBe(
      poolCheckKey("stratum+ssl://p:1", "w", "y")
    );
  });
  it("Braiins preset uses TLS", () => {
    expect(POOL_PRESETS.find((p) => p.id === "braiins")?.url).toBe(
      "stratum+ssl://stratum.braiins.com:3443"
    );
  });
});

describe("redemptionsByPool", () => {
  const entry = (
    quote: string,
    poolUrl: string,
    date: string,
    extra: Partial<RedemptionEntry> = {}
  ): RedemptionEntry => ({
    quote,
    mint: "https://mine.example",
    request: "",
    poolUrl,
    workerName: `me.${quote}`,
    amountTih: 4096,
    chargedTih: null,
    changeTih: null,
    active: true,
    date,
    poolTih: [],
    ...extra,
  });

  it("groups by pool host, open pools first, then most recent", () => {
    const groups = redemptionsByPool([
      entry("old", "stratum+tcp://ocean.example:3334", "2026-11-01 10:00:00", {
        active: false,
        chargedTih: 2048,
      }),
      entry("new", "stratum+ssl://public.example:4333", "2026-12-01 10:00:00", {
        active: false,
        chargedTih: 1024,
      }),
      entry("open", "stratum+tcp://ocean.example:3334", "2026-10-01 10:00:00"),
      // Same host on another port and scheme is the same pool.
      entry("tls", "stratum+ssl://ocean.example:4334", "2026-11-15 10:00:00", {
        active: false,
        chargedTih: 1024,
      }),
    ]);
    expect(groups.map((g) => g.host)).toEqual([
      "ocean.example",
      "public.example",
    ]);
    const [ocean, pub] = groups;
    expect(ocean.entries.map((e) => e.quote)).toEqual(["tls", "old", "open"]);
    expect(ocean.active).toBe(1);
    // Finished ones count what they cost; the open one has no report yet.
    expect(ocean.sentTih).toBe(3072);
    expect(ocean.poolUrl).toBe("stratum+ssl://ocean.example:4334");
    expect(pub).toMatchObject({ active: 0, sentTih: 1024 });
  });

  it("lists a redemption under every pool it reported hashes for", () => {
    const moved = entry(
      "moved",
      "stratum+tcp://first.example:3333",
      "2026-12-01 10:00:00",
      {
        poolTih: [
          {
            pool_url: "stratum+tcp://first.example:3333",
            worker_name: "a",
            tih: 10,
          },
          {
            pool_url: "stratum+tcp://second.example:3333",
            worker_name: "a",
            tih: 20,
          },
          {
            pool_url: "stratum+tcp://second.example:3333",
            worker_name: "b",
            tih: 5,
          },
          {
            pool_url: "stratum+tcp://never.example:3333",
            worker_name: "a",
            tih: 0,
          },
        ],
      }
    );
    const groups = redemptionsByPool([moved]);
    expect(
      groups.map((g) => [g.host, g.sentTih, g.entries.length, g.active])
    ).toEqual([
      ["first.example", 10, 1, 1],
      ["second.example", 25, 1, 1],
    ]);
  });

  it("skips entries without a pool and handles no history", () => {
    expect(redemptionsByPool([entry("x", "", "2026-12-01 10:00:00")])).toEqual(
      []
    );
    expect(redemptionsByPool(undefined as any)).toEqual([]);
  });
});

describe("pools with a fixed worker prefix (Rigly Block Party)", () => {
  const ID = RIGLY_BLOCK_PARTY_ID;
  const PRE = RIGLY_BLOCK_PARTY_PREFIX;
  const ADDR = "bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh";

  it("is a preset on solo.ckpool.org with Rigly's address in front", () => {
    const p = POOL_PRESETS.find((x) => x.id === ID)!;
    expect(p.url).toBe("stratum+tcp://solo.ckpool.org:3333");
    expect(p.workerPrefix).toBe(PRE);
    expect(PRE).toBe("3Gk1GfP3bHA6M2ZzK5mHdqbWN1iNsqAenH");
  });

  it("shows only the payout address and saves the full worker", () => {
    expect(workerNameFor(ID, ` ${ADDR} `)).toBe(`${PRE}.${ADDR}`);
    expect(workerNameFor(ID, `${PRE}.${ADDR}`)).toBe(`${PRE}.${ADDR}`);
    expect(workerNameFor(ID, "")).toBe("");
    expect(workerInputFor(ID, `${PRE}.${ADDR}`)).toBe(ADDR);
    expect(workerInputFor(ID, `${ADDR}.hashu`)).toBe(`${ADDR}.hashu`);
    // other pools pass through untouched
    expect(workerNameFor("ocean", `${ADDR}.x `)).toBe(`${ADDR}.x `);
    expect(workerInputFor("ocean", `${PRE}.${ADDR}`)).toBe(`${PRE}.${ADDR}`);
    expect(workerNameFor("ocean", undefined as any)).toBe("");
    expect(workerInputFor("ocean", undefined as any)).toBe("");
  });

  it("needs exactly a BTC address after the prefix", () => {
    expect(workerNameValid(ID, `${PRE}.${ADDR}`)).toBe(true);
    expect(workerNameValid(ID, `${PRE}.${ADDR}.hashu`)).toBe(false);
    expect(workerNameValid(ID, ADDR)).toBe(false);
    expect(workerNameValid(ID, "")).toBe(false);
    expect(workerNameValid("ocean", "anything")).toBe(true);
    expect(workerNameValid("ocean", "  ")).toBe(false);
  });

  it("skips a backup Block Party pool without a payout address", () => {
    expect(
      fallbackPoolsFor([
        {
          poolId: ID,
          poolUrl: "",
          workerName: `${PRE}.oops`,
          workerPassword: "",
        },
        {
          poolId: ID,
          poolUrl: "",
          workerName: `${PRE}.${ADDR}`,
          workerPassword: "",
        },
      ])
    ).toEqual([
      {
        pool_url: "stratum+tcp://solo.ckpool.org:3333",
        worker_name: `${PRE}.${ADDR}`,
      },
    ]);
  });
});

describe("servingBackup", () => {
  const base = {
    pool_url: "stratum+tcp://main:1",
    worker_name: "me.main",
    fallback_pools: [{ pool_url: "stratum+ssl://bk:2", worker_name: "me.bk" }],
  } as any;
  it("is null on the main pool, with no rig, or with no progress", () => {
    expect(servingBackup(null)).toBeNull();
    expect(servingBackup(undefined)).toBeNull();
    expect(servingBackup({ ...base, serving_pool: 0 })).toBeNull();
    expect(servingBackup({ ...base, serving_pool: null })).toBeNull();
    expect(servingBackup({ ...base, serving_pool: 1 })).toBeNull();
  });
  it("names the backup and its worker", () => {
    const p = {
      ...base,
      serving_pool: 1,
      serving_pool_url: "stratum+ssl://bk:2",
    };
    expect(servingBackup(p)).toEqual({
      pool_url: "stratum+ssl://bk:2",
      worker_name: "me.bk",
    });
    expect(servingBackup({ ...p, serving_worker_name: "me.new" })).toEqual({
      pool_url: "stratum+ssl://bk:2",
      worker_name: "me.new",
    });
    expect(
      servingBackup({ ...p, fallback_pools: [], worker_name: "" })
    ).toEqual({ pool_url: "stratum+ssl://bk:2", worker_name: "" });
    expect(servingBackup({ ...p, fallback_pools: undefined })).toEqual({
      pool_url: "stratum+ssl://bk:2",
      worker_name: "me.main",
    });
  });
});

describe("hashingMs", () => {
  it("is the time since it opened, less its pauses up to then", () => {
    expect(hashingMs(1000, [], 5000)).toBe(4000);
    const pauses = [
      { from_ms: 2000, to_ms: 2500 },
      // Still paused: counts up to the time asked.
      { from_ms: 4000, to_ms: null },
    ];
    expect(hashingMs(1000, pauses, 3000)).toBe(1500);
    expect(hashingMs(1000, pauses, 4500)).toBe(2500);
    // A pause after the time, or before it opened, doesn't count.
    expect(hashingMs(1000, [{ from_ms: 0, to_ms: 500 }], 2000)).toBe(1000);
    expect(hashingMs(1000, [{ from_ms: 3000, to_ms: 4000 }], 2000)).toBe(1000);
    // Never below zero.
    expect(hashingMs(5000, [], 1000)).toBe(0);
  });
});

describe("pausedSecondsLeft", () => {
  const p = (over: any = {}) =>
    ({
      state: "open",
      amount_tih: 300,
      filled_tih: 100,
      opened_ms: 0,
      pauses: [{ from_ms: 60_000, to_ms: null }],
      now_ms: 120_000,
      ...over,
    } as any);
  it("owed at the average speed while hashing", () => {
    // 100 TiH in 60 s hashing: 200 TiH more is 120 s.
    expect(pausedSecondsLeft(p())).toBe(120);
  });
  it("unknown without an open time, delivery, or anything owed", () => {
    expect(pausedSecondsLeft(p({ opened_ms: null }))).toBeNull();
    expect(pausedSecondsLeft(p({ filled_tih: 0 }))).toBeNull();
    expect(pausedSecondsLeft(p({ filled_tih: 300 }))).toBeNull();
    expect(pausedSecondsLeft(p({ state: "completed" }))).toBeNull();
    expect(
      pausedSecondsLeft(p({ pauses: [{ from_ms: 0, to_ms: null }] }))
    ).toBeNull();
  });
  it("uses the wall clock and no pauses when the mine omits them", () => {
    vi.spyOn(Date, "now").mockReturnValue(50_000);
    expect(pausedSecondsLeft(p({ now_ms: undefined, pauses: null }))).toBe(100);
    vi.restoreAllMocks();
  });
});

describe("poolListed", () => {
  const list = ["mine.ocean.xyz", "my.pool:4444", "[2001:db8::1]:3333"];
  it("takes any pool without a list", () => {
    expect(poolListed("stratum+tcp://x.y:1", null)).toBe(true);
    expect(poolListed("stratum+tcp://x.y:1", undefined)).toBe(true);
  });
  it("matches hosts, ports and IPv6 like the mine", () => {
    expect(poolListed("stratum+tcp://Mine.Ocean.xyz.:3334", list)).toBe(true);
    expect(poolListed("stratum+tcp://my.pool:4444", list)).toBe(true);
    expect(poolListed("stratum+tcp://my.pool:3333", list)).toBe(false);
    expect(poolListed("stratum+tcp://[2001:db8::1]:3333", list)).toBe(true);
    expect(
      poolListed(
        "stratum2+tcp://mine.ocean.xyz/9awtMD5KQgvRUh2yFbjVeT7b6hjipWcAsQHd6wEhgtDT9soosna",
        list
      )
    ).toBe(true);
    expect(poolListed("stratum+tcp://evil.mine.ocean.xyz:3334", list)).toBe(
      false
    );
    expect(poolListed("stratum+tcp://mine.hashu.io:3333", list)).toBe(false);
    expect(poolListed("stratum+tcp://[::1:3333", list)).toBe(false);
    expect(poolListed("stratum+tcp://my.pool:port", list)).toBe(false);
    expect(poolListed("", list)).toBe(false);
  });
});
