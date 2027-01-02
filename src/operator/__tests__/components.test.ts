import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { VueWrapper } from "@vue/test-utils";
import { createRouter, createMemoryHistory } from "vue-router";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";

const call = vi.fn();
const names: Record<string, string> = {};
const loadProfiles = vi.fn(async () => 0);
vi.mock("src/operator/profiles", () => ({
  loadProfiles: (...a: any[]) => (loadProfiles as any)(...a),
  profileName: (p: string) => names[p] || "",
}));
vi.mock("src/operator/api", async (orig) => ({
  ...(await orig<any>()),
  call: (...a: any[]) => call(...a),
}));

const { ApiError } = await import("src/operator/api");

const NOW = Date.now();
import surfaceFixture from "./fixtures/price-surface.json";
const mint = {
  id: "m1",
  kind: "operator" as const,
  label: "Test mine",
  api: "https://mint.example/operator",
  mintUrl: "https://mint.example",
  user: "operator",
  token: "t",
  addedMs: NOW,
};
const supplierMint = {
  ...mint,
  id: "s1",
  kind: "supplier" as const,
  api: "https://alice.example",
  mintUrl: "https://alice.example",
  key: "k",
};

/** Cumulative work samples, 1 s apart, two rigs. */
function samples(n = 240) {
  const out: any[] = [];
  const t0 = NOW - n * 1000;
  for (let i = 0; i <= n; i++) {
    out.push({
      t_ms: t0 + i * 1000,
      total_hashes: i * 3e12,
      rigs: { "op.a": i * 2e12, "op.b": i * 1e12 },
    });
  }
  return out;
}

function opSnap(extra: any = {}) {
  return {
    op: {
      now_ms: NOW,
      started_ms: NOW - 3_600_000,
      build: { version: "2026.1216.1", commit: "abcdef0123456789" },
      mint: {
        name: "Test mine",
        url: "https://mint.example",
        rails: ["lightning", "onchain"],
        price: { sats_per_th_day: 50, msat_per_pih: 600 },
        controls: {
          price_source: "market",
          market: "mrr",
          market_msat_per_pih: 550,
          markup_bps: 500,
          heat_j_per_th: 30,
          fixed_msat_per_pih: 700,
          issuance_paused: false,
        },
      },
      proxy: {
        hashrate_hs: 7e12,
        stratum: { url: "stratum+tcp://mint.example:3333" },
        workers: { worker_prefix: null, secret: true, open: false },
        metrics: { shares_accepted: 1200, shares_rejected: 3 },
      },
      capacity: {
        available_tih: 5000,
        live: {
          on: true,
          horizon_hours: 6,
          measured_ths: 7,
          stock: {
            ewma_ths: 6.5,
            batch_tih: 4000,
            left_tih: 2000,
            next_restock_ms: NOW + 600_000,
          },
        },
        rentals: [
          { ths: 10, end_ms: NOW + 86_400_000, label: "MRR", source: "manual" },
          { ths: 2, end_ms: NOW + 86_400_000, label: "Auto", source: "mrr" },
        ],
      },
      obligations: { total_tih_owed: 3000, tih_in_circulation: 2500 },
      heat: { now_kw: 0.21, now_btu_per_h: 716 },
      mrr: {},
      redemptions: [
        {
          id: "r1",
          state: "active",
          opened_ms: NOW - 60_000,
          remaining_tih: 1500,
          total_tih: 2048,
          rigs: [{ rig: "op.a", hashrate_hs: 2e12 }],
        },
        {
          id: "r2",
          state: "completed",
          opened_ms: NOW - 3_600_000,
          closed_ms: NOW - 1_800_000,
          remaining_tih: 0,
          total_tih: 1024,
          rigs: [],
        },
      ],
    },
    hashrate: {
      sessions: [
        { rig: "op.a", start_ms: NOW - 600_000 },
        { rig: "op.b", start_ms: NOW - 600_000, end_ms: NOW - 60_000 },
      ],
      samples: samples(),
    },
    inbox: {
      unread: 1,
      conversations: [
        {
          peer: "npub1" + "q".repeat(58),
          last_at: NOW - 1000,
          unread: 1,
          messages: [
            { text: "hello", outgoing: false, created_at: (NOW - 2000) / 1000 },
            {
              text: JSON.stringify({
                proofs: [{ amount: 1024 }],
                memo: "tip",
              }),
              outgoing: true,
              created_at: (NOW - 1000) / 1000,
            },
          ],
        },
        {
          peer: "npub1short",
          last_at: NOW - 5000,
          unread: 0,
          messages: [
            {
              text: "{not json",
              outgoing: false,
              created_at: (NOW - 5000) / 1000,
            },
          ],
        },
      ],
    },
    ...extra,
  };
}

const C: Record<string, any> = {};
let wrapper: VueWrapper<any> | null = null;
/** Every wrapper a test mounted, so none keeps a poll timer running. */
const mounted: VueWrapper<any>[] = [];
let router: any;

beforeAll(async () => {
  await bootApp();
  for (const n of [
    "OverviewTab",
    "OperatorDashboard",
    "AlertList",
    "StockTab",
    "RentalsTab",
    "AutoRentCard",
    "PriceSurfaceCard",
    "ControlsTab",
    "SatMintsCard",
    "NiceHashCard",
    "EhashMintsCard",
    "ExpiredPoolCard",
    "MessagesTab",
    "PlannerTab",
    "RedemptionsTab",
    "SupplierDashboard",
    "AddWorkerDialog",
    "HashrateChart",
    "RigEfficiencyCard",
    "RigRecordsCard",
    "SalesCard",
    "SalesTab",
    "BackupsCard",
    "TermsCard",
    "DefaultPoolCard",
    "RigSecretCard",
    "MrrCard",
    "RedemptionDetail",
    "TestRedeemCard",
    "ReserveCard",
    "SupplyCard",
  ])
    C[n] = (await import(`../components/${n}.vue`)).default;
});
beforeEach(async () => {
  localStorage.clear();
  call.mockReset();
  call.mockResolvedValue({});
  router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/:p(.*)*", component: { render: () => null } }],
  });
  await router.push("/");
});
afterEach(() => {
  for (const m of new Set([...mounted, ...(wrapper ? [wrapper] : [])]))
    m.unmount();
  mounted.length = 0;
  wrapper = null;
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

async function mountIt(c: any, props: any = {}) {
  wrapper = await mountApp(c, { props, global: { plugins: [router] } });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}

describe("OverviewTab", () => {
  it("shows tiles, rigs and mine facts, and polls the chart", async () => {
    call.mockResolvedValue({ samples: samples(10) });
    const w = await mountIt(C.OverviewTab, { mint, snap: opSnap() });
    // The Default pool card sits here and loads its setting.
    expect(call).toHaveBeenCalledWith(mint, "/api/default-pool");
    const text = w.text();
    expect(text).toContain("Hashrate now");
    expect(text).toContain("1 rig online");
    expect(text).toContain("Live stock, 6 h horizon");
    expect(text).toContain("600 msat per PiH");
    expect(text).toContain("lightning, onchain");
    expect(text).toContain("1,200 (3 rejected)");
    expect(text).toContain("2026.1216.1 (abcdef0)");
    expect(w.vm.versionFact[0].copy).toBe("2026.1216.1 (abcdef0123456789)");
    expect(text).toContain("mining for a redemption");
    expect(w.findAll('[data-testid="rig-row"]').length).toBe(2);
    expect(call).toHaveBeenCalledWith(
      mint,
      expect.stringMatching(/^\/api\/hashrate\?since=/)
    );
    expect(w.vm.series.length).toBe(11);
    // A second tick only adds newer samples.
    await w.vm.tick();
    expect(w.vm.series.length).toBe(11);
    expect(w.vm.workerRules).toMatchObject({
      kind: "operator",
      secret: true,
      prefix: null,
    });
    expect(w.vm.breakable("https://a.example:3338")).toBe(
      "https://​a.example​:3338"
    );
  });

  it("copies a fact and reports a failed copy", async () => {
    const w = await mountIt(C.OverviewTab, { mint, snap: opSnap() });
    const notify = vi.spyOn(w.vm.$q, "notify");
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    w.vm.copy("x", "Mine URL");
    await settle();
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Mine URL copied" })
    );
    (navigator as any).clipboard.writeText = vi
      .fn()
      .mockRejectedValue(new Error("no"));
    document.execCommand = vi.fn(() => false) as any;
    w.vm.copy("x", "Stratum");
    await settle();
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ type: "negative" })
    );
  });

  it("names rigs and bands by their MRR rental", async () => {
    const t0 = NOW - 300_000;
    const s: any[] = [];
    for (let i = 0; i <= 300; i++)
      s.push({
        t_ms: t0 + i * 1000,
        total_hashes: i * 7e13,
        rigs: { "op.mrr-1": i * 6.7e13, "op.mrr-2": i * 3e12 },
      });
    call.mockResolvedValue({ samples: [] });
    const snap = opSnap();
    (snap.op as any).mrr = { workers: { "1": ["op.mrr-1"] } };
    (snap.op as any).capacity.rentals = [
      { source: "mrr", id: "1", label: "SN.2", ths: 67, hours_left: 5 },
    ];
    snap.hashrate = { sessions: [], samples: s };
    const w = await mountIt(C.OverviewTab, { mint, snap });
    expect(w.vm.rentals["mrr-1"].label).toBe("SN.2");
    expect(w.text()).toContain("SN.2");
    expect(w.find('[data-testid="rig-rented"]').text()).toBe("of 67 TH/s");
    const c = await mountIt(C.HashrateChart, {
      samples: s,
      rentals: w.vm.rentals,
    });
    expect(c.find('[data-testid="chart-legend"]').text()).toContain("SN.2");
    expect(c.find('[data-testid="chart-legend"]').text()).toContain("mrr-2");
  });

  it("loads the saved history for long spans", async () => {
    call.mockResolvedValue({ samples: samples(10) });
    const w = await mountIt(C.OverviewTab, { mint, snap: opSnap() });
    expect(w.vm.long).toBe(null);
    call.mockClear();
    w.vm.span = "24h";
    await settle();
    expect(call).toHaveBeenCalledWith(
      mint,
      expect.stringMatching(/^\/api\/hashrate\/history\?from=\d+&step=120$/)
    );
    expect(w.vm.hist.length).toBe(11);
    // Within the minute: not fetched again.
    call.mockClear();
    await w.vm.loadHistory();
    expect(call).not.toHaveBeenCalled();
    // An older mine without the route.
    call.mockRejectedValue(Object.assign(new Error("no"), { status: 404 }));
    w.vm.span = "7d";
    await settle();
    expect(w.text()).toContain("Update this mine to see past 30 min.");
    call.mockRejectedValue(new Error("down"));
    w.vm.span = "30d";
    await settle();
    expect(w.vm.histError).toBe("Could not load the history: down");
    // Switching away while a load is in flight drops its answer.
    let done: (v: any) => void = () => {};
    call.mockImplementation(() => new Promise((r) => (done = r)));
    w.vm.span = "6h";
    await settle();
    w.vm.span = "30m";
    done({ samples: samples(3) });
    await settle();
    expect(w.vm.hist).toEqual([]);
  });

  it("handles no data, paused sales and no live stock", async () => {
    call.mockRejectedValue(new Error("down"));
    const snap = opSnap();
    snap.op.mint.controls.issuance_paused = true;
    snap.op.capacity.live = { on: false } as any;
    (snap.op.capacity as any).limit = 100;
    delete (snap.op as any).heat;
    snap.op.redemptions = [];
    const w = await mountIt(C.OverviewTab, { mint, snap });
    expect(w.text()).toContain("Paused");
    expect(w.text()).toContain("Capped by capacity");
    expect(w.vm.series).toEqual([]);
    const w2 = await mountIt(C.OverviewTab, {
      mint,
      snap: { hashrate: { sessions: [], samples: [] } },
    });
    expect(w2.text()).toContain("No rigs in the last hour.");
    expect(w2.vm.facts).toEqual([]);
    // Older mines don't report a build; a build without a commit shows
    // its version alone.
    expect(w.vm.facts.some((f: any) => f.key === "version")).toBe(true);
    delete (snap.op as any).build;
    const w3 = await mountIt(C.OverviewTab, { mint, snap });
    expect(w3.vm.versionFact).toEqual([]);
    (snap.op as any).build = { version: "2026.1216.1", commit: null };
    const w4 = await mountIt(C.OverviewTab, { mint, snap });
    expect(w4.vm.versionFact[0].value).toBe("2026.1216.1");
  });
});

describe("OperatorDashboard", () => {
  it("shows badges and switches tabs", async () => {
    const w = await mountIt(C.OperatorDashboard, {
      mint,
      snap: opSnap(),
      tab: "redemptions",
    });
    expect(w.vm.openCount).toBe(1);
    expect(w.vm.unread).toBe(1);
    expect(w.vm.planOn).toBe(true);
    expect(w.findAll('[data-testid="redemption-row"]').length).toBe(2);
    for (const tab of ["stock", "rentals", "messages", "controls", "planner"]) {
      await w.setProps({ tab });
      await settle();
    }
    // Sales has its own tab, and Prices no longer lists them.
    expect(w.text()).toContain("Sales");
    expect(w.text()).not.toContain("Prices & sales");
    call.mockClear();
    await w.setProps({ tab: "sales" });
    await settle();
    expect(call).toHaveBeenCalledWith(mint, "/api/sales");
    expect(w.text()).toContain("Planner");
    const snap = opSnap();
    (snap.op.capacity as any).epochs = false;
    await w.setProps({ snap, tab: "overview" });
    expect(w.vm.planOn).toBe(false);
  });
});

describe("RedemptionsTab", () => {
  const row = (id: string, state: string, filled: number, spent?: number) => ({
    id,
    state,
    opened_ms: NOW - 1000,
    amount_tih: 2048,
    filled_tih: filled,
    spent_tih: spent ?? null,
    remaining_tih: 0,
    rigs: [],
  });

  it("totals what was delivered and redeemed over every redemption", async () => {
    const snap = opSnap();
    snap.op.redemptions = [
      row("a", "active", 512),
      row("b", "completed", 2050, 2048),
      row("c", "settled", 300, 1024),
    ];
    const w = await mountIt(C.RedemptionsTab, { mint, snap });
    expect(w.vm.totals).toEqual({
      count: 3,
      finished: 2,
      deliveredTih: 2862,
      redeemedTih: 3072,
    });
    const delivered = w.find('[data-testid="tile-delivered"]').text();
    expect(delivered).toContain("3 redemptions, all time");
    const redeemed = w.find('[data-testid="tile-redeemed"]').text();
    expect(redeemed).toContain("Used up by 2 finished redemptions");
    expect(w.text()).toContain("Finished");
    expect(w.text()).not.toContain("latest");
  });

  it("counts finished rows past the 30 it lists", async () => {
    const snap = opSnap();
    snap.op.redemptions = Array.from({ length: 31 }, (_, i) =>
      row(`r${i}`, "completed", 1024, 1024)
    );
    const w = await mountIt(C.RedemptionsTab, { mint, snap });
    expect(w.findAll('[data-testid="redemption-row"]').length).toBe(30);
    expect(w.text()).toContain("Finished (latest 30 of 31)");
    expect(w.vm.totals.deliveredTih).toBe(31 * 1024);
  });

  it("hides the redeemed tile when the mine doesn't report it", async () => {
    const snap = opSnap();
    snap.op.redemptions = [row("a", "completed", 1)];
    const w = await mountIt(C.RedemptionsTab, { mint, snap });
    expect(w.find('[data-testid="tile-delivered"]').text()).toContain(
      "1 redemption, all time"
    );
    expect(w.find('[data-testid="tile-redeemed"]').exists()).toBe(false);
    snap.op.redemptions = [];
    const empty = await mountIt(C.RedemptionsTab, { mint, snap });
    expect(empty.find('[data-testid="tile-delivered"]').exists()).toBe(false);
  });
});

describe("AlertList", () => {
  it("lists alerts with icons and an Open action", async () => {
    const alerts = [
      { id: "a", level: "error", title: "Down", detail: "x", tab: "overview" },
      { id: "b", level: "warning", title: "Low stock" },
      { id: "c", level: "info", title: "FYI" },
    ];
    const w = await mountIt(C.AlertList, { alerts });
    expect(w.text()).toContain("Down");
    expect(w.vm.icon("error")).toBe("error");
    expect(w.vm.icon("warning")).toBe("warning");
    expect(w.vm.icon("info")).toBe("info");
    await w.find('[data-testid="alert-a"] button').trigger("click");
    expect(w.emitted("open")?.[0]).toEqual([alerts[0]]);
  });
});

describe("StockTab", () => {
  it("shows live stock and saves horizon, restock and rentals", async () => {
    const w = await mountIt(C.StockTab, { mint, snap: opSnap() });
    expect(w.vm.liveRows[4][1]).toMatch(/^in /);
    expect(w.text()).toContain("MRR");
    w.vm.saveHorizon();
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/capacity", {
      body: { live_horizon_hours: 6 },
    });
    expect(w.emitted("changed")).toBeTruthy();
    w.vm.horizon = "";
    w.vm.saveHorizon();
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/capacity", {
      body: { live_horizon_hours: null },
    });
    w.vm.restock();
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/capacity", {
      body: { restock_live: true },
    });

    // An end time in the past is refused without a call.
    call.mockClear();
    w.vm.newEnd = "2000-01-01T00:00";
    w.vm.addRental();
    expect(call).not.toHaveBeenCalled();

    w.vm.newLabel = " New ";
    w.vm.newThs = 3;
    w.vm.newEnd = new Date(NOW + 3_600_000).toISOString();
    w.vm.addRental();
    await settle();
    const body = call.mock.calls[0][2].body;
    expect(body.rentals).toHaveLength(2);
    expect(body.rentals[1]).toMatchObject({ ths: 3, label: "New" });
    expect(w.vm.newLabel).toBe("");

    w.vm.removeRental(0);
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/capacity", {
      body: { rentals: [] },
    });
  });

  it("reports errors and live stock off", async () => {
    call.mockRejectedValue(new Error("nope"));
    const snap = opSnap();
    snap.op.capacity.live = { on: false } as any;
    const w = await mountIt(C.StockTab, { mint, snap });
    expect(w.vm.liveRows).toEqual([["Live stock", "Off"]]);
    const notify = vi.spyOn(w.vm.$q, "notify");
    w.vm.restock();
    await settle();
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ type: "negative", message: "nope" })
    );
    expect(w.vm.busy).toBe("");
  });

  it("says when a restock is due or waiting on rigs", async () => {
    const snap = opSnap();
    snap.op.capacity.live.stock.next_restock_ms = NOW - 1;
    const w = await mountIt(C.StockTab, { mint, snap });
    expect(w.vm.liveRows[4][1]).toBe("due");
    const snap2 = opSnap();
    snap2.op.capacity.live.stock.next_restock_ms = 0;
    await w.setProps({ snap: snap2 });
    expect(w.vm.liveRows[4][1]).toBe("when the rigs report hashrate");
  });

  it("names the rental budget in capacity when it counts", async () => {
    const snap = opSnap();
    const w = await mountIt(C.StockTab, { mint, snap });
    expect(w.text()).toContain("Rentals left + live stock");
    expect(w.text()).not.toContain("rental budget");
    const snap2 = opSnap();
    (snap2.op.capacity as any).budget_tih = 1024;
    await w.setProps({ snap: snap2 });
    expect(w.text()).toContain("Rentals left + live stock + rental budget");
  });
});

function arStatus(extra: any = {}) {
  return {
    has_key: true,
    base_ths: 30,
    lane_ths: [30 / 7, 60 / 7, 120 / 7],
    settings: {
      auto: false,
      lanes: 3,
      lane_hours: 6,
      max_sats_per_rental: 3000,
      max_sats_per_day: 15000,
      finish_within_hours: 6,
      fee_bps: 300,
    },
    min_finish_within_hours: 0.3,
    pool: {
      url: "stratum+tcp://mine:3333",
      user: "op",
      pass_set: true,
      saved: true,
    },
    last_check: {
      backlog_tih: 2048,
      need_ths: 12,
      have_ths: 10,
      budget_for_gap_sats: 21000,
    },
    next_check_ms: NOW + 3_600_000,
    running: [{ kind: "lane", lane: 0, sats_per_th_day: 100 }],
    running_ths: 10,
    spent_24h_sats: 1200,
    proposals: [
      {
        outcome: "propose",
        kind: "lane",
        lane: 1,
        ths: 10,
        hours: 6,
        worker: "op.accio-lumos",
        cost_sats: 260,
        msat_per_pih: 640,
        above_sale_price: true,
      },
      {
        outcome: "stop",
        kind: "backlog",
        wanted_ths: 40,
        reason: "daily_cap",
        cost_sats: 20000,
      },
    ],
    renting: [],
    rentals: [
      {
        id: 7,
        ths: 10,
        hours: 6,
        avg_ths: 9.8,
        start_ms: NOW - 3_600_000,
        end_ms: NOW + 18_000_000,
        worker: "op.nox-expelliarmus",
        purpose: { kind: "lane", lane: 0 },
        cost_sats: 250,
        placed: "auto",
      },
      {
        id: 8,
        ths: 5,
        hours: 3,
        ended: true,
        rig_name: "S19 by bob",
        placed: "manual",
        start_ms: NOW - 86_400_000,
        end_ms: NOW - 75_600_000,
      },
    ],
    log: [
      { outcome: "rented", at_ms: NOW, worker: "a" },
      {
        outcome: "failed",
        at_ms: NOW,
        kind: "lane",
        lane: 2,
        ths: 10,
        worker: "op.x",
        error: "balance too low",
      },
    ],
    ...extra,
  };
}

describe("RentalsTab", () => {
  it("has a MiningRigRentals section (key + automatic renting) and a NiceHash one", async () => {
    call.mockImplementation(async (_m: any, path: string) =>
      path === "/api/autorent" ? arStatus() : { connected: false }
    );
    const snap = opSnap();
    snap.op.mrr = {
      connected: true,
      key_hint: "ab12",
      rental_ids: [1, 2],
    } as any;
    (snap.op.capacity as any).mrr_synced_ms = NOW;
    const w = await mountIt(C.RentalsTab, { mint, snap });
    const text = w.text();
    expect(text.indexOf("MiningRigRentals")).toBeLessThan(
      text.indexOf("Automatic renting")
    );
    expect(text.indexOf("Automatic renting")).toBeLessThan(
      text.indexOf("NiceHash")
    );
    const acct = w.find('[data-testid="mrr-account"]').text();
    expect(acct).toContain("…ab12");
    expect(acct).toContain("1, 2");
    expect(call).toHaveBeenCalledWith(mint, "/api/autorent");
    expect(call).toHaveBeenCalledWith(mint, "/api/nicehash");
    await w.setProps({ snap: opSnap() });
    expect(w.find('[data-testid="mrr-pill"]').text()).toBe("not connected");
  });
});

describe("PriceSurfaceCard", () => {
  const p = { ...surfaceFixture, at_ms: NOW - 120_000 };

  it("draws the grid with the listing's time and switches to net", async () => {
    const w = await mountIt(C.PriceSurfaceCard, {
      status: arStatus({ price_surface: p }),
    });
    expect(w.find('[data-testid="surf-cap"]').text()).toContain(
      "hashprice 650 msat/PiH"
    );
    const cells = w.findAll('[data-testid="surf-grid"] td');
    expect(cells.length).toBe(72);
    expect(cells[0].text()).toBe("×");
    expect(cells[2].text()).toBe("0.7");
    expect(cells[2].classes()).toContain("surf-own");
    expect(w.vm.cellStyle(w.vm.grid[0][1]).background).toContain("color-mix");
    expect(w.vm.cellStyle(w.vm.grid[0][0])).toEqual({});
    expect(w.vm.cellClass(w.vm.grid[0][0])).toBe("surf-na");
    expect(w.vm.cellClass(w.vm.grid[6][1])).toBe("surf-dark");
    expect(w.vm.cellClass(w.vm.grid[8][7])).toBe("");
    expect(w.vm.cellClass(w.vm.grid[0][1])).toBe("surf-dark");
    expect(w.vm.cellClass(w.vm.grid[0][2])).toBe("surf-own surf-best");
    const gross = cells[1].text();
    w.vm.mode = "net";
    await w.vm.$nextTick();
    expect(w.find('[data-testid="surf-cap"]').text()).toContain(
      "Less what leftover"
    );
    expect(w.findAll('[data-testid="surf-grid"] td')[1].text()).not.toBe(gross);
  });

  it("shows customer prices with markup on the Prices tab, costs on Rentals", async () => {
    const status = arStatus({
      price_surface: {
        ...p,
        finish_within_hours: 6,
        row_sats_per_pih: p.sizes_pih.map(() => 0.81),
      },
    });
    const w = await mountIt(C.PriceSurfaceCard, {
      status,
      customer: true,
      controls: { markup_bps: 5000, price_source: "planned" },
    });
    expect(w.text()).toContain("Price by finish time");
    expect(w.text()).toContain("markup 50%");
    expect(w.find('[data-testid="surf-mode"]').exists()).toBe(false);
    expect(w.vm.grid[0][2].text).toBe("1.0");
    expect(w.find('[data-testid="price-grid-today"]').text()).toContain(
      "outlined price today"
    );
    await w.setProps({ controls: { price_source: "market" } });
    expect(w.find('[data-testid="price-grid-today"]').text()).toContain(
      "not this grid"
    );
    expect(w.vm.grid[0][2].text).toBe("0.7");
    expect(w.text()).not.toContain("your rigs 800");
    await w.setProps({
      status: arStatus({
        price_surface: { ...status.price_surface, own_msat_per_pih: 800 },
      }),
    });
    expect(w.text()).toContain("your rigs 800 msat/PiH");
    const cost = await mountIt(C.PriceSurfaceCard, { status });
    expect(cost.text()).toContain("Cost by finish time");
    expect(cost.vm.grid[0][2].text).toBe("0.7");
    expect(cost.find('[data-testid="price-grid-today"]').exists()).toBe(false);
    expect(w.text()).toContain("Faded = past Finish within (6h).");
    const late = p.hours.findIndex((h: number) => h > 6);
    expect(w.vm.cellClass(w.vm.grid[0][late])).toBe("surf-own surf-past");
    expect(w.vm.cellClass(w.vm.grid[0][0])).toBe("surf-na");
    expect(w.vm.cellClass(w.vm.grid[8][late])).toContain("surf-past");
  });

  it("says why there is no grid, hides net without a hashprice, hides on older mines", async () => {
    let w = await mountIt(C.PriceSurfaceCard, {
      status: arStatus({ price_surface: null }),
    });
    expect(w.text()).toContain("No fresh MRR listing.");
    expect(w.find('[data-testid="surf-grid"]').exists()).toBe(false);
    w = await mountIt(C.PriceSurfaceCard, {
      status: arStatus({ has_key: false, price_surface: null }),
    });
    expect(w.text()).toContain("Connect an MRR key to see it.");
    w = await mountIt(C.PriceSurfaceCard, {
      status: arStatus({
        price_surface: { ...p, hashprice_msat_per_pih: null },
      }),
    });
    expect(w.find('[data-testid="surf-mode"]').exists()).toBe(false);
    expect(w.text()).toContain("no live hashprice");
    w = await mountIt(C.PriceSurfaceCard, { status: arStatus() });
    expect(w.find('[data-testid="price-surface"]').exists()).toBe(false);
    w = await mountIt(C.PriceSurfaceCard, { status: null });
    expect(w.find('[data-testid="price-surface"]').exists()).toBe(false);
  });

  it("gets the renting card's status on the Rentals tab", async () => {
    call.mockImplementation(async (_m: any, path: string) =>
      path === "/api/autorent" ? arStatus({ price_surface: p }) : {}
    );
    const w = await mountIt(C.RentalsTab, { mint, snap: opSnap() });
    expect(w.find('[data-testid="surf-grid"]').exists()).toBe(true);
  });
});

describe("AutoRentCard", () => {
  it("shows what Auto purchase would put up for sale", async () => {
    call.mockResolvedValue(
      arStatus({ for_sale: { rigs: 9, cost_sats: 14979, tih: 2048 } })
    );
    const w = await mountIt(C.AutoRentCard, { mint });
    expect(w.text()).toMatch(/For sale\s*Auto purchase on: \+/);
  });

  it("shows the plan, proposals, rentals and refusals", async () => {
    call.mockResolvedValue(arStatus());
    const w = await mountIt(C.AutoRentCard, { mint });
    expect(w.find('[data-testid="ar-pill"]').text()).toBe("asks first");
    const text = w.text();
    expect(text).toContain("4.3 + 8.6 + 17 TH/s, 6 h each");
    expect(text).toContain("Need a budget of about 21,000 sats a day");
    expect(text).toContain("1,200 of 15,000 sats");
    expect(text).not.toContain("For sale");
    expect(text).toContain("op.accio-lumos");
    expect(text).toContain("above sale price");
    expect(text).toContain("Daily cap (needs 20,000 sats)");
    expect(text).toContain("op.nox-expelliarmus");
    expect(text).toContain("Base rig 1");
    expect(text).toContain("S19 by bob");
    expect(text).toMatch(/Base rig 1\s*· Auto/);
    expect(text).toMatch(/S19 by bob\s*· Manual/);
    expect(text).toMatch(/Placed\s*1 auto, 0 manual/);
    expect(w.findAll('[data-testid="ar-refused"]').length).toBe(1);
    expect(text).toContain("balance too low");
    expect(w.vm.form.max_sats_per_day).toBe(15000);
    expect(w.vm.pool.url).toBe("stratum+tcp://mine:3333");
  });

  it("lists warnings: no key, no pool, paused, error", async () => {
    call.mockResolvedValue(
      arStatus({
        has_key: false,
        pool: {},
        paused_until_ms: NOW + 1_800_000,
        error: "MRR down",
        rentals: [],
        proposals: [],
        log: [],
        last_check: null,
        next_check_ms: null,
        settings: { ...arStatus().settings, lanes: 0, auto: true },
      })
    );
    const w = await mountIt(C.AutoRentCard, { mint });
    const rows = Object.fromEntries(w.vm.rows.map((r: any) => [r[0], r[1]]));
    expect(rows["Base"]).toBe("No base");
    expect(rows["Last check"]).toBe("–");
    expect(rows["MRR key"]).toBe("Connect one first");
    expect(rows["Pool"]).toBe("Fill in the pool rentals mine into");
    expect(rows["Auto purchase"]).toMatch(/^Paused/);
    expect(rows["Error"]).toBe("MRR down");
    expect(w.text()).toContain("Nothing to rent.");
    expect(w.text()).toContain("Connect an MRR key to see rentals.");
    expect(w.find('[data-testid="ar-pill"]').text()).toBe("no MRR key");
  });

  it("fills the pool from the mine, shows the password, keeps defaults following", async () => {
    const pool = {
      url: "stratum+tcp://mine:3335",
      user: "asherp",
      default_url: "stratum+tcp://mine:3335",
      default_user: "asherp",
      pass_set: true,
      pass_auto: true,
      ready: true,
      saved: false,
    };
    call.mockResolvedValue(arStatus({ pool }));
    const w = await mountIt(C.AutoRentCard, { mint });
    expect(w.vm.pool.user).toBe("asherp");
    expect(w.vm.rows.find((r: any) => r[0] === "Pool")).toBeUndefined();
    expect(w.text()).toContain("Filled in from the mine");
    // Show asks the mine for the password.
    call.mockResolvedValueOnce(arStatus({ pool: { ...pool, pass: "pw=abc" } }));
    await w.vm.togglePass();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/autorent?reveal=1");
    expect(w.vm.pool.pass).toBe("pw=abc");
    // Saving untouched fields keeps them following the mine.
    call.mockResolvedValue(arStatus({ pool }));
    await w.vm.savePool();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/autorent", {
      body: { pool: { url: "", user: "" } },
    });
    expect(w.vm.shownPass).toBe(null);
    // Hide clears it; an edited prefix is saved.
    await w.vm.togglePass();
    await w.vm.togglePass();
    expect(w.vm.pool.pass).toBe("");
    w.vm.pool.user = "op";
    await w.vm.savePool();
    expect(call.mock.calls.at(-1)[2].body.pool.user).toBe("op");
    // Show failing says why.
    call.mockRejectedValueOnce(new Error("nope"));
    await w.vm.togglePass();
    expect(w.vm.shownPass).toBe(null);
  });

  it("puts the mine's password back over a typed one", async () => {
    const pool = {
      url: "stratum+tcp://mine:3335",
      user: "asherp",
      default_url: "stratum+tcp://mine:3335",
      default_user: "asherp",
      pass_set: true,
      pass_auto: false,
      ready: true,
      saved: true,
    };
    call.mockResolvedValue(arStatus({ pool }));
    const w = await mountIt(C.AutoRentCard, { mint });
    const btn = w.find('[data-testid="ar-reset-pass"]');
    expect(btn.text()).toBe("Use the mine's password");
    call.mockResolvedValue(arStatus({ pool: { ...pool, pass_auto: true } }));
    await w.vm.resetPass();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/autorent", {
      body: { pool: { pass: "" } },
    });
    await w.vm.$nextTick();
    expect(w.find('[data-testid="ar-reset-pass"]').exists()).toBe(false);
    expect(w.vm.pool.pass).toBe("");
  });

  it("copies the password; a shown one survives a poll", async () => {
    call.mockResolvedValue(arStatus());
    const w = await mountIt(C.AutoRentCard, { mint });
    const write = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: write },
      configurable: true,
    });
    call.mockResolvedValueOnce(
      arStatus({ pool: { ...arStatus().pool, pass: "pw=abc" } })
    );
    await w.find('[data-testid="ar-copy"]').trigger("click");
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/autorent?reveal=1");
    expect(write).toHaveBeenCalledWith("pw=abc");
    // Show, then a poll: still shown.
    call.mockResolvedValueOnce(
      arStatus({ pool: { ...arStatus().pool, pass: "pw=abc" } })
    );
    await w.vm.togglePass();
    await w.vm.load();
    expect(w.vm.pool.pass).toBe("pw=abc");
    // A failed copy says why.
    const notify = vi.spyOn(w.vm.$q, "notify");
    call.mockRejectedValueOnce(new Error("nope"));
    await w.vm.copyPass();
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "negative", message: "nope" })
    );
  });

  it("says whether each running rental is mining here", async () => {
    const r = (id: string, link?: string) => ({
      id,
      ths: 76,
      hours: 6,
      start_ms: NOW - 3_600_000,
      end_ms: NOW + 3_600_000,
      ended: false,
      cost_sats: 1000,
      worker: `mrr-${id}`,
      purpose: { kind: "extra" },
      ...(link ? { link } : {}),
    });
    call.mockResolvedValue(
      arStatus({ rentals: [r("a", "counted"), r("b", "uncounted"), r("c")] })
    );
    const w = await mountIt(C.AutoRentCard, { mint });
    const links = w.findAll('[data-testid="ar-link"]');
    expect(links.map((l) => l.text())).toEqual([
      "connected",
      "wrong password, not counted",
    ]);
    expect(links[1].classes()).toContain("text-negative");
    expect(links[0].classes()).not.toContain("text-negative");
  });

  it("hides itself on a mine without automatic renting", async () => {
    call.mockRejectedValue(
      new ApiError(404, "automatic renting is not set up")
    );
    const w = await mountIt(C.AutoRentCard, { mint });
    expect(w.find('[data-testid="autorent"]').exists()).toBe(false);
  });

  it("saves limits, pool and auto; rent asks twice", async () => {
    call.mockResolvedValue(arStatus());
    const w = await mountIt(C.AutoRentCard, { mint });
    expect(w.vm.form.finish_within_hours).toBe(6);
    expect(w.text()).toContain("Finish within 6 h");
    // Older mine: the slider stops at 18 min.
    expect(w.text()).toContain("18 min");
    w.vm.finishPos = 0;
    expect(w.vm.form.finish_within_hours).toBe(0.3);
    w.vm.form.max_sats_per_day = 12000;
    w.vm.finishPos = w.vm.finishPosOf(3);
    w.vm.dirty = true;
    // A poll while typing leaves the field alone.
    await w.vm.load();
    expect(w.vm.form.max_sats_per_day).toBe(12000);
    await w.vm.saveLimits();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/autorent", {
      body: {
        lanes: 3,
        max_sats_per_rental: 3000,
        max_sats_per_day: 12000,
        finish_within_hours: 3,
      },
    });
    expect(w.vm.dirty).toBe(false);
    await w.vm.savePool();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/autorent", {
      body: { pool: { url: "stratum+tcp://mine:3333", user: "op" } },
    });
    w.vm.pool.pass = "x";
    await w.vm.savePool();
    expect(call.mock.calls.at(-1)[2].body.pool.pass).toBe("x");
    await w.vm.setAuto(true);
    expect(call).toHaveBeenLastCalledWith(mint, "/api/autorent", {
      body: { auto: true },
    });
    await w.vm.setAuto(false);

    call.mockClear();
    await w.find('[data-testid="ar-rent"]').trigger("click");
    expect(call).not.toHaveBeenCalled();
    expect(w.find('[data-testid="ar-rent"]').text()).toContain(
      "Rent for 260 sats?"
    );
    // The second tap must come within 6 s; let the first run out.
    const st = vi.spyOn(window, "setTimeout");
    w.vm.rent("op.x");
    (st.mock.calls.at(-1)![0] as () => void)();
    expect(w.vm.armed).toBe("");
    expect(w.vm.armed).toBe("");
    w.vm.rent("op.accio-lumos");
    await w.vm.rent("op.accio-lumos");
    expect(call).toHaveBeenLastCalledWith(mint, "/api/autorent", {
      body: { rent: "op.accio-lumos" },
    });

    const notify = vi.spyOn(w.vm.$q, "notify");
    call.mockRejectedValueOnce(new Error("refused"));
    expect(await w.vm.setAuto(true)).toBe(false);
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "negative", message: "refused" })
    );
  });

  it("marks the form typed in from every field", async () => {
    call.mockResolvedValue(arStatus());
    const w = await mountIt(C.AutoRentCard, { mint });
    const inputs = w.findAllComponents({ name: "QInput" });
    expect(inputs.length).toBe(6);
    for (const c of inputs) {
      w.vm.dirty = false;
      c.vm.$emit("update:modelValue", "1");
      expect(w.vm.dirty).toBe(true);
    }
    // The Finish within slider too.
    w.vm.dirty = false;
    w.findComponent({ name: "QSlider" }).vm.$emit("update:modelValue", 30);
    expect(w.vm.dirty).toBe(true);
    expect(w.vm.finishPos).toBe(30);
  });

  it("shows renting… while a rental is under way", async () => {
    call.mockResolvedValue(arStatus({ renting: ["op.accio-lumos"] }));
    const w = await mountIt(C.AutoRentCard, { mint });
    expect(w.text()).toContain("renting…");
    expect(w.find('[data-testid="ar-rent"]').exists()).toBe(false);
  });
});

describe("ControlsTab", () => {
  it("saves markup and price source", async () => {
    const w = await mountIt(C.ControlsTab, { mint, snap: opSnap() });
    expect(w.vm.priceNote).toContain("Following MiningRigRentals");
    expect(w.vm.dirty).toBe(false);
    w.vm.markup = 10;
    expect(w.vm.dirty).toBe(true);
    w.vm.save();
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/controls", {
      body: expect.objectContaining({
        markup_bps: 1000,
        price_source: "market",
      }),
    });
    expect(w.emitted("changed")).toBeTruthy();

    w.vm.source = "fixed";
    expect(w.vm.priceNote).toContain("Selling at your fixed price");
    w.vm.fixed = "";
    const notify = vi.spyOn(w.vm.$q, "notify");
    w.vm.save();
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Enter a fixed price first" })
    );
    w.vm.fixed = 800;
    expect(w.vm.dirty).toBe(true);
    w.vm.save();
    await settle();
    expect(call.mock.calls.at(-1)[2].body.fixed_msat_per_pih).toBe(800);
  });

  it("prices from rental cost", async () => {
    const snap = opSnap();
    snap.op.mint.controls.price_source = "rental";
    (snap.op.mint.controls as any).rental_msat_per_pih = 780;
    const w = await mountIt(C.ControlsTab, { mint, snap });
    expect(w.vm.sourceOptions.map((o: any) => o.value)).toEqual([
      "market",
      "rental",
      "planned",
      "fixed",
    ]);
    expect(w.vm.priceNote).toBe(
      "Your running MRR rentals cost 780 msat/PiH with MRR's fee, before markup. Your own rigs don't count."
    );
    expect(w.text()).toContain("Markup over rental cost");
    expect(w.vm.dirty).toBe(false);
    w.vm.markup = 30;
    w.vm.save();
    await settle();
    expect(call.mock.calls.at(-1)[2].body).toEqual(
      expect.objectContaining({ markup_bps: 3000, price_source: "rental" })
    );
    // No rental cost known: says what it follows instead.
    const s2 = opSnap();
    s2.op.mint.controls.price_source = "rental";
    await w.setProps({ snap: s2 });
    expect(w.vm.priceNote).toBe(
      "No running MRR rental with a known cost: following MiningRigRentals."
    );
    const s3 = opSnap();
    s3.op.mint.controls.price_source = "rental";
    delete (s3.op.mint.controls as any).market;
    await w.setProps({ snap: s3 });
    expect(w.vm.priceNote).toContain("following the fallback price");
  });

  it("prices from what the planner would rent", async () => {
    const snap = opSnap();
    snap.op.mint.controls.price_source = "planned";
    (snap.op.mint.controls as any).planned_msat_per_pih = 729;
    (snap.op.mint.controls as any).rental_msat_per_pih = 780;
    const w = await mountIt(C.ControlsTab, { mint, snap });
    expect(w.vm.priceNote).toBe(
      "Each purchase is priced at what Automatic renting would pay, MRR's fee included, to finish it if redeemed at once (729 msat/PiH for 1,000 PiH now), before markup. When it would rent nothing: Your running MRR rentals cost 780 msat/PiH with MRR's fee, before markup. Your own rigs don't count."
    );
    expect(w.text()).toContain("Markup over rental cost");
    expect(w.vm.dirty).toBe(false);
    const s2 = opSnap();
    s2.op.mint.controls.price_source = "planned";
    await w.setProps({ snap: s2 });
    expect(w.vm.priceNote).toContain("if redeemed at once, before markup");
    expect(w.vm.priceNote).toContain("following MiningRigRentals");
  });

  it("types the fixed price in msat for small hash units", async () => {
    const { useSettingsStore } = await import("src/stores/settings");
    const settings = useSettingsStore();
    const before = settings.hashuDisplayUnit;
    const { setEhashShareScale } = await import("src/js/hashu");
    settings.hashuDisplayUnit = "EHASH";
    // No Hashpool day known: ehash has no size, so PiH (as for TiH).
    let w = await mountIt(C.ControlsTab, { mint, snap: opSnap() });
    expect(w.vm.fixedUnit).toEqual({ label: "msat/PiH", msatPerPih: 1 });
    // At scale 13, 1 ehash = 32 TiH = 1/32 PiH.
    setEhashShareScale(13);
    w = await mountIt(C.ControlsTab, { mint, snap: opSnap() });
    expect(w.vm.fixedUnit).toEqual({ label: "msat/ehash", msatPerPih: 32 });
    setEhashShareScale(null);
    settings.hashuDisplayUnit = "THD";
    w = await mountIt(C.ControlsTab, { mint, snap: opSnap() });
    expect(w.vm.fixedUnit.label).toBe("sats/THd");
    settings.hashuDisplayUnit = before;
  });

  it("loads only its own cards and has no sales toggle", async () => {
    const w = await mountIt(C.ControlsTab, { mint, snap: opSnap() });
    // The sat mints, ehash pools, expired epochs, reserve and terms cards
    // load theirs; nothing else.
    expect(call).toHaveBeenCalledTimes(6);
    expect(call).toHaveBeenCalledWith(mint, "/api/autorent");
    expect(call).toHaveBeenCalledWith(mint, "/api/reserve");
    expect(call).toHaveBeenCalledWith(mint, "/api/sat-mints");
    expect(call).toHaveBeenCalledWith(mint, "/api/ehash-mints");
    expect(call).toHaveBeenCalledWith(mint, "/api/expired-pool");
    expect(call).toHaveBeenCalledWith(mint, "/api/terms");
    expect(w.find('[data-testid="sales-toggle"]').exists()).toBe(false);
  });

  it("explains a mine with no market source, and reports errors", async () => {
    call.mockRejectedValue(new Error("bad"));
    const snap = opSnap();
    snap.op.mint.controls = { markup_bps: 0, heat_j_per_th: 30 } as any;
    const w = await mountIt(C.ControlsTab, { mint, snap });
    expect(w.vm.priceNote).toContain("no market source");
    expect(w.vm.hasPriceSource).toBe(false);
    const notify = vi.spyOn(w.vm.$q, "notify");
    w.vm.save();
    await settle();
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ type: "negative", message: "bad" })
    );
    const s2 = opSnap();
    s2.op.mint.controls.market = "esplora";
    delete (s2.op.mint.controls as any).market_msat_per_pih;
    await w.setProps({ snap: s2 });
    expect(w.vm.priceNote).toContain("recent blocks, which has no fresh");
  });
});

describe("MessagesTab", () => {
  it("lists conversations, marks read, replies and sends hashes", async () => {
    const snap = opSnap();
    const w = await mountIt(C.MessagesTab, { mint, snap });
    const rows = w.findAll('[data-testid="conversation"]');
    expect(rows.length).toBe(2);
    const peer = snap.inbox.conversations[0].peer;
    expect(w.vm.short(peer)).toContain("…");
    expect(w.vm.short("npub1short")).toBe("npub1short");
    expect(w.vm.preview(w.vm.lastOf(w.vm.conversations[0]))).toMatch(
      /^You: Hashes .* · tip$/
    );
    expect(w.vm.preview(w.vm.lastOf(w.vm.conversations[1]))).toBe("{not json");
    expect(w.vm.preview(undefined)).toBe("");
    expect(w.vm.hashesOf('{"a":1}')).toBeNull();

    await rows[0].trigger("click");
    await settle();
    expect(call).toHaveBeenCalledWith(mint, "/api/inbox/read", {
      body: { peer },
    });
    expect(w.text()).toContain("hello");

    w.vm.text = "   ";
    await w.vm.reply();
    w.vm.text = " hi ";
    await w.vm.reply();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/inbox/reply", {
      body: { peer, text: "hi" },
    });
    expect(w.vm.text).toBe("");

    w.vm.hashesOpen = true;
    await settle();
    w.vm.amount = 2048;
    w.vm.note = " thanks ";
    await w.vm.sendHashes();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/inbox/send-hashes", {
      body: { peer, amount_tih: 2048, note: "thanks" },
    });
    expect(w.vm.hashesOpen).toBe(false);
  });

  it("dates hashes to a future epoch picked from the plan", async () => {
    const nowS = Math.round(NOW / 1000);
    call.mockImplementation(async (_m: any, path: string) =>
      path === "/api/plan"
        ? {
            upcoming: [
              { epoch: 460, current: true, in_window: true, free_tih: 50 },
              {
                epoch: 461,
                in_window: true,
                starts_at: nowS + 3 * 86_400,
                free_tih: 4096,
              },
              { epoch: 462, in_window: true, free_tih: 0 },
              { epoch: 463, in_window: false, free_tih: 9999 },
            ],
          }
        : {}
    );
    const snap = opSnap();
    const w = await mountIt(C.MessagesTab, { mint, snap });
    const peer = snap.inbox.conversations[0].peer;
    await w.vm.openPeer(peer);
    w.vm.hashesOpen = true;
    await settle();
    await settle();
    expect(call).toHaveBeenCalledWith(mint, "/api/plan");
    // Current, and only future epochs in the window with room left.
    expect(w.vm.epochOptions.map((o: any) => o.value)).toEqual([null, 461]);
    expect(w.vm.epochOptions[0].label).toBe("Current epoch 460");
    expect(w.vm.epochWhy).toBe("");
    expect(w.vm.epochOptions[1].label).toMatch(
      /^Epoch 461 · starts in 3 d · .* free$/
    );
    w.vm.epoch = 461;
    w.vm.amount = 1536;
    await settle();
    expect(document.body.textContent).toContain("Dated to epoch 461");
    const notify = vi.spyOn(w.vm.$q, "notify");
    await w.vm.sendHashes();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/inbox/send-hashes", {
      body: { peer, amount_tih: 1536, note: "", epoch: 461 },
    });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Hashes for epoch 461 sent" })
    );
    expect(w.vm.epoch).toBeNull();

    // A picked epoch that left the plan goes back to the current one.
    w.vm.epoch = 462;
    await w.vm.loadEpochs();
    expect(w.vm.epoch).toBeNull();
    // Epochs off: the picker stays, with only the current epoch and why.
    call.mockRejectedValue(new Error("404"));
    await w.vm.loadEpochs();
    expect(w.vm.epochOptions).toEqual([
      { label: "Current epoch", value: null },
    ]);
    expect(w.vm.epochWhy).toMatch(/doesn't sell by epoch/);
  });

  it("keeps the epoch picker and says why when no future epoch is in the horizon", async () => {
    const nowS = Math.round(NOW / 1000);
    let plan: any = {
      horizon_hours: 24,
      upcoming: [
        { epoch: 485, current: true, in_window: true, free_tih: 50 },
        { epoch: 486, in_window: false, starts_at: nowS + 5 * 86_400 },
        { epoch: 487, in_window: false, starts_at: nowS + 19 * 86_400 },
      ],
    };
    call.mockImplementation(async (_m: any, path: string) =>
      path === "/api/plan" ? plan : {}
    );
    const snap = opSnap();
    const w = await mountIt(C.MessagesTab, { mint, snap });
    await w.vm.openPeer(snap.inbox.conversations[0].peer);
    w.vm.hashesOpen = true;
    await settle();
    await settle();
    expect(w.vm.epoch).toBeNull();
    expect(w.vm.epochOptions).toEqual([
      { label: "Current epoch 485", value: null },
    ]);
    expect(w.vm.epochWhy).toBe(
      "Epoch 486 starts in 5 d, past your 24 h horizon. " +
        "Raise the horizon on the Stock tab to send into it."
    );
    expect(
      document.querySelector('[data-testid="epoch-select"]')
    ).not.toBeNull();

    // No horizon reported, no start time: still a sentence.
    plan = {
      upcoming: [
        { epoch: 485, current: true, in_window: true },
        { epoch: 486, in_window: false },
      ],
    };
    await w.vm.loadEpochs();
    expect(w.vm.horizonHours).toBeNull();
    expect(w.vm.epochWhy).toMatch(
      /^Epoch 486 starts in 0 s, past your horizon\./
    );

    // In the window but nothing left to sell.
    plan = {
      horizon_hours: 336,
      upcoming: [
        { epoch: 485, current: true, in_window: true },
        { epoch: 486, in_window: true, free_tih: 0 },
      ],
    };
    await w.vm.loadEpochs();
    expect(w.vm.epochWhy).toBe(
      "Future epochs inside your horizon are sold out."
    );
  });

  it("shows a long thread as one oldest-first column that scrolls to the newest", async () => {
    const snap = opSnap();
    const conv = snap.inbox.conversations[0];
    conv.messages = Array.from({ length: 30 }, (_, i) => ({
      id: `m${i}`,
      text: `msg ${i}`,
      outgoing: i % 2 === 0,
      created_at: 1_000 + ((i * 7) % 30),
    }));
    const w = await mountIt(C.MessagesTab, { mint, snap });
    await w.vm.openPeer(conv.peer);
    await settle();
    const thread = w.get('[data-testid="thread"]');
    expect(thread.classes()).toContain("no-wrap");
    const times = w.vm.thread.map((m: any) => m.created_at);
    expect(times).toEqual([...times].sort((a: number, b: number) => a - b));
    const el = thread.element as HTMLElement;
    Object.defineProperty(el, "scrollHeight", { value: 900 });
    w.vm.scrollToEnd();
    expect(el.scrollTop).toBe(900);
    w.vm.peer = "";
    await settle();
    w.vm.scrollToEnd();
  });

  it("starts a conversation with any npub or hex key", async () => {
    const snap = opSnap();
    const w = await mountIt(C.MessagesTab, { mint, snap });
    const input = w.find('input[data-testid="new-peer"]');
    await input.setValue("nope");
    await w.find('[data-testid="new-message"]').trigger("click");
    expect(w.vm.toError).toBe("Not an npub");
    expect(w.vm.peer).toBe("");
    await input.setValue("x");
    expect(w.vm.toError).toBe("");

    const npub = "npub1" + "a".repeat(58);
    await input.setValue(` ${npub} `);
    await input.trigger("keydown", { key: "Enter" });
    await settle();
    expect(w.vm.peer).toBe(npub);
    expect(w.vm.to).toBe("");
    expect(w.text()).toContain(npub);
    expect(
      w.find('textarea[data-testid="reply-input"]').attributes("placeholder")
    ).toBe("Message");
    expect(call).not.toHaveBeenCalled();
    w.vm.text = "hello";
    await w.vm.reply();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/inbox/reply", {
      body: { peer: npub, text: "hello" },
    });
    w.vm.hashesOpen = true;
    await settle();
    await w.vm.sendHashes();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/inbox/send-hashes", {
      body: { peer: npub, amount_tih: 1024, note: "" },
    });

    // The mine lists it by hex once sent; the open thread follows.
    const hex = "ab".repeat(32);
    const s2 = opSnap();
    s2.inbox.conversations.push({
      peer: hex,
      npub,
      last_at: NOW,
      unread: 0,
      messages: [{ text: "hello", outgoing: true, created_at: NOW / 1000 }],
    });
    await w.setProps({ snap: s2 });
    expect(w.vm.current.peer).toBe(hex);

    // Typing a known contact (hex, any case) opens it by its key.
    w.vm.peer = "";
    await settle();
    w.vm.to = hex.toUpperCase();
    w.vm.startNew();
    await settle();
    expect(w.vm.peer).toBe(hex);
  });

  it("shows Nostr profile names for conversations and a new npub", async () => {
    const snap = opSnap();
    snap.inbox.relays = ["wss://mine.relay"];
    const peer = snap.inbox.conversations[0].peer;
    const npub = "npub1" + "a".repeat(58);
    loadProfiles.mockImplementation(async () => {
      names[peer] = "Alice";
      names[npub] = "Bob";
      return 2;
    });
    const w = await mountIt(C.MessagesTab, { mint, snap });
    await settle();
    expect(loadProfiles).toHaveBeenCalledWith(
      snap.inbox.conversations.map((c: any) => c.peer),
      ["wss://mine.relay"]
    );
    expect(w.find('[data-testid="peer-name"]').text()).toBe("Alice");
    w.vm.to = npub;
    w.vm.startNew();
    await settle();
    expect(loadProfiles).toHaveBeenLastCalledWith(
      expect.arrayContaining([npub]),
      ["wss://mine.relay"]
    );
    expect(w.find('[data-testid="thread-name"]').text()).toBe("Bob");
    expect(w.text()).toContain(npub);
    delete names[peer];
    delete names[npub];
    loadProfiles.mockReset();
    loadProfiles.mockImplementation(async () => 0);
  });

  it("reports failed replies and sends", async () => {
    const w = await mountIt(C.MessagesTab, { mint, snap: opSnap() });
    await w.vm.openPeer("npub1short");
    expect(call).not.toHaveBeenCalled();
    call.mockRejectedValue(new Error("relay down"));
    const notify = vi.spyOn(w.vm.$q, "notify");
    w.vm.text = "hi";
    await w.vm.reply();
    await w.vm.sendHashes();
    expect(notify).toHaveBeenCalledTimes(2);
    expect(w.vm.busy).toBe("");
  });
});

describe("PlannerTab", () => {
  const plan = {
    upcoming: [
      { epoch: "100", current: true, planned_ths: 5, start_ms: NOW },
      { epoch: "101", planned_ths: 5, start_ms: NOW + 86_400_000 },
      { epoch: "102", start_ms: NOW + 2 * 86_400_000 },
    ],
  };

  it("loads the plan, edits and saves only changes", async () => {
    call.mockResolvedValue(plan);
    const w = await mountIt(C.PlannerTab, { mint, snap: opSnap() });
    expect(w.findAll('[data-testid="plan-row"]').length).toBeGreaterThan(0);
    expect(w.vm.dirty).toBe(false);
    w.vm.edits["101"] = "";
    w.vm.edits["102"] = 8;
    expect(w.vm.changes).toEqual({ 101: null, 102: 8 });
    await w.vm.save();
    expect(call).toHaveBeenCalledWith(mint, "/api/plan", {
      body: { epochs: { 101: null, 102: 8 } },
    });
    w.vm.edits["102"] = 9;
    w.vm.reset();
    expect(w.vm.dirty).toBe(false);
  });

  it("explains a mine without epochs and reports save errors", async () => {
    call.mockRejectedValue(new ApiError(404, "nf"));
    const w = await mountIt(C.PlannerTab, { mint, snap: opSnap() });
    expect(w.vm.error).toContain("HASHU_EPOCHS=true");
    call.mockRejectedValue(new Error("boom"));
    await w.vm.load();
    expect(w.vm.error).toBe("boom");
    const notify = vi.spyOn(w.vm.$q, "notify");
    await w.vm.save();
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ type: "negative" })
    );
  });
});

describe("SupplierDashboard", () => {
  const snap = {
    supplier: {
      name: "alice",
      stratum: { url: "stratum+tcp://alice.example:3333" },
      capacity: { available_tih: 2048, hashrate_ths: 3 },
      ask_sats_per_eih: 100,
    },
    settings: {
      ask_sats_per_eih: 100,
      horizon_hours: 12,
      lnurl: "a@b.c",
      npub: "",
    },
  };

  it("saves settings and restocks", async () => {
    const w = await mountIt(C.SupplierDashboard, { mint: supplierMint, snap });
    expect(w.vm.workerPattern).toBe("alice.<rig>");
    expect(w.vm.workerRules).toMatchObject({ kind: "supplier", secret: true });
    expect(w.vm.askHint).toMatch(/^≈ /);
    await w.vm.save();
    expect(call).toHaveBeenLastCalledWith(supplierMint, "/api/settings", {
      body: {
        ask_sats_per_eih: 100,
        horizon_hours: 12,
        lnurl: "a@b.c",
        npub: null,
      },
    });
    await w.vm.restock();
    expect(call).toHaveBeenLastCalledWith(supplierMint, "/api/restock", {
      method: "POST",
    });
    expect(w.emitted("changed")?.length).toBe(2);
  });

  it("opens the planner tab from the URL and reports errors", async () => {
    await router.push("/?tab=planner");
    call.mockRejectedValue(new Error("x"));
    const w = await mountIt(C.SupplierDashboard, {
      mint: supplierMint,
      snap: { supplier: {} },
    });
    expect(w.vm.tab).toBe("planner");
    expect(w.vm.workerPattern).toBe("name.<rig>");
    expect(w.vm.askHint).toBe("");
    const notify = vi.spyOn(w.vm.$q, "notify");
    await w.vm.save();
    await w.vm.restock();
    expect(notify).toHaveBeenCalledTimes(2);
  });
});

describe("AddWorkerDialog", () => {
  it("builds worker settings for each kind of rule", async () => {
    const w = await mountIt(C.AddWorkerDialog, {
      modelValue: false,
      rules: {
        kind: "operator",
        stratum: "stratum+tcp://m:3333",
        secret: true,
      },
    });
    await w.setProps({ modelValue: true });
    await settle();
    expect(document.body.textContent).toContain("Stratum");
    expect(w.vm.needsSecret).toBe(true);
    expect(w.vm.note).toContain("pw= rig secret");
    w.vm.rig = "my rig!";
    expect(w.vm.cleanRig).not.toBe("my rig!");
    expect(w.vm.rigHint).toContain("Saved as");
    w.vm.rig = "rig1";
    w.vm.account = "acct";
    w.vm.secret = "s3";
    expect(w.vm.rigHint).toContain("Letters");
    expect(w.vm.worker).toContain("rig1");
    expect(w.vm.allText).toContain("Worker:");
    expect(w.vm.rows[2].value).toContain("pw=s3");

    await w.setProps({
      rules: { kind: "operator", prefix: "op", secret: true },
    });
    expect(w.vm.needsSecret).toBe(true);
    expect(w.vm.worker).toBe("op.rig1");
    await w.setProps({ rules: { kind: "operator", prefix: "op" } });
    expect(w.vm.needsSecret).toBe(false);
    expect(w.vm.note).toContain("Set a rig secret first");
    // A secret just set in Rig secret fills in when the dialog opens.
    await w.setProps({ modelValue: false, presetSecret: "fresh-one" });
    await w.setProps({ modelValue: true });
    expect(w.vm.secret).toBe("fresh-one");
    await w.setProps({ rules: { kind: "operator", open: true } });
    expect(w.vm.note).toContain("Any rig on this Stratum");
    await w.setProps({
      rules: { kind: "supplier", prefix: "alice", secret: true },
    });
    expect(w.vm.needsSecret).toBe(true);
    expect(w.vm.note).toContain("sign-up");
    expect(w.vm.secretLabel).toBe("Rig secret");

    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    const notify = vi.spyOn(w.vm.$q, "notify");
    w.vm.copy("x", "Worker");
    await settle();
    expect(notify).toHaveBeenCalled();
  });
});

describe("RigSecretCard", () => {
  const rs = (extra: any = {}) => ({
    available: true,
    set: true,
    source: "env",
    env: true,
    previous_secret_rigs: 0,
    ...extra,
  });

  it("generates a secret, shows it once and drops the old one", async () => {
    call.mockResolvedValue(rs());
    const w = await mountIt(C.RigSecretCard, { mint });
    expect(call).toHaveBeenCalledWith(mint, "/api/rig-secret");
    expect(w.vm.status).toContain("HASHU_OPERATOR_SECRET_SHA256");
    expect(w.find('[data-testid="rig-secret-clear"]').exists()).toBe(false);
    call.mockResolvedValue(
      rs({ source: "settings", previous_secret_rigs: 2, secret: "abc_DEF" })
    );
    await w.vm.generate();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/rig-secret", {
      body: { generate: true },
    });
    await settle();
    expect(w.vm.shown).toBe("abc_DEF");
    expect(w.vm.state.secret).toBeUndefined();
    expect(w.emitted("secret")?.[0]).toEqual(["abc_DEF"]);
    expect(w.vm.status).toBe("Set here.");
    expect(w.text()).toContain("pw=abc_DEF");
    expect(w.text()).toContain("2 rigs still on the old secret");
    expect(localStorage.length).toBe(0);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    const notify = vi.spyOn(w.vm.$q, "notify");
    w.vm.copy();
    await settle();
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("pw=abc_DEF");
    call.mockResolvedValue(rs({ source: "settings", previous_secret_rigs: 1 }));
    await w.vm.drop();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/rig-secret", {
      body: { drop_previous: true },
    });
    expect(w.vm.previousText).toBe("1 rig still on the old secret");
    // Clear goes back to the env secret and forgets the shown one.
    await settle();
    expect(w.find('[data-testid="rig-secret-clear"]').exists()).toBe(true);
    call.mockResolvedValue(rs());
    await w.vm.clear();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/rig-secret", {
      body: { clear: true },
    });
    expect(w.vm.shown).toBe("");
    expect(w.emitted("secret")?.at(-1)).toEqual([""]);
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Using the env secret" })
    );
  });

  it("checks a typed secret and shows errors", async () => {
    call.mockResolvedValue(rs());
    const w = await mountIt(C.RigSecretCard, { mint });
    w.vm.typing = true;
    w.vm.typed = "short";
    expect(w.vm.typedError).toBe("12 to 128 characters");
    w.vm.typed = "has space in it";
    expect(w.vm.typedError).toBe("No spaces or commas");
    call.mockClear();
    await w.vm.saveTyped();
    expect(call).not.toHaveBeenCalled();
    w.vm.typed = " my-own-secret-1 ";
    expect(w.vm.typedError).toBe("");
    const notify = vi.spyOn(w.vm.$q, "notify");
    call.mockRejectedValue(new ApiError(400, "nope"));
    await w.vm.saveTyped();
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ message: "nope" })
    );
    expect(w.vm.typing).toBe(true);
    call.mockResolvedValue(
      rs({ source: "settings", secret: "my-own-secret-1" })
    );
    await w.vm.saveTyped();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/rig-secret", {
      body: { secret: "my-own-secret-1" },
    });
    expect(w.vm.typing).toBe(false);
    expect(w.vm.typed).toBe("");
    expect(w.vm.shown).toBe("my-own-secret-1");
  });

  it("asks before closing an open mine", async () => {
    call.mockResolvedValue(
      rs({ set: false, source: null, env: false, previous_secret_rigs: 0 })
    );
    const w = await mountIt(C.RigSecretCard, { mint });
    expect(w.vm.status).toContain("any rig");
    expect(w.vm.note).toContain("With a secret");
    const handlers: any = {};
    const chain: any = {
      onOk: (f: any) => ((handlers.ok = f), chain),
      onCancel: (f: any) => ((handlers.cancel = f), chain),
      onDismiss: (f: any) => ((handlers.dismiss = f), chain),
    };
    const dialog = vi.spyOn(w.vm.$q, "dialog").mockReturnValue(chain);
    call.mockClear();
    const no = w.vm.generate();
    handlers.cancel();
    await no;
    expect(dialog).toHaveBeenCalled();
    expect(call).not.toHaveBeenCalled();
    call.mockResolvedValue(rs({ source: "settings", secret: "s" }));
    const yes = w.vm.generate();
    handlers.ok();
    await yes;
    expect(call).toHaveBeenCalledWith(mint, "/api/rig-secret", {
      body: { generate: true },
    });
  });

  it("is hidden on a mine without the setting", async () => {
    call.mockRejectedValue(new ApiError(404, "not found"));
    const w = await mountIt(C.RigSecretCard, { mint });
    expect(w.find('[data-testid="rig-secret"]').exists()).toBe(false);
    call.mockResolvedValue({ available: false });
    await w.vm.load();
    await settle();
    expect(w.find('[data-testid="rig-secret"]').exists()).toBe(false);
  });
});

describe("HashrateChart", () => {
  it("draws the total and a band per rig", async () => {
    const w = await mountIt(C.HashrateChart, { samples: samples(600) });
    expect(w.vm.spanLabel).toBe("30 min");
    expect(w.vm.points.length).toBeGreaterThan(1);
    expect(w.vm.path).toMatch(/^M/);
    expect(w.vm.area).toMatch(/Z$/);
    expect(w.vm.bands.map((b: any) => b.name)).toEqual(["a", "b"]);
    expect(w.vm.grid).toHaveLength(2);
    expect(w.find("svg").exists()).toBe(true);
  });

  it("puts rigs beyond the colour slots under Other", async () => {
    const s: any[] = [];
    const t0 = NOW - 300_000;
    for (let i = 0; i <= 300; i++) {
      const rigs: Record<string, number> = {};
      for (let r = 0; r < 9; r++) rigs[`op.r${r}`] = i * 1e12;
      s.push({ t_ms: t0 + i * 1000, total_hashes: i * 9e12, rigs });
    }
    const w = await mountIt(C.HashrateChart, { samples: s });
    const names = w.vm.bands.map((b: any) => b.name);
    expect(names).toHaveLength(8);
    expect(names.at(-1)).toBe("Other (2 rigs)");
  });

  it("draws long spans in longer slots, with numbered connections", async () => {
    const s: any[] = [];
    const t0 = NOW - 6 * 3_600_000;
    for (let i = 0; i <= 360; i++) {
      s.push({
        t_ms: t0 + i * 60_000,
        total_hashes: i * 2e14,
        rigs: { "op.mrr": i * 1e14, "op.mrr#2": i * 1e14 },
      });
    }
    const w = await mountIt(C.HashrateChart, {
      samples: s,
      spanMs: 6 * 3_600_000,
      slotMs: 300_000,
      avgMs: 300_000,
    });
    expect(w.vm.spanLabel).toBe("6 h");
    expect(w.vm.points.length).toBe(71);
    expect(w.vm.bands.map((b: any) => b.name)).toEqual(["mrr", "mrr #2"]);
    const w2 = await mountIt(C.HashrateChart, {
      samples: s,
      spanMs: 7 * 24 * 3_600_000,
    });
    expect(w2.vm.spanLabel).toBe("7 days");
  });

  it("is empty with no samples", async () => {
    const w = await mountIt(C.HashrateChart, { samples: [] });
    expect(w.vm.points).toEqual([]);
    expect(w.vm.path).toBe("");
    expect(w.vm.area).toBe("");
    expect(w.vm.bands).toEqual([]);
    expect(w.vm.max).toBe(1);
  });
});

describe("NiceHashCard", () => {
  const set = {
    connected: true,
    source: "gui",
    key_hint: "…7f3e",
    org_id: "org-1",
    last_check: {
      at_ms: NOW,
      balance: { currency: "BTC", available: 0.00125, total: 0.00131 },
    },
  };

  it("shows the key masked, the org and the last balance check", async () => {
    call.mockResolvedValue(set);
    const w = await mountIt(C.NiceHashCard, { mint });
    expect(call).toHaveBeenCalledWith(mint, "/api/nicehash");
    const text = w.find('[data-testid="nicehash-set"]').text();
    expect(text).toContain("Key …7f3e");
    expect(text).toContain("set here");
    expect(text).toContain("org-1");
    expect(text).toContain("0.00125 BTC available (0.00131 total)");
    expect(w.find('[data-testid="nicehash-clear"]').exists()).toBe(true);
    w.vm.st = { ...set, source: "env", last_check: null };
    await w.vm.$nextTick();
    expect(w.text()).toContain("from NICEHASH_API_KEY");
    expect(w.text()).toContain("not checked yet");
    w.vm.st = {
      ...set,
      last_check: { at_ms: NOW, error: "Invalid organization" },
    };
    await w.vm.$nextTick();
    const check = w.find('[data-testid="nicehash-check"]');
    expect(check.text()).toContain("Check failed");
    expect(check.classes()).toContain("text-negative");
  });

  it("asks for all three parts and says when nothing is set", async () => {
    call.mockResolvedValue({ connected: false });
    const w = await mountIt(C.NiceHashCard, { mint });
    expect(w.find('[data-testid="nicehash-unset"]').exists()).toBe(true);
    expect(w.find('[data-testid="nicehash-clear"]').exists()).toBe(false);
    expect(w.find('[data-testid="nicehash-secret"]').attributes("type")).toBe(
      "password"
    );
    w.vm.key = "k";
    w.vm.secret = "s";
    expect(w.vm.complete).toBe(false);
    await w.vm.save(); // no org: nothing sent
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("says an older mine can't take a key", async () => {
    call.mockRejectedValue(new Error("404"));
    const w = await mountIt(C.NiceHashCard, { mint });
    expect(w.find('[data-testid="nicehash-older"]').exists()).toBe(true);
  });

  it("saves the key, drops the secret even when refused", async () => {
    call.mockResolvedValue({ connected: false });
    const w = await mountIt(C.NiceHashCard, { mint });
    const notify = vi.spyOn(w.vm.$q, "notify");
    call.mockRejectedValueOnce(new Error("NiceHash refused the key"));
    Object.assign(w.vm, { key: "k ", secret: " s", orgId: "bad" });
    await w.vm.save();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/nicehash", {
      body: { key: "k", secret: "s", org_id: "bad" },
    });
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "negative" })
    );
    expect(w.vm.secret).toBe("");
    expect(w.vm.key).toBe("k ");
    call.mockResolvedValueOnce(set);
    Object.assign(w.vm, { secret: "s", orgId: "org-1" });
    await w.vm.save();
    expect(w.vm.st.connected).toBe(true);
    expect([w.vm.key, w.vm.secret, w.vm.orgId]).toEqual(["", "", ""]);
    // Busy: a second save waits.
    Object.assign(w.vm, { key: "a", secret: "b", orgId: "c", busy: "x" });
    await w.vm.save();
    expect(call).toHaveBeenCalledTimes(3);
  });

  it("rechecks the balance and clears after asking", async () => {
    call.mockResolvedValue(set);
    const w = await mountIt(C.NiceHashCard, { mint });
    await w.find('[data-testid="nicehash-check-btn"]').trigger("click");
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/nicehash", {
      body: { check: true },
    });
    w.vm.busy = "x";
    expect(w.vm.check()).toBeUndefined();
    w.vm.busy = "";
    vi.spyOn(w.vm.$q, "dialog").mockReturnValue({
      onOk: (f: () => void) => f(),
    } as any);
    call.mockResolvedValueOnce({ connected: false });
    await w.find('[data-testid="nicehash-clear"]').trigger("click");
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/nicehash", {
      body: { clear: true },
    });
    expect(w.vm.st.connected).toBe(false);
  });
});

describe("SatMintsCard", () => {
  const list = {
    mints: [
      { url: "https://sats.example", balance_sats: 0, trusted: true },
      {
        url: "https://other.example",
        balance_sats: 3,
        trusted: true,
        last_melt: { at_ms: 1, sats: 40, fee_sats: 1 },
      },
      {
        url: "https://gone.example",
        balance_sats: 5,
        trusted: false,
        last_melt: { at_ms: 1, sats: 0, fee_sats: 0, error: "no route" },
      },
    ],
    max: 20,
    melt_at_sats: null,
    max_melt_at_sats: 100000000,
  };

  it("lists the mints with what the mine holds there", async () => {
    call.mockResolvedValue(list);
    const w = await mountIt(C.SatMintsCard, { mint });
    expect(call).toHaveBeenCalledWith(mint, "/api/sat-mints");
    const rows = w.findAll('[data-testid="sat-mint"]');
    expect(rows).toHaveLength(3);
    expect(rows[0].text()).toContain("sats.example");
    expect(rows[1].text()).toContain("held");
    expect(rows[1].text()).toContain("Last melt");
    expect(rows[2].text()).toContain("no longer taken");
    expect(rows[2].text()).toContain("failed");
    // Melt now only where sats are held; no remove for an untrusted mint.
    expect(rows[0].find('[data-testid="sat-mint-melt"]').exists()).toBe(false);
    expect(rows[1].find('[data-testid="sat-mint-melt"]').exists()).toBe(true);
    expect(rows[2].find('[data-testid="sat-mint-remove"]').exists()).toBe(
      false
    );
    expect(w.vm.trustedCount).toBe(2);
    expect(w.find('[data-testid="sat-batch-note"]').text()).toContain("Off");
    expect(w.find('[data-testid="sat-custody-note"]').text()).toContain("IOU");
  });

  it("shows none on a mine without the list, and no batch settings", async () => {
    call.mockRejectedValue(new Error("404"));
    const w = await mountIt(C.SatMintsCard, { mint });
    expect(w.find('[data-testid="sat-mints-none"]').exists()).toBe(true);
    expect(w.find('[data-testid="sat-melt-at"]').exists()).toBe(false);
  });

  it("an older mine's rows still read", async () => {
    call.mockResolvedValue({
      mints: [{ url: "https://sats.example", balance_sats: 2 }],
    });
    const w = await mountIt(C.SatMintsCard, { mint });
    expect(w.find('[data-testid="sat-mint"]').text()).toContain("2 sat");
    expect(w.vm.batchable).toBe(false);
  });

  it("adds a mint, and keeps the URL when the mine refuses it", async () => {
    const w = await mountIt(C.SatMintsCard, { mint });
    const notify = vi.spyOn(w.vm.$q, "notify");
    await w.vm.add(); // nothing typed: nothing sent
    expect(call).toHaveBeenCalledTimes(1);
    call.mockRejectedValueOnce(new Error("didn't answer as a Cashu mint"));
    w.vm.url = "https://nope.example";
    await w.vm.add();
    await settle();
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "negative" })
    );
    expect(w.vm.url).toBe("https://nope.example");
    call.mockResolvedValueOnce(list);
    w.vm.url = " https://sats.example ";
    await w.vm.add();
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/sat-mints", {
      body: { add: "https://sats.example" },
    });
    expect(w.vm.url).toBe("");
    expect(w.vm.mints).toHaveLength(3);
  });

  it("removes a mint after asking", async () => {
    call.mockResolvedValue(list);
    const w = await mountIt(C.SatMintsCard, { mint });
    vi.spyOn(w.vm.$q, "dialog").mockReturnValue({
      onOk: (f: () => void) => f(),
    } as any);
    call.mockResolvedValueOnce({ mints: [list.mints[1]], max: 20 });
    await w.find('[data-testid="sat-mint-remove"]').trigger("click");
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/sat-mints", {
      body: { remove: "https://sats.example" },
    });
    expect(w.vm.mints).toHaveLength(1);
  });

  it("melts held sats by hand, and reloads the row when that fails", async () => {
    call.mockResolvedValue(list);
    const w = await mountIt(C.SatMintsCard, { mint });
    const notify = vi.spyOn(w.vm.$q, "notify");
    call.mockResolvedValueOnce(list);
    await w.find('[data-testid="sat-mint-melt"]').trigger("click");
    await settle();
    expect(call).toHaveBeenCalledWith(mint, "/api/sat-mints", {
      body: { melt: "https://other.example" },
    });
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ message: expect.stringContaining("Melted") })
    );
    call.mockRejectedValueOnce(new Error("no route"));
    await w.vm.melt("https://other.example");
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/sat-mints");
    // Busy: a second melt waits.
    w.vm.busy = "x";
    expect(w.vm.melt("https://other.example")).toBeUndefined();
  });

  it("sets and clears the batch threshold", async () => {
    call.mockResolvedValue(list);
    const w = await mountIt(C.SatMintsCard, { mint });
    expect(w.vm.meltAtChanged).toBe(false);
    w.vm.meltAtInput = 0;
    expect(w.vm.meltAtChanged).toBe(false);
    w.vm.meltAtInput = 1.5;
    expect(w.vm.meltAtChanged).toBe(false);
    expect(w.vm.saveMeltAt()).toBeUndefined();
    w.vm.meltAtInput = 500;
    expect(w.vm.meltAtChanged).toBe(true);
    call.mockResolvedValueOnce({ ...list, melt_at_sats: 500 });
    await w.vm.saveMeltAt();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/sat-mints", {
      body: { melt_at_sats: 500 },
    });
    expect(w.vm.meltAt).toBe(500);
    await w.vm.$nextTick();
    expect(w.find('[data-testid="sat-batch-note"]').text()).toContain(
      "held per mint"
    );
    w.vm.meltAtInput = "";
    call.mockResolvedValueOnce(list);
    await w.vm.saveMeltAt();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/sat-mints", {
      body: { melt_at_sats: null },
    });
    expect(w.vm.meltAt).toBe(null);
  });
});

describe("ExpiredPoolCard", () => {
  const off = {
    available: true,
    on: false,
    mint: "https://mint.hashpool.dev",
    stratum: "stratum+tcp://pool.example:3333",
    worker: "hashu",
    source: "env",
    default_worker: "hashu",
    user: null,
    since_epoch: null,
    current_epoch: 446,
    ends_at: Math.floor(NOW / 1000) + 86400,
    sealed: {},
    backups: [],
    max_backups: 3,
  };
  const on = {
    ...off,
    on: true,
    source: "settings",
    user: "02ab.hashu",
    since_epoch: 445,
    sealed: {
      ks: { epoch: 445, owed_tih: 3072, claimed_tih: 0, settled: false },
      ks2: { epoch: 444, owed_tih: 1, claimed_tih: 1, settled: true },
    },
    backups: [
      { mint: "https://backup.pool", stratum: "stratum+tcp://backup.pool:1" },
    ],
  };

  it("stays hidden on a mine without epochs or without the setting", async () => {
    call.mockResolvedValue({ ...off, available: false });
    let w = await mountIt(C.ExpiredPoolCard, { mint });
    expect(call).toHaveBeenCalledWith(mint, "/api/expired-pool");
    expect(w.find('[data-testid="expired-pool"]').exists()).toBe(false);
    call.mockRejectedValue(new Error("404"));
    w = await mountIt(C.ExpiredPoolCard, { mint });
    expect(w.find('[data-testid="expired-pool"]').exists()).toBe(false);
  });

  it("lists each sealed epoch with the ehash held for it, by pool", async () => {
    call.mockResolvedValue({
      ...on,
      sealed: {
        a: {
          epoch: 443,
          owed_tih: 2048,
          claimed_tih: 0,
          mined: true,
          settled: false,
          ehash: { u1: 58 },
        },
        b: {
          epoch: 444,
          owed_tih: 5120,
          claimed_tih: 1024,
          mined: true,
          settled: true,
          ehash: { u2: 96, u3: 31, u4: 12 },
          pools: { u4: "https://backup.pool" },
        },
        c: {
          epoch: 445,
          owed_tih: 3072,
          claimed_tih: 0,
          mined: false,
          settled: false,
        },
        d: {
          epoch: 446,
          owed_tih: 4096,
          claimed_tih: 0,
          mined: false,
          settled: false,
          topup_tih: 1024,
          ehash: { u5: 96 },
        },
      },
    });
    const w = await mountIt(C.ExpiredPoolCard, { mint });
    const rows = w
      .findAll('[data-testid="expired-pool-pot"]')
      .map((r) => r.text());
    expect(rows).toHaveLength(4);
    expect(rows[0]).toContain("Epoch 446");
    expect(rows[0]).toContain("Topping up 1,024 TiH");
    rows.shift();
    expect(rows[0]).toContain("Epoch 445");
    expect(rows[0]).toContain("Mining");
    expect(rows[0]).toContain("3,072 TiH unredeemed · 0 TiH claimed");
    expect(rows[0]).toContain("No ehash yet");
    expect(rows[1]).toContain("Claims open");
    expect(rows[1]).toContain("127 ehash held at mint.hashpool.dev");
    expect(rows[1]).toContain("12 ehash held at backup.pool");
    expect(rows[2]).toContain("Collecting ehash");
    expect(rows[2]).toContain("58 ehash held at mint.hashpool.dev");
    // Work and coverage show only where the mine knows the share scale.
    expect(rows[1]).not.toContain("≈");
    call.mockResolvedValue({
      ...on,
      running_mint: "https://mint.hashpool.dev",
      sealed: {
        a: {
          epoch: 485,
          owed_tih: 51595,
          claimed_tih: 0,
          settled: true,
          ehash: { u1: 1543 },
          ehash_tih: { u1: 49376 },
        },
        b: {
          epoch: 486,
          owed_tih: 5120,
          claimed_tih: 1024,
          settled: true,
          ehash: { u2: 121, u3: 4 },
          ehash_tih: { u2: 3872, u3: 128 },
          pools: { u3: "https://backup.pool" },
        },
        c: {
          epoch: 487,
          owed_tih: 10,
          claimed_tih: 10,
          settled: true,
          ehash: { u4: 1, u5: 1 },
          ehash_tih: { u4: 32, u5: null },
          pools: { u5: "https://backup.pool" },
        },
      },
    });
    const w3 = await mountIt(C.ExpiredPoolCard, { mint });
    const r3 = w3
      .findAll('[data-testid="expired-pool-pot"]')
      .map((r) => r.text());
    expect(r3[2]).toContain("1,543 ehash held at mint.hashpool.dev");
    expect(r3[2]).toContain("≈ 49,376 TiH · 96% of unclaimed");
    expect(r3[1]).toContain("≈ 3,872 TiH · 95% of unclaimed");
    expect(r3[1]).toContain("≈ 128 TiH · 3.1% of unclaimed");
    expect(r3[1]).toContain("In all ≈ 4,000 TiH · 98% of unclaimed");
    // All claimed: no percentage; a pool without a scale: no work, no total.
    expect(r3[0]).toContain("≈ 32 TiH");
    expect(r3[0]).not.toContain("% of unclaimed");
    expect(r3[0]).not.toContain("In all");
    // A pool URL that doesn't parse is shown as written.
    call.mockResolvedValue({
      ...on,
      sealed: {
        a: {
          epoch: 1,
          owed_tih: 1,
          claimed_tih: 0,
          settled: true,
          ehash: { u: 2 },
          pools: { u: "not a url" },
        },
      },
    });
    const w2 = await mountIt(C.ExpiredPoolCard, { mint });
    expect(w2.find('[data-testid="expired-pool-pot"]').text()).toContain(
      "2 ehash held at not a url"
    );
  });

  it("alerts when mining is stuck and releases an epoch", async () => {
    call.mockResolvedValue({
      ...on,
      running_mint: "https://mint.hashpool.dev",
      stalled: { since_ms: NOW - 2 * 3600_000, why: "mint" },
      sealed: {
        ks: {
          epoch: 445,
          owed_tih: 3072,
          claimed_tih: 0,
          settled: false,
          ehash: { u: 40 },
        },
        n: { epoch: 446, owed_tih: 512, claimed_tih: 0, settled: false },
        u: {
          epoch: 444,
          owed_tih: 2048,
          claimed_tih: 1024,
          settled: true,
          released: true,
          short: true,
          mining_more: true,
          claimable_tih: 256,
        },
      },
    });
    const w = await mountIt(C.ExpiredPoolCard, { mint });
    const alert = w.find('[data-testid="expired-pool-stalled"]').text();
    expect(alert).toContain("Expired epochs are stuck");
    expect(alert).toContain(
      "The ehash pool's mint (mint.hashpool.dev) hasn't answered for 2 h"
    );
    const rows = w
      .findAll('[data-testid="expired-pool-pot"]')
      .map((r) => r.text());
    expect(rows[2]).toContain("256 TiH to claim, mining the rest");
    // Only an epoch still being mined, holding ehash, can be released.
    expect(rows[0]).toContain("Mining");
    const btns = w.findAll('[data-testid="expired-pool-release"]');
    expect(btns).toHaveLength(1);
    let ok: any, opts: any;
    vi.spyOn(w.vm.$q, "dialog").mockImplementation((o: any) => {
      opts = o;
      return { onOk: (f: any) => (ok = f) } as any;
    });
    await btns[0].trigger("click");
    expect(opts.title).toBe("Release epoch 445?");
    expect(opts.message).toContain(
      "The rest of its 3,072 TiH keeps being mined"
    );
    expect(opts.message).not.toContain("1:1");
    expect(opts.message).toContain("Can't be undone");
    call.mockResolvedValueOnce({
      ...on,
      stalled: null,
      sealed: {
        ks: {
          epoch: 445,
          owed_tih: 3072,
          claimed_tih: 0,
          settled: true,
          released: true,
          short: true,
          mining_more: true,
          claimable_tih: 1280,
          ehash: { u: 40 },
        },
      },
    });
    await ok();
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/expired-pool/release", {
      body: { epoch: 445 },
    });
    expect(w.find('[data-testid="expired-pool-stalled"]').exists()).toBe(false);
    expect(w.find('[data-testid="expired-pool-pot"]').text()).toContain(
      "1,280 TiH to claim, mining the rest"
    );
    expect(w.find('[data-testid="expired-pool-release"]').exists()).toBe(false);
    // Vouchers rolled 1:1 before that was removed aren't owed ehash.
    w.vm.pool = {
      ...w.vm.pool,
      sealed: {
        ks: {
          ...w.vm.pool.sealed.ks,
          owed_tih: 2048,
          claimed_tih: 512,
          rolled_tih: 512,
          ehash_tih: { u: 512 },
        },
      },
    };
    await w.vm.$nextTick();
    expect(w.find('[data-testid="expired-pool-pot"]').text()).toContain(
      "≈ 512 TiH · 50% of unclaimed"
    );
    w.vm.pool = {
      ...w.vm.pool,
      sealed: {
        ks: { ...w.vm.pool.sealed.ks, claimable_tih: undefined },
      },
    };
    await w.vm.$nextTick();
    expect(w.find('[data-testid="expired-pool-pot"]').text()).toContain(
      "0 TiH to claim, mining the rest"
    );
  });

  it("warns before turning on that ended epochs get sealed", async () => {
    call.mockResolvedValue(off);
    const w = await mountIt(C.ExpiredPoolCard, { mint });
    const text = w.find('[data-testid="expired-pool"]').text();
    expect(text).toContain("convert 1:1 to the current epoch");
    expect(text).toContain("None sealed yet");
    expect(text).toContain(
      "starting with the current one (epoch 446, ends about"
    );
    expect(text).toContain("Stock Cashu wallets can't claim");
    expect(text).toContain("HASHU_EXPIRED_POOL_*");
    expect(w.vm.form.mint).toBe("https://mint.hashpool.dev");
    let ok: any;
    const dialog = vi
      .spyOn(w.vm.$q, "dialog")
      .mockReturnValue({ onOk: (f: any) => (ok = f) } as any);
    w.vm.form.worker = " rig ";
    await w.find('[data-testid="expired-pool-toggle"]').trigger("click");
    expect(dialog).toHaveBeenCalled();
    expect(call).toHaveBeenCalledTimes(1);
    call.mockResolvedValueOnce(on);
    await ok();
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/expired-pool", {
      body: {
        on: true,
        mint: "https://mint.hashpool.dev",
        stratum: "stratum+tcp://pool.example:3333",
        worker: "rig",
        backups: [],
      },
    });
    const now = w.find('[data-testid="expired-pool"]').text();
    expect(now).toContain("Sealing since epoch 445");
    expect(now).toContain("2 sealed, 1 still mining");
    expect(now).toContain("Turning it off stops sealing");
    expect(now).toContain("Backup 1");
    expect(now).toContain("Backup pools must be ehash pools too");
    expect(now).toContain("Username: 02ab.hashu");
  });

  it("needs both URLs to turn on", async () => {
    call.mockResolvedValue({ ...off, mint: null, stratum: null, source: null });
    const w = await mountIt(C.ExpiredPoolCard, { mint });
    const notify = vi.spyOn(w.vm.$q, "notify");
    const dialog = vi.spyOn(w.vm.$q, "dialog");
    w.vm.toggle(true);
    expect(dialog).not.toHaveBeenCalled();
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "negative" })
    );
    expect(w.vm.note).not.toContain("HASHU_EXPIRED_POOL");
    expect(w.vm.current).toContain("epoch 446");
    w.vm.pool = { ...w.vm.pool, current_epoch: null };
    expect(w.vm.current).toBe("the current epoch");
  });

  it("saves changes, turns off, and says when the mine refuses", async () => {
    call.mockResolvedValue(on);
    const w = await mountIt(C.ExpiredPoolCard, { mint });
    const notify = vi.spyOn(w.vm.$q, "notify");
    expect(w.vm.status).toBe(
      "Sealing since epoch 445 · 2 sealed, 1 still mining"
    );
    w.findAllComponents({ name: "QInput" })[1].vm.$emit(
      "update:modelValue",
      "stratum+ssl://pool.example:4333"
    );
    expect(w.vm.dirty).toBe(true);
    call.mockRejectedValueOnce(new Error("can't change yet"));
    await w.vm.save();
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "negative",
        message: "can't change yet",
      })
    );
    expect(w.vm.dirty).toBe(true);
    call.mockResolvedValueOnce({
      ...on,
      stratum: "stratum+ssl://pool.example:4333",
    });
    await w.find('[data-testid="expired-pool-save"]').trigger("click");
    await settle();
    expect(w.vm.dirty).toBe(false);
    expect(w.vm.form.stratum).toBe("stratum+ssl://pool.example:4333");
    // Backups: added, blank ones left out, removed.
    await w.find('[data-testid="expired-pool-backup-add"]').trigger("click");
    expect(w.vm.form.backups).toHaveLength(2);
    expect(w.vm.body().backups).toEqual([
      { mint: "https://backup.pool", stratum: "stratum+tcp://backup.pool:1" },
    ]);
    await w.find('[data-testid="expired-pool-backup-remove"]').trigger("click");
    expect(w.vm.form.backups).toHaveLength(1);
    expect(w.vm.body().backups).toEqual([]);
    // One change at a time.
    w.vm.busy = "x";
    const n = call.mock.calls.length;
    expect(await w.vm.post({ on: false }, "off", "x")).toBe(false);
    expect(call.mock.calls.length).toBe(n);
    w.vm.busy = "";
    call.mockResolvedValueOnce({ ...on, on: false });
    await w.vm.toggle(false);
    expect(call).toHaveBeenLastCalledWith(mint, "/api/expired-pool", {
      body: { on: false },
    });
    expect(w.vm.pool.on).toBe(false);
    // Sealing from the current epoch: it says when it ends.
    w.vm.pool = { ...on, since_epoch: 446 };
    expect(w.vm.status).toMatch(/^Sealing from epoch 446, ends about/);
    w.vm.pool = { ...on, since_epoch: null, ends_at: null, sealed: undefined };
    expect(w.vm.status).toBe("Sealing from epoch 446 · None sealed yet");
  });
});

describe("EhashMintsCard", () => {
  const UNIT = "hash_02ab_1883908330235373";
  const list = {
    mints: [
      { url: "https://mint.hashpool.dev", held: null },
      {
        url: "https://other.pool",
        held: {
          units: { [UNIT]: 96, hash_02ab_2: 32 },
          swaps: 3,
          tih_issued: 3072,
          unissued: [{ id: "a", quote: "q", tih: 1024 }],
          pending: 1,
        },
      },
      {
        url: "https://one.pool",
        held: { units: { [UNIT]: 32 }, swaps: 1, tih_issued: 1024 },
      },
    ],
    max: 20,
  };

  it("lists the pools with the ehash held and TiH issued", async () => {
    call.mockResolvedValue(list);
    const w = await mountIt(C.EhashMintsCard, { mint });
    expect(call).toHaveBeenCalledWith(mint, "/api/ehash-mints");
    const rows = w.findAll('[data-testid="ehash-mint"]');
    expect(rows).toHaveLength(3);
    expect(rows[0].text()).toContain("mint.hashpool.dev");
    expect(rows[0].text()).toContain("No swaps yet");
    expect(rows[1].text()).toContain("128 ehash · 3 PiH issued");
    expect(rows[1].text()).toContain("1 PiH unissued");
    expect(rows[1].text()).toContain("1 pending");
    expect(rows[2].text()).toContain("32 ehash · 1 PiH issued");
    expect(rows[2].text()).not.toContain("Swaps off");
  });

  it("shows none on a mine without the list", async () => {
    call.mockRejectedValue(new Error("404"));
    const w = await mountIt(C.EhashMintsCard, { mint });
    expect(w.find('[data-testid="ehash-mints-none"]').exists()).toBe(true);
  });

  it("adds a pool, and keeps the URL when the mine refuses it", async () => {
    const w = await mountIt(C.EhashMintsCard, { mint });
    const notify = vi.spyOn(w.vm.$q, "notify");
    await w.vm.add();
    expect(call).toHaveBeenCalledTimes(1);
    call.mockRejectedValueOnce(new Error("didn't answer as an ehash pool"));
    w.vm.url = "https://nope.example";
    await w.vm.add();
    await settle();
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "negative" })
    );
    expect(w.vm.url).toBe("https://nope.example");
    call.mockResolvedValueOnce(list);
    w.vm.url = " https://mint.hashpool.dev ";
    await w.vm.add();
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/ehash-mints", {
      body: { add: "https://mint.hashpool.dev" },
    });
    expect(w.vm.url).toBe("");
    expect(w.vm.mints).toHaveLength(3);
  });

  it("switches a pool's swaps off and on; it stays listed", async () => {
    call.mockResolvedValue(list);
    const w = await mountIt(C.EhashMintsCard, { mint });
    const off = {
      mints: [{ ...list.mints[0], accepting: false }, ...list.mints.slice(1)],
      max: 20,
    };
    call.mockResolvedValueOnce(off);
    await w.find('[data-testid="ehash-mint-toggle"]').trigger("click");
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/ehash-mints", {
      body: { remove: "https://mint.hashpool.dev" },
    });
    expect(w.vm.mints).toHaveLength(3);
    expect(w.findAll('[data-testid="ehash-mint"]')[0].text()).toContain(
      "Swaps off"
    );
    call.mockResolvedValueOnce(list);
    await w.vm.setAccepting("https://mint.hashpool.dev", true);
    expect(call).toHaveBeenLastCalledWith(mint, "/api/ehash-mints", {
      body: { add: "https://mint.hashpool.dev" },
    });
    // One change at a time.
    w.vm.busy = "x";
    const n = call.mock.calls.length;
    await w.vm.setAccepting("https://mint.hashpool.dev", false);
    expect(call.mock.calls.length).toBe(n);
    // Off with ehash held: the caption says so too.
    expect(
      w.vm.caption({ url: "u", accepting: false, held: list.mints[1].held })
    ).toMatch(/^Swaps off · 128 ehash/);
  });

  const held = {
    mints: [
      {
        url: "https://mint.hashpool.dev",
        held: { units: { a: 64, b: 32 }, swaps: 2, tih_issued: 3072 },
        msat: 990,
        days: [
          {
            unit: "hash_x_1",
            ehash: 64,
            number: 21,
            stage: "mining",
            msat_due: null,
          },
          {
            unit: "hash_x_2",
            ehash: 32,
            number: 20,
            stage: "paid",
            msat_due: 329,
          },
          { unit: "hash_x_3", ehash: 16, number: 19, stage: "waiting" },
          { unit: "hash_x_4", ehash: 8, number: null, stage: null },
          {
            unit: "hash_x_5",
            ehash: 4,
            number: 18,
            stage: "paid",
            converting: true,
          },
          {
            unit: "hash_x_6",
            ehash: 2,
            number: 17,
            stage: "paid",
            msat_due: null,
          },
        ],
      },
    ],
    max: 20,
  };

  it("lists held days with where they stand, and converts paid days only", async () => {
    call.mockResolvedValue(held);
    const w = await mountIt(C.EhashMintsCard, { mint });
    const days = w.findAll('[data-testid="ehash-day"]');
    expect(days).toHaveLength(6);
    expect(days[0].text()).toContain("Day 21 · 64 ehash");
    expect(days[0].text()).toContain("Mining");
    expect(days[0].find('[data-testid="ehash-day-convert"]').exists()).toBe(
      false
    );
    expect(days[1].text()).toContain("Paid out · 329 msat");
    expect(days[2].text()).toContain("Awaiting payout");
    expect(days[3].text()).toContain("hash_x_4");
    expect(days[3].text()).toContain("Unknown");
    expect(days[4].text()).toContain("convert again");
    expect(days[4].find('[data-testid="ehash-day-convert"]').exists()).toBe(
      true
    );
    expect(days[5].text()).toContain("Paid out");
    expect(w.find('[data-testid="ehash-msat"]').text()).toContain(
      "990 msat at pool"
    );

    const notify = vi.spyOn(w.vm.$q, "notify");
    call.mockResolvedValueOnce({ ...held, done: { ehash: 32, msat: 329 } });
    await days[1].find('[data-testid="ehash-day-convert"]').trigger("click");
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/ehash-mints", {
      body: {
        convert: { mint: "https://mint.hashpool.dev", unit: "hash_x_2" },
      },
    });
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ message: "Converted 32 ehash to 329 msat" })
    );
    // Refused: said, nothing else changes.
    call.mockRejectedValueOnce(new Error("hasn't paid out"));
    await w.vm.convert("https://mint.hashpool.dev", held.mints[0].days[1]);
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "negative", message: "hasn't paid out" })
    );
    // One action at a time.
    w.vm.busy = "x";
    expect(await w.vm.act({}, "y", () => "")).toBe(null);
  });

  it("withdraws a day as a token after asking, and copies it", async () => {
    call.mockResolvedValue(held);
    const w = await mountIt(C.EhashMintsCard, { mint });
    vi.spyOn(w.vm.$q, "dialog").mockReturnValue({
      onOk: (f: () => void) => f(),
    } as any);
    call.mockResolvedValueOnce({
      ...held,
      done: { ehash: 64, token: "cashuBxyz" },
    });
    await w.findAll('[data-testid="ehash-day-withdraw"]')[0].trigger("click");
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/ehash-mints", {
      body: {
        withdraw: { mint: "https://mint.hashpool.dev", unit: "hash_x_1" },
      },
    });
    expect(w.vm.token).toBe("cashuBxyz");
    expect(w.find('[data-testid="ehash-token"]').text()).toContain(
      "Copy the token"
    );
    const writeText = vi.fn();
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    w.vm.copy("cashuBxyz");
    expect(writeText).toHaveBeenCalledWith("cashuBxyz");
    vi.unstubAllGlobals();
  });

  it("pays an invoice from the converted msat", async () => {
    call.mockResolvedValue(held);
    const w = await mountIt(C.EhashMintsCard, { mint });
    const notify = vi.spyOn(w.vm.$q, "notify");
    await w.vm.pay("https://mint.hashpool.dev");
    expect(call).toHaveBeenCalledTimes(1);
    w.vm.invoices["https://mint.hashpool.dev"] = " lnbc1 ";
    call.mockResolvedValueOnce({ ...held, done: { msat: 500, fee_msat: 2 } });
    await w.vm.pay("https://mint.hashpool.dev");
    expect(call).toHaveBeenLastCalledWith(mint, "/api/ehash-mints", {
      body: { pay: { mint: "https://mint.hashpool.dev", invoice: "lnbc1" } },
    });
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ message: "Paid 500 msat (fee 2 msat)" })
    );
    expect(w.vm.invoices["https://mint.hashpool.dev"]).toBe("");
    // Refused: the invoice stays.
    w.vm.invoices["https://mint.hashpool.dev"] = "lnbc2";
    call.mockRejectedValueOnce(new Error("the mine holds 990 there"));
    await w.vm.pay("https://mint.hashpool.dev");
    expect(w.vm.invoices["https://mint.hashpool.dev"]).toBe("lnbc2");
  });
});

describe("TermsCard", () => {
  const field = (key: string, extra: any = {}) => ({
    key,
    label: key,
    env: `HASHU_${key}`,
    env_value: `env ${key}`,
    saved: null,
    value: `env ${key}`,
    source: "env",
    used: true,
    ...extra,
  });
  const terms = (fields: any[]) => ({
    served: true,
    terms_url: "/terms/",
    fields,
  });

  it("lists values the terms use, saved ones in the inputs", async () => {
    call.mockResolvedValue(
      terms([
        field("SELLER_NAME", {
          saved: "Saved Co",
          value: "Saved Co",
          source: "saved",
        }),
        field("CONTACT"),
        field("SELLER_ENTITY", {
          used: false,
          env_value: null,
          value: null,
          source: "unset",
        }),
      ])
    );
    const w = await mountIt(C.TermsCard, { mint });
    expect(call).toHaveBeenCalledWith(mint, "/api/terms");
    expect(w.vm.shown.map((f: any) => f.key)).toEqual([
      "SELLER_NAME",
      "CONTACT",
    ]);
    expect(w.vm.draft).toEqual({
      SELLER_NAME: "Saved Co",
      CONTACT: "",
      SELLER_ENTITY: "",
    });
    expect(w.vm.changed).toBe(false);
    expect(w.text()).toContain("Set here. HASHU_SELLER_NAME: env SELLER_NAME");
    expect(w.text()).toContain("From HASHU_CONTACT");
    expect(w.vm.hint(field("X", { source: "unset" }))).toBe("Unset (HASHU_X)");
  });

  it("saves changed values, null for a cleared one, and clears with ×", async () => {
    call.mockResolvedValue(
      terms([
        field("SELLER_NAME", {
          saved: "Saved Co",
          value: "Saved Co",
          source: "saved",
        }),
        field("CONTACT"),
      ])
    );
    const w = await mountIt(C.TermsCard, { mint });
    const notify = vi.spyOn(w.vm.$q, "notify");
    w.vm.draft.SELLER_NAME = " ";
    w.vm.draft.CONTACT = " new@example.com ";
    await settle();
    call.mockResolvedValueOnce(terms([field("SELLER_NAME"), field("CONTACT")]));
    await w.vm.save();
    expect(call).toHaveBeenCalledWith(mint, "/api/terms", {
      body: { set: { SELLER_NAME: null, CONTACT: "new@example.com" } },
    });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Terms values saved" })
    );
    // × on an unsaved value just empties the box; on a saved one, clears it.
    call.mockClear();
    w.vm.draft.CONTACT = "typed";
    await w.vm.clear("CONTACT");
    expect(w.vm.draft.CONTACT).toBe("");
    expect(call).not.toHaveBeenCalled();
    w.vm.fields[0].saved = "Saved Co";
    call.mockResolvedValueOnce(terms([field("SELLER_NAME"), field("CONTACT")]));
    await w.vm.clear("SELLER_NAME");
    expect(call).toHaveBeenCalledWith(mint, "/api/terms", {
      body: { set: { SELLER_NAME: null } },
    });
    // Nothing changed: no call.
    call.mockClear();
    await w.vm.save();
    expect(call).not.toHaveBeenCalled();
  });

  it("shows the mine's refusal and keeps what was typed", async () => {
    call.mockResolvedValue(terms([field("CONTACT")]));
    const w = await mountIt(C.TermsCard, { mint });
    const notify = vi.spyOn(w.vm.$q, "notify");
    w.vm.draft.CONTACT = "x";
    call.mockRejectedValueOnce(
      new ApiError(400, "the terms use Terms contact: it can't be blank")
    );
    await w.vm.save();
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "the terms use Terms contact: it can't be blank",
      })
    );
    expect(w.vm.draft.CONTACT).toBe("x");
    expect(w.vm.busy).toBe(false);
  });

  it("hides on an older mine or one with no terms", async () => {
    call.mockRejectedValue(new ApiError(404, "not found"));
    let w = await mountIt(C.TermsCard, { mint });
    expect(w.vm.state).toBe("missing");
    expect(w.find('[data-testid="terms-card"]').exists()).toBe(false);
    wrapper?.unmount();
    call.mockReset();
    call.mockResolvedValue(
      terms([
        field("CONTACT", {
          used: false,
          env_value: null,
          value: null,
          source: "unset",
        }),
      ])
    );
    w = await mountIt(C.TermsCard, { mint });
    expect(w.find('[data-testid="terms-card"]').exists()).toBe(false);
    wrapper?.unmount();
    call.mockReset();
    call.mockRejectedValue(new ApiError(0, "offline"));
    w = await mountIt(C.TermsCard, { mint });
    expect(w.vm.state).toBe("loading");
  });
});

describe("RigRecordsCard", () => {
  const rs = (keep = 90) => ({
    keep_days: keep,
    default_days: 90,
    min_days: 1,
    max_days: 3650,
  });

  it("shows the period, 90 days by default", async () => {
    call.mockResolvedValue(rs());
    const w = await mountIt(C.RigRecordsCard, { mint });
    expect(call).toHaveBeenCalledWith(mint, "/api/rig-sessions");
    expect(w.vm.draft).toBe(90);
    expect(w.vm.changed).toBe(false);
    expect(w.find('[data-testid="rigrec-note"]').text()).toContain(
      "90-day default"
    );
  });

  it("saves a new period and says the terms state the default", async () => {
    call.mockResolvedValue(rs());
    const w = await mountIt(C.RigRecordsCard, { mint });
    const notify = vi.spyOn(w.vm.$q, "notify");
    w.vm.draft = "30";
    await settle();
    expect(w.vm.changed).toBe(true);
    call.mockResolvedValueOnce(rs(30));
    await w.vm.save();
    await settle();
    expect(call).toHaveBeenCalledWith(mint, "/api/rig-sessions", {
      body: { keep_days: 30 },
    });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Rig sessions kept 30 days" })
    );
    expect(w.find('[data-testid="rigrec-note"]').text()).toContain(
      "tell your miners"
    );
    // Nothing changed: no call.
    call.mockClear();
    await w.vm.save();
    expect(call).not.toHaveBeenCalled();
  });

  it("refuses a fraction and shows the mine's error", async () => {
    call.mockResolvedValue(rs());
    const w = await mountIt(C.RigRecordsCard, { mint });
    const notify = vi.spyOn(w.vm.$q, "notify");
    call.mockClear();
    w.vm.draft = "1.5";
    await w.vm.save();
    expect(call).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Enter a whole number of days." })
    );
    call.mockRejectedValueOnce(
      new ApiError(400, "keep rig sessions between 1 and 3650 days")
    );
    w.vm.draft = "5000";
    await w.vm.save();
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "keep rig sessions between 1 and 3650 days",
      })
    );
    expect(w.vm.busy).toBe(false);
    expect(w.vm.keepDays).toBe(90);
  });

  it("hides itself on an older mine, keeps showing on other errors", async () => {
    call.mockRejectedValue(new ApiError(404, "not found"));
    let w = await mountIt(C.RigRecordsCard, { mint });
    expect(w.find('[data-testid="rig-records"]').exists()).toBe(false);
    wrapper?.unmount();
    call.mockRejectedValue(new ApiError(0, "offline"));
    w = await mountIt(C.RigRecordsCard, { mint });
    expect(w.vm.state).toBe("loading");
    expect(w.find('[data-testid="rig-records"]').exists()).toBe(true);
  });
});

describe("SalesTab", () => {
  it("pauses after confirming and resumes at once", async () => {
    const w = await mountIt(C.SalesTab, { mint, snap: opSnap() });
    const toggle = w.find('[data-testid="sales-toggle"]');
    expect(toggle.text()).toContain("Sales on");
    expect(toggle.attributes("aria-checked")).toBe("true");
    expect(call).toHaveBeenCalledWith(mint, "/api/sales");
    let ok: any;
    vi.spyOn(w.vm.$q, "dialog").mockReturnValue({
      onOk: (f: any) => (ok = f),
    } as any);
    const notify = vi.spyOn(w.vm.$q, "notify");
    call.mockClear();
    // Switching it off asks first.
    await w.find('[data-testid="sales-toggle"]').trigger("click");
    expect(w.vm.$q.dialog).toHaveBeenCalled();
    expect(call).not.toHaveBeenCalled();
    ok();
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/controls", {
      body: { issuance_paused: true },
    });
    expect(w.emitted("changed")).toBeTruthy();
    w.vm.setPaused(false);
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/controls", {
      body: { issuance_paused: false },
    });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Sales on" })
    );
    call.mockRejectedValueOnce(new Error("bad"));
    await w.vm.send(false);
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ type: "negative", message: "bad" })
    );
    expect(w.vm.busy).toBe(false);
  });

  it("shows the mine's paused state", async () => {
    const snap = opSnap();
    snap.op.mint.controls.issuance_paused = true;
    const w = await mountIt(C.SalesTab, { mint, snap });
    expect(w.vm.paused).toBe(true);
    expect(
      w.find('[data-testid="sales-toggle"]').attributes("aria-checked")
    ).toBe("false");
  });
});

describe("SalesCard", () => {
  const sale = (over: any = {}) => ({
    time_s: 1_767_000_000,
    quote: "q1",
    rail: "bolt11",
    tih: 2048,
    msat: 1_220_000,
    usd_micro: null,
    coin: null,
    epoch: null,
    ...over,
  });
  const sales = (over: any = {}) => ({
    now_ms: NOW,
    count: 3,
    first_s: 1_766_000_000,
    all: {
      count: 3,
      tih: 5120,
      msat: 1_220_000,
      usd_micro: { USDT: 3_100_000 },
      msat_tih: 2048,
      usd_tih: { USDT: 1024 },
    },
    day: {
      count: 1,
      tih: 2048,
      msat: 1_220_000,
      usd_micro: {},
      msat_tih: 2048,
      usd_tih: {},
    },
    rentals: { sats_per_day: 41_800, ths_unknown_cost: 0 },
    sales: [
      sale(),
      sale({
        quote: "q2",
        rail: "usdt",
        tih: 1024,
        msat: null,
        usd_micro: 3_100_000,
        coin: "USDT",
        epoch: 7,
      }),
      sale({ quote: "q3", rail: "ehash", tih: 1024, msat: null }),
    ],
    ...over,
  });

  it("lists each sale with what it took in, blank where unknown", async () => {
    call.mockResolvedValue(sales());
    const w = await mountIt(C.SalesCard, { mint });
    expect(call).toHaveBeenCalledWith(mint, "/api/sales");
    const rows = w.findAll('[data-testid="sale-row"]');
    expect(rows).toHaveLength(3);
    expect(rows[0].text()).toContain("1,220 sats");
    expect(rows[0].text()).toContain("610 sats/PiH");
    expect(rows[0].text()).toContain("Lightning");
    expect(rows[1].text()).toContain("3.10 USDT");
    expect(rows[1].text()).toContain("3.10 USDT/PiH");
    expect(rows[1].text()).toContain("epoch 7");
    expect(rows[2].text()).toContain("–");
    expect(rows[2].text()).not.toContain("/PiH");
    expect(w.find('[data-testid="sales-day"]').text()).toContain("1,220 sats");
    expect(w.find('[data-testid="sales-day"]').text()).toContain("1 sale");
    expect(w.find('[data-testid="sales-rentals"]').text()).toContain(
      "41,800 sats/day"
    );
    // Hashprice: 24 h, then all time (ehash's TiH left out).
    const hp = w.find('[data-testid="sales-hashprice"]').text();
    expect(hp).toContain("610 sats/PiH");
    expect(hp).toContain("610 sats/PiH, 3.10 USDT/PiH all time");
    expect(w.find('[data-testid="sales-note"]').text()).toContain(
      "1,220 sats + 3.10 USDT since"
    );
  });

  it("shows no hashprice without known amounts or from an older mine", async () => {
    const old = { count: 1, tih: 1024, msat: 0, usd_micro: { USDT: 5 } };
    call.mockResolvedValue(sales({ day: old, all: old }));
    const w = await mountIt(C.SalesCard, { mint });
    const hp = w.find('[data-testid="sales-hashprice"]').text();
    expect(hp).toContain("–");
    expect(hp).toContain("Last 24 h");
    expect(hp).not.toContain("/PiH");
  });

  it("says when only the newest are listed and rentals' cost is unknown", async () => {
    call.mockResolvedValue(
      sales({
        count: 500,
        rentals: { sats_per_day: null, ths_unknown_cost: 10 },
      })
    );
    const w = await mountIt(C.SalesCard, { mint });
    expect(w.find('[data-testid="sales-note"]').text()).toContain(
      "Newest 3 of 500."
    );
    const r = w.find('[data-testid="sales-rentals"]').text();
    expect(r).toContain("–");
    expect(r).toContain("10 TH/s cost unknown");
  });

  it("shows none yet, and refreshes on a timer until unmounted", async () => {
    const every = vi.spyOn(globalThis, "setInterval");
    const stop = vi.spyOn(globalThis, "clearInterval");
    call.mockResolvedValue(
      sales({
        count: 0,
        first_s: null,
        sales: [],
        day: { count: 0, tih: 0, msat: 0, usd_micro: {} },
      })
    );
    const w = await mountIt(C.SalesCard, { mint });
    expect(w.text()).toContain("No sales yet.");
    const i = every.mock.calls.findIndex((c) => c[1] === 30_000);
    expect(i).toBeGreaterThanOrEqual(0);
    call.mockClear();
    (every.mock.calls[i][0] as () => void)();
    await settle();
    expect(call).toHaveBeenCalledWith(mint, "/api/sales");
    w.unmount();
    expect(stop).toHaveBeenCalled();
    every.mockRestore();
    stop.mockRestore();
  });

  it("hides itself on an older mine and ignores answers it can't read", async () => {
    call.mockResolvedValue({});
    let w = await mountIt(C.SalesCard, { mint });
    expect(w.vm.state).toBe("loading");
    expect(w.findAll('[data-testid="sale-row"]')).toHaveLength(0);
    wrapper?.unmount();
    call.mockRejectedValue(new ApiError(404, "not found"));
    w = await mountIt(C.SalesCard, { mint });
    expect(w.find('[data-testid="sales"]').exists()).toBe(false);
    wrapper?.unmount();
    call.mockRejectedValue(new ApiError(0, "offline"));
    w = await mountIt(C.SalesCard, { mint });
    expect(w.find('[data-testid="sales"]').exists()).toBe(true);
  });
});

describe("BackupsCard", () => {
  const run = (ago: number, ok: boolean, extra: any = {}) => ({
    name: "n",
    started_ms: NOW - ago - 1000,
    finished_ms: NOW - ago,
    ok,
    bytes: ok ? 48 * 1024 * 1024 : null,
    error: ok ? null : "rclone: 401",
    ...extra,
  });
  const show = (backups: any) =>
    mountIt(C.BackupsCard, { backups, mint, now: NOW });

  it("hides without an ops database", async () => {
    const w = await show(null);
    expect(w.find('[data-testid="backups"]').exists()).toBe(false);
  });

  it("shows the last good backup and its size", async () => {
    const r = run(5 * 3600_000, true);
    const w = await show({ last: r, last_ok: r, warning: null });
    expect(w.text()).toContain("Last backup 5 h ago");
    expect(w.text()).toContain("48.0 MB");
    expect(w.find('[data-testid="backups-badge"]').text()).toBe("ok");
    expect(w.find('[data-testid="backups-failed"]').exists()).toBe(false);
  });

  it("says when the last one failed, and why", async () => {
    const w = await show({
      last: run(3600_000, false),
      last_ok: run(25 * 3600_000, true),
      warning: "failed",
    });
    expect(w.find('[data-testid="backups-badge"]').text()).toBe("failed");
    expect(w.find('[data-testid="backups-failed"]').text()).toBe(
      "Failed 1 h ago: rclone: 401"
    );
    expect(w.text()).toContain("Last backup 25 h ago");
  });

  it("says when none is good yet, late, unset or unreadable", async () => {
    let w = await show({
      last: run(60_000, false),
      last_ok: null,
      warning: "failed",
    });
    expect(w.find('[data-testid="backups-last"]').text()).toBe("none yet");
    w.unmount();
    const old = run(40 * 3600_000, true, { bytes: 3000 });
    w = await show({ last: old, last_ok: old, warning: "late" });
    expect(w.find('[data-testid="backups-late"]').exists()).toBe(true);
    expect(w.text()).toContain("3 KB");
    w.unmount();
    w = await show({ last: null, last_ok: null, warning: null });
    expect(w.find('[data-testid="backups-none"]').exists()).toBe(true);
    w.unmount();
    w = await show({ error: "ops database unreachable" });
    expect(w.find('[data-testid="backups-error"]').text()).toContain(
      "ops database unreachable"
    );
  });

  it("backs up now, then shows it waiting and running", async () => {
    const r = run(5 * 3600_000, true);
    const b = { last: r, last_ok: r, warning: null, request: null };
    const w = await show(b);
    const btn = () => w.find('[data-testid="backups-now"]');
    expect(btn().text()).toBe("Back up now");
    expect(btn().attributes("disabled")).toBeUndefined();
    call.mockResolvedValue({
      ...b,
      request: { state: "waiting", requested_ms: NOW },
    });
    await (w.vm as any).backUpNow();
    await settle();
    expect(call).toHaveBeenCalledWith(mint, "/api/backup-now", { body: {} });
    expect(w.find('[data-testid="backups-request"]').text()).toBe(
      "Starting within 30 s…"
    );
    expect(btn().attributes("disabled")).toBeDefined();
    // The next poll replaces the answer.
    await w.setProps({
      backups: {
        ...b,
        request: {
          state: "running",
          requested_ms: NOW - 40_000,
          started_ms: NOW - 20_000,
        },
      },
    });
    expect(btn().text()).toBe("Backing up…");
    expect(w.find('[data-testid="backups-request"]').text()).toBe(
      "Started just now"
    );
    await w.setProps({
      backups: {
        ...b,
        request: { state: "waiting", requested_ms: NOW - 3 * 60_000 },
      },
    });
    expect(w.find('[data-testid="backups-request"]').text()).toContain(
      "Is the backup service running?"
    );
    await w.setProps({ backups: b });
    expect(w.find('[data-testid="backups-request"]').exists()).toBe(false);
  });

  it("says when back up now fails", async () => {
    const w = await show({ last: null, last_ok: null, warning: null });
    call.mockRejectedValue(new Error("ops database unreachable"));
    const notify = vi.spyOn((w.vm as any).$q, "notify");
    await (w.vm as any).backUpNow();
    await settle();
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ message: "ops database unreachable" })
    );
    expect(w.find('[data-testid="backups-request"]').exists()).toBe(false);
  });

  it("uses the clock when none is given", async () => {
    const r = run(3 * 3600_000, true);
    const w = await mountIt(C.BackupsCard, {
      backups: { last: r, last_ok: r },
    });
    expect(w.text()).toContain("Last backup 3 h ago");
  });

  it("formats sizes", async () => {
    const { fmtBytes } = await import("../components/BackupsCard.vue");
    expect(fmtBytes(10)).toBe("1 KB");
    expect(fmtBytes(2.5 * 1024 ** 3)).toBe("2.5 GB");
  });
});

describe("RigEfficiencyCard", () => {
  const eff = (extra: any = {}) => ({
    rigs: [
      { worker: "op.magicbg02", j_per_th: 24.5, hashrate_hs: 7e12 },
      { worker: "op.bitaxe", j_per_th: null, hashrate_hs: 1e12 },
      { worker: "op.old", j_per_th: 30, hashrate_hs: null },
    ],
    current: { j_per_th: null, watts: null, rigs: 2, rigs_stated: 1 },
    j_per_th_min: 0.1,
    j_per_th_max: 1000,
    ...extra,
  });

  it("lists rigs with stated J/TH and shows nothing for an unstated mine", async () => {
    call.mockResolvedValue(eff());
    const w = await mountIt(C.RigEfficiencyCard, { mint });
    expect(call).toHaveBeenCalledWith(mint, "/api/rig-efficiency");
    const rows = w.findAll('[data-testid="eff-rig"]');
    expect(rows).toHaveLength(3);
    // 7 TH/s at 24.5 J/TH; no watts for an unstated or idle rig.
    expect(rows[0].text()).toContain("172 W");
    expect(rows[1].text()).not.toContain(" W");
    expect(rows[2].text()).toContain("Not mining now");
    expect(w.find('[data-testid="eff-now"]').text()).toContain("–");
    expect(w.find('[data-testid="eff-watts"]').text()).toContain("–");
    expect(w.find('[data-testid="eff-status"]').text()).toContain(
      "1 of 2 rigs"
    );
    expect(w.vm.draft["op.magicbg02"]).toBe(24.5);
    expect(w.vm.draft["op.bitaxe"]).toBe("");
    expect(w.vm.changed).toBe(false);
    expect(w.emitted("current")![0][0]).toMatchObject({ watts: null });
  });

  it("shows a rig's own w= figure greyed, with its watts", async () => {
    call.mockResolvedValue(
      eff({
        rigs: [
          {
            worker: "op.s19",
            j_per_th: null,
            rig_j_per_th: 32.5,
            rig_watts: 3250,
            hashrate_hs: 100e12,
          },
        ],
      })
    );
    const w = await mountIt(C.RigEfficiencyCard, { mint });
    const row = w.find('[data-testid="eff-rig"]');
    expect(row.html()).toContain("32.5 (rig)");
    expect(
      w.vm.rigPlaceholder({
        worker: "x",
        j_per_th: null,
        rig_watts: 50,
        hashrate_hs: null,
      })
    ).toBe("50 W (rig)");
    expect(row.text()).toContain("3.25 kW");
  });

  it("shows a rig's own jth= figure greyed, used until one is typed", async () => {
    call.mockResolvedValue(
      eff({
        rigs: [
          {
            worker: "op.bitaxe",
            j_per_th: null,
            rig_j_per_th: 17.5,
            hashrate_hs: 1e12,
          },
        ],
      })
    );
    const w = await mountIt(C.RigEfficiencyCard, { mint });
    const row = w.find('[data-testid="eff-rig"]');
    expect(row.html()).toContain("17.5 (rig)");
    // 1 TH/s at the rig's 17.5 J/TH.
    expect(row.text()).toContain("18 W");
    expect(w.vm.draft["op.bitaxe"]).toBe("");
    expect(w.vm.changed).toBe(false);
  });

  it("shows the mine's efficiency and power once every rig is stated", async () => {
    call.mockResolvedValue(
      eff({
        current: { j_per_th: 21.3, watts: 2130, rigs: 2, rigs_stated: 2 },
      })
    );
    const w = await mountIt(C.RigEfficiencyCard, { mint });
    expect(w.find('[data-testid="eff-now"]').text()).toContain("21.3 J/TH");
    expect(w.find('[data-testid="eff-watts"]').text()).toContain("2.13 kW");
    expect(w.find('[data-testid="eff-status"]').text()).toContain("Every rig");
  });

  it("says so when no rig is mining, and when none is seen", async () => {
    call.mockResolvedValue({
      rigs: [],
      current: { j_per_th: null, watts: null, rigs: 0, rigs_stated: 0 },
    });
    const w = await mountIt(C.RigEfficiencyCard, { mint });
    expect(w.find('[data-testid="eff-none"]').exists()).toBe(true);
    expect(w.vm.status).toContain("No rig is mining");
  });

  it("saves only the changed rigs, null for a cleared one", async () => {
    call.mockResolvedValue(eff());
    const w = await mountIt(C.RigEfficiencyCard, { mint });
    const notify = vi.spyOn(w.vm.$q, "notify");
    w.vm.draft["op.bitaxe"] = "20";
    w.vm.draft["op.old"] = "";
    await settle();
    expect(w.vm.changes).toEqual({ "op.bitaxe": 20, "op.old": null });
    // A poll while typing keeps what's typed.
    await w.vm.load();
    expect(w.vm.draft["op.bitaxe"]).toBe("20");
    call.mockResolvedValueOnce(
      eff({
        rigs: [
          { worker: "op.magicbg02", j_per_th: 24.5, hashrate_hs: 7e12 },
          { worker: "op.bitaxe", j_per_th: 20, hashrate_hs: 1e12 },
        ],
      })
    );
    await w.vm.save();
    expect(call).toHaveBeenCalledWith(mint, "/api/rig-efficiency", {
      body: { set: { "op.bitaxe": 20, "op.old": null } },
    });
    expect(w.vm.draft).toEqual({ "op.magicbg02": 24.5, "op.bitaxe": 20 });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Efficiency saved" })
    );
    // Nothing changed: no call.
    call.mockClear();
    await w.vm.save();
    expect(call).not.toHaveBeenCalled();
  });

  it("refuses a value that isn't a number, and shows the mine's error", async () => {
    call.mockResolvedValue(eff());
    const w = await mountIt(C.RigEfficiencyCard, { mint });
    const notify = vi.spyOn(w.vm.$q, "notify");
    call.mockClear();
    expect(await w.vm.post({ "op.bitaxe": NaN }, "save")).toBe(false);
    expect(call).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "J/TH for op.bitaxe must be a number",
      })
    );
    call.mockRejectedValueOnce(new ApiError(400, "J/TH must be 0.1 to 1000"));
    w.vm.draft["op.bitaxe"] = "5000";
    await w.vm.save();
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ message: "J/TH must be 0.1 to 1000" })
    );
    expect(w.vm.busy).toBe("");
  });

  it("adds another worker by name", async () => {
    call.mockResolvedValue(eff());
    const w = await mountIt(C.RigEfficiencyCard, { mint });
    // Blank fields: nothing sent.
    call.mockClear();
    await w.vm.add();
    expect(call).not.toHaveBeenCalled();
    w.vm.addWorker = " op.s19 ";
    w.vm.addJ = "29.5";
    await w.vm.add();
    expect(call).toHaveBeenCalledWith(mint, "/api/rig-efficiency", {
      body: { set: { "op.s19": 29.5 } },
    });
    expect(w.vm.addWorker).toBe("");
    expect(w.vm.addJ).toBe("");
    // A refused add keeps what was typed.
    call.mockRejectedValueOnce(new ApiError(400, "no"));
    w.vm.addWorker = "op.x";
    w.vm.addJ = "1";
    await w.vm.add();
    expect(w.vm.addWorker).toBe("op.x");
  });

  it("hides itself on a mine without rig efficiency", async () => {
    call.mockRejectedValue(new ApiError(404, "not found"));
    const w = await mountIt(C.RigEfficiencyCard, { mint });
    expect(w.find('[data-testid="rig-efficiency"]').exists()).toBe(false);
    expect(w.emitted("current")![0][0]).toEqual({
      j_per_th: null,
      watts: null,
    });
  });

  it("keeps what it shows when a poll fails, and skips hidden pages", async () => {
    call.mockResolvedValue(eff());
    const w = await mountIt(C.RigEfficiencyCard, { mint });
    call.mockRejectedValueOnce(new ApiError(0, "offline"));
    await w.vm.load();
    expect(w.vm.state).toBe("ready");
    expect(w.findAll('[data-testid="eff-rig"]')).toHaveLength(3);
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "hidden",
    });
    call.mockClear();
    try {
      await w.vm.load();
      expect(call).not.toHaveBeenCalled();
    } finally {
      delete (document as any).visibilityState;
    }
  });

  it("shows stated power as the overview's Heat tile", async () => {
    call.mockImplementation(async (_m: any, path: string) =>
      path === "/api/rig-efficiency"
        ? eff({
            current: { j_per_th: 24.5, watts: 171.5, rigs: 1, rigs_stated: 1 },
          })
        : { samples: [] }
    );
    const w = await mountIt(C.OverviewTab, { mint, snap: opSnap() });
    const tile = w.find('[data-testid="tile-heat"]');
    expect(tile.text()).toContain("172 W");
    // 171.5 W × 3.412 = 585 BTU/h; the mine's model-name estimate is unused.
    expect(tile.text()).toContain("585 BTU/h at 24.5 J/TH");
    expect(tile.text()).not.toContain("kW");
  });

  it("shows no heat when the mine reports no power", async () => {
    call.mockImplementation(async (_m: any, path: string) =>
      path === "/api/rig-efficiency" ? eff() : { samples: [] }
    );
    const w = await mountIt(C.OverviewTab, { mint, snap: opSnap() });
    const tile = w.find('[data-testid="tile-heat"]');
    expect(tile.text()).toContain("–");
    expect(tile.text()).toContain("No J/TH stated");
    expect(tile.text()).not.toContain("0.21 kW");
    expect(w.find('[data-testid="rig-efficiency"]').exists()).toBe(true);
  });
});

describe("DefaultPoolCard", () => {
  const dp = (extra: any = {}) => ({
    available: true,
    url: "stratum+ssl://stratum.braiins.com:3443",
    account: null,
    source: "env",
    upstream: "tls://stratum.braiins.com:3443",
    encrypted: true,
    env: { url: "stratum+ssl://stratum.braiins.com:3443" },
    ...extra,
  });

  it("shows the running pool and saves a new account", async () => {
    call.mockResolvedValue(dp());
    const w = await mountIt(C.DefaultPoolCard, { mint });
    expect(call).toHaveBeenCalledWith(mint, "/api/default-pool");
    expect(w.find('[data-testid="default-pool"]').exists()).toBe(true);
    expect(w.vm.url).toBe("stratum+ssl://stratum.braiins.com:3443");
    expect(w.vm.changed).toBe(false);
    expect(w.vm.urlHint).toBe("From HASHU_UPSTREAM");
    expect(w.find('[data-testid="default-pool-reset"]').exists()).toBe(false);
    w.vm.account = " hashu ";
    expect(w.vm.changed).toBe(true);
    expect(w.vm.accountHint).toBe("Your rigs mine as hashu.<rig>");
    call.mockResolvedValue(dp({ account: "hashu", source: "settings" }));
    await w.vm.save();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/default-pool", {
      body: { url: "stratum+ssl://stratum.braiins.com:3443", account: "hashu" },
    });
    await settle();
    expect(w.vm.account).toBe("hashu");
    expect(w.vm.busy).toBe("");
    expect(w.find('[data-testid="default-pool-reset"]').exists()).toBe(true);
    // Nothing to save: no call.
    call.mockClear();
    await w.vm.save();
    expect(call).not.toHaveBeenCalled();
  });

  it("clears the account to null, resets, and shows errors", async () => {
    call.mockResolvedValue(
      dp({ account: "hashu", source: "settings", encrypted: false })
    );
    const w = await mountIt(C.DefaultPoolCard, { mint });
    expect(w.vm.urlHint).toBe("Not encrypted");
    w.vm.account = "";
    expect(w.vm.accountHint).toBe("");
    const notify = vi.spyOn(w.vm.$q, "notify");
    call.mockRejectedValue(new ApiError(400, "the pool refused account x"));
    await w.vm.save();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/default-pool", {
      body: { url: "stratum+ssl://stratum.braiins.com:3443", account: null },
    });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ message: "the pool refused account x" })
    );
    expect(w.vm.busy).toBe("");
    call.mockResolvedValue(dp());
    await w.vm.reset();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/default-pool", {
      body: { reset: true },
    });
    expect(w.vm.account).toBe("");
    expect(w.vm.pool.source).toBe("env");
  });

  it("picks Hashpool under the mine's own key and shows what it earned", async () => {
    const key = "02" + "ab".repeat(32);
    call.mockResolvedValue(dp({ hashpool_available: true }));
    const w = await mountIt(C.DefaultPoolCard, { mint });
    expect(w.find('[data-testid="default-pool-kind"]').exists()).toBe(true);
    expect(w.vm.earned).toBe("");
    w.vm.kind = "hashpool";
    w.vm.pick("hashpool");
    await settle();
    expect(w.vm.url).toBe("stratum+tcp://stratum.hashpool.dev:34256");
    expect(w.vm.hashpoolMint).toBe("https://mint.hashpool.dev");
    expect(w.find('[data-testid="default-pool-mint"]').exists()).toBe(true);
    expect(w.vm.changed).toBe(true);
    expect(w.vm.ready).toBe(true);
    expect(w.vm.accountHint).toBe("Mines under the mine's own key");
    const saved = dp({
      hashpool_available: true,
      hashpool: "https://mint.hashpool.dev",
      url: "stratum+tcp://stratum.hashpool.dev:34256",
      account: key,
      source: "settings",
      ehash: [
        {
          mint: "https://mint.hashpool.dev",
          earned: {
            held: { a: 40, b: 2 },
            converted_msat: 1234000,
            conversions: 1,
          },
        },
        {
          mint: "https://old.example",
          earned: { held: {}, converted_msat: 0, conversions: 0 },
        },
      ],
    });
    call.mockResolvedValue(saved);
    await w.vm.save();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/default-pool", {
      body: {
        hashpool: {
          mint: "https://mint.hashpool.dev",
          stratum: "stratum+tcp://stratum.hashpool.dev:34256",
        },
      },
    });
    await settle();
    expect(w.vm.kind).toBe("hashpool");
    expect(w.vm.account).toBe("");
    expect(w.vm.changed).toBe(false);
    expect(w.vm.accountHint).toBe("Your rigs mine as 02ababab…abab.<rig>");
    expect(w.find('[data-testid="default-pool-earned"]').text()).toBe(
      "Earned: 42 ehash unpaid · 1,234 sats converted"
    );
    // Back to a plain pool: nothing of Hashpool's carries over.
    w.vm.kind = "pool";
    w.vm.pick("pool");
    expect(w.vm.url).toBe("");
    expect(w.vm.ready).toBe(false);
    w.vm.url = "stratum+ssl://stratum.braiins.com:3443";
    expect(w.vm.changed).toBe(true);
    call.mockResolvedValue(dp({ hashpool_available: true }));
    await w.vm.save();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/default-pool", {
      body: { url: "stratum+ssl://stratum.braiins.com:3443", account: null },
    });
    // From a plain pool, Hashpool starts from the saved one.
    w.vm.show(saved);
    w.vm.pick("hashpool");
    expect(w.vm.hashpoolMint).toBe("https://mint.hashpool.dev");
    w.vm.hashpoolMint = "";
    expect(w.vm.ready).toBe(false);
  });

  it("hides on a mine without a proxy or from before this setting", async () => {
    call.mockResolvedValue(dp({ available: false }));
    let w = await mountIt(C.DefaultPoolCard, { mint });
    expect(w.find('[data-testid="default-pool"]').exists()).toBe(false);
    wrapper?.unmount();
    call.mockReset();
    call.mockRejectedValue(new ApiError(404, "not found"));
    w = await mountIt(C.DefaultPoolCard, { mint });
    expect(w.vm.pool).toBe(null);
  });
});

/** Calls to paths starting with `p` (other cards' timers may also call). */
const callsTo = (p: string) =>
  call.mock.calls.filter((c: any[]) => String(c[1]).startsWith(p)).length;

describe("MrrCard", () => {
  function snapWith(mrr: any, cap: any = {}) {
    const snap = opSnap();
    snap.op.mrr = mrr;
    Object.assign(snap.op.capacity, cap);
    return snap;
  }
  const rentals = [
    {
      id: "77",
      label: "S19",
      ths: 100,
      hours_left: 3,
      tih_left: 4096,
      source: "mrr",
    },
    { id: "78", ths: 50, hours_left: 0, tih_left: 0, source: "mrr" },
    { id: "m", ths: 9, hours_left: 1, source: "manual" },
  ];
  const on = {
    connected: true,
    key_hint: "…ab12",
    source: "gui",
    rental_ids: ["77"],
    workers: { 77: ["hashu.mrr-accio"] },
  };

  it("shows the account, its rentals and the sync state", async () => {
    const w = await mountIt(C.MrrCard, {
      mint,
      snap: snapWith(on, { rentals, mrr_synced_ms: NOW }),
    });
    const text = w.text();
    expect(text).toContain("…ab12 · set here");
    expect(text).toContain("Rentals counted77");
    expect(text).toContain("Running1 · 100 TH/s");
    expect(w.findAll('[data-testid="mrr-rental"]').length).toBe(2);
    expect(text).toContain("hashu.mrr-accio");
    expect(text).toContain("ended");
    expect(w.vm.pill.label).toBe("synced");
    expect(w.vm.ids).toBe("77");
    expect(w.find('[data-testid="mrr-name"]').exists()).toBe(true);
    await w.setProps({
      snap: snapWith(
        { ...on, source: "env", rental_ids: [] },
        { rentals: [], mrr_error: "401" }
      ),
    });
    expect(w.vm.pill.label).toBe("sync error");
    expect(w.text()).toContain("from MRR_API_KEY");
    expect(w.text()).toContain("all active");
    expect(w.text()).toContain("No active rentals");
    expect(w.find('[data-testid="mrr-name"]').exists()).toBe(false);
    await w.setProps({ snap: snapWith(on, { rentals: [] }) });
    expect(w.vm.pill.label).toBe("syncing…");
    expect(w.vm.facts[2][1]).toBe("waiting…");
  });

  it("connects with a key, saves the filter alone, refuses half a key", async () => {
    const w = await mountIt(C.MrrCard, { mint, snap: snapWith({}) });
    const notify = vi.spyOn(w.vm.$q, "notify");
    expect(w.text()).toContain("Connect");
    await w.vm.save();
    expect(callsTo("/api/mrr")).toBe(0);
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ message: "Enter the API key and secret" })
    );
    w.vm.key = "k";
    await w.vm.save();
    expect(callsTo("/api/mrr")).toBe(0);
    Object.assign(w.vm, { key: " k ", secret: "s", ids: "1, 2,," });
    await w.vm.save();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/mrr", {
      body: { key: "k", secret: "s", rental_ids: ["1", "2"] },
    });
    expect(w.emitted("changed")).toBeTruthy();
    expect([w.vm.key, w.vm.secret]).toEqual(["", ""]);
    await w.setProps({ snap: snapWith(on) });
    w.vm.ids = "9";
    w.vm.idsDirty = true;
    await w.vm.save();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/mrr", {
      body: { rental_ids: ["9"] },
    });
    // Refused: the secret goes, the key stays to fix.
    call.mockRejectedValueOnce(new Error("MRR rejected"));
    Object.assign(w.vm, { key: "k", secret: "s" });
    await w.vm.save();
    expect(w.vm.key).toBe("k");
    expect(w.vm.secret).toBe("");
    w.vm.busy = "x";
    await w.vm.save();
    expect(callsTo("/api/mrr")).toBe(3);
  });

  it("names workers and disconnects after asking", async () => {
    const w = await mountIt(C.MrrCard, {
      mint,
      snap: snapWith(on, { rentals }),
    });
    vi.spyOn(w.vm.$q, "dialog").mockReturnValue({
      onOk: (f: () => any) => f(),
    } as any);
    call.mockResolvedValueOnce({
      rentals: [
        { id: "1", result: "named" },
        { id: "2", result: "already" },
        { id: "3", result: "no_pool_here" },
        { id: "4", result: "failed", error: "no rent permission" },
      ],
    });
    await w.find('[data-testid="mrr-name"]').trigger("click");
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/mrr/name-workers", {
      body: {},
    });
    expect(w.find('[data-testid="mrr-name-note"]').text()).toBe(
      "1 named · 1 kept · 1 not on this mine · 1 failed: no rent permission"
    );
    call.mockRejectedValueOnce(new Error("bad"));
    await w.vm.nameWorkers();
    await settle();
    expect(w.vm.busy).toBe("");
    await w.find('[data-testid="mrr-off"]').trigger("click");
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/mrr", {
      body: { disconnect: true },
    });
  });
});

describe("RedemptionDetail", () => {
  const open = {
    id: "r1",
    state: "active",
    worker_name: "me.rig",
    pool_url: "stratum+tcp://pool.example:3333",
    amount_tih: 2048,
    filled_tih: 512,
    remaining_tih: 1536,
    progress: 0.25,
    opened_ms: NOW - 600_000,
    finish_in_s: 1800,
    rigs: [{ rig: "op.a", hashrate_hs: 1e14 }, { rig: "op.b" }],
    pool_tih: [
      { pool_url: "stratum+tcp://pool.example:3333", tih: 400 },
      { pool_url: "stratum+ssl://backup.example:443", tih: 112 },
    ],
    stop_charge_tih: 1024,
    stop_change_tih: 1024,
  };
  const track = {
    id: "r1",
    amount_tih: 2048,
    opened_ms: NOW - 600_000,
    points: [
      [NOW - 600_000, 0],
      [NOW - 60_000, 512 * 2 ** 40],
    ],
  };

  it("charts the track with an ETA line, rigs and pools", async () => {
    call.mockResolvedValue(track);
    const w = await mountIt(C.RedemptionDetail, {
      mint,
      r: open,
      nowMs: NOW,
    });
    expect(call).toHaveBeenCalledWith(mint, "/api/track?id=r1");
    expect(w.find("svg").exists()).toBe(true);
    expect(w.find('[data-testid="track-eta"]').exists()).toBe(true);
    const text = w.text();
    expect(text).toContain("→ pool.example:3333");
    expect(text).toContain("100 TH/s · ETA 30 min");
    expect(text).toContain("backup.example:443");
    expect(text).toContain("Rigs on it: a 100 TH/s · b");
    expect(w.find('[data-testid="detail-pause"]').text()).toBe("Pause");
  });

  it("says paused, stopped or done, and reloads for another id", async () => {
    call.mockRejectedValue(new Error("no such redemption"));
    const w = await mountIt(C.RedemptionDetail, {
      mint,
      r: { ...open, paused_by: "operator" },
    });
    expect(w.text()).toContain("no hashrate until resumed");
    expect(w.text()).toContain("Waiting for shares");
    expect(w.find('[data-testid="detail-pause"]').text()).toBe("Resume");
    await w.setProps({
      r: {
        ...open,
        id: "r2",
        state: "settled",
        spent_tih: 1024,
        change_tih: 1024,
      },
    });
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/track?id=r2");
    expect(w.text()).toContain("stopped: charged 1024 TiH, 1024 TiH back");
    expect(w.find('[data-testid="detail-pause"]').exists()).toBe(false);
    await w.setProps({ r: { ...open, id: "r3", state: "completed" } });
    expect(w.text()).toContain("done");
    await w.setProps({
      r: { ...open, id: "r4", rigs: [], finish_in_s: null },
    });
    expect(w.text()).toContain("waiting for shares");
    expect(w.text()).toContain("No rig on it now.");
  });

  it("pauses, resumes and stops with change after asking", async () => {
    call.mockResolvedValue(track);
    const w = await mountIt(C.RedemptionDetail, { mint, r: open });
    await w.find('[data-testid="detail-pause"]').trigger("click");
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/redemptions/r1/pause", {
      method: "POST",
    });
    expect(w.emitted("changed")).toBeTruthy();
    await w.setProps({ r: { ...open, paused_by: "operator" } });
    await w.vm.togglePause();
    expect(call).toHaveBeenLastCalledWith(mint, "/redemptions/r1/resume", {
      method: "POST",
    });
    const dialog = vi.spyOn(w.vm.$q, "dialog").mockReturnValue({
      onOk: (f: () => any) => f(),
    } as any);
    await w.find('[data-testid="detail-settle"]').trigger("click");
    await settle();
    expect(dialog.mock.calls[0][0]).toMatchObject({
      message: expect.stringContaining("1024 TiH back as change"),
    });
    expect(call).toHaveBeenLastCalledWith(mint, "/redemptions/r1/settle", {
      method: "POST",
    });
    const notify = vi.spyOn(w.vm.$q, "notify");
    call.mockRejectedValueOnce(new Error("already settled"));
    await w.vm.act("settle", "settle");
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "negative", message: "already settled" })
    );
  });

  it("reads the open track again on a timer", async () => {
    vi.useFakeTimers();
    try {
      call.mockResolvedValue(track);
      const w = await mountApp(C.RedemptionDetail, {
        props: { mint, r: open },
        global: { plugins: [router] },
      });
      wrapper = w;
      const n = callsTo("/api/track");
      vi.advanceTimersByTime(15_000);
      expect(callsTo("/api/track")).toBe(n + 1);
      await w.setProps({ r: { ...open, state: "completed" } });
      vi.advanceTimersByTime(15_000);
      expect(callsTo("/api/track")).toBe(n + 1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("RedemptionsTab detail", () => {
  const r = (id: string, state: string, opened: number) => ({
    id,
    state,
    opened_ms: opened,
    amount_tih: 2048,
    filled_tih: 0,
    remaining_tih: 2048,
    rigs: [],
  });

  it("follows the current redemption until one is tapped", async () => {
    const snap = opSnap();
    snap.op.redemptions = [
      r("old", "completed", NOW - 9000),
      r("cur", "active", NOW - 5000),
      r("new", "pending", NOW - 1000),
    ];
    (snap.op as any).current = { id: "cur" };
    const w = await mountIt(C.RedemptionsTab, { mint, snap });
    expect(w.vm.selected.id).toBe("cur");
    expect(w.find('[data-testid="redemption-detail"]').exists()).toBe(true);
    const rows = w.findAll('[data-testid="redemption-row"]');
    await rows[rows.length - 1].trigger("click");
    expect(w.vm.selected.id).toBe("old");
    // A test redemption shows itself.
    w.findComponent(C.TestRedeemCard).vm.$emit("redeemed", "new");
    expect(w.vm.selected.id).toBe("new");
    delete (snap.op as any).current;
    w.vm.pinned = "";
    expect(w.vm.selected.id).toBe("new");
    snap.op.redemptions = [r("old", "completed", NOW - 9000)];
    const w2 = await mountIt(C.RedemptionsTab, { mint, snap });
    expect(w2.vm.selected.id).toBe("old");
  });

  it("has no test card for a supplier mine", async () => {
    const snap = opSnap();
    snap.op.redemptions = [];
    const w = await mountIt(C.RedemptionsTab, { mint: supplierMint, snap });
    expect(w.find('[data-testid="test-redeem"]').exists()).toBe(false);
    expect(w.find('[data-testid="redemption-detail"]').exists()).toBe(false);
  });
});

describe("TestRedeemCard", () => {
  it("issues test hashes up to what is left, with the mine's QR", async () => {
    const w = await mountIt(C.TestRedeemCard, { mint, snap: opSnap() });
    expect(w.vm.tih).toBe(4096);
    expect(w.vm.availText).toContain("left to sell");
    w.vm.pih = 5;
    expect(w.vm.canMint).toBe(false); // 5,120 > 5,000 left
    expect(w.vm.availText).toContain("Only");
    w.vm.pih = 2;
    call.mockResolvedValueOnce({
      token: "cashuBxyz",
      token_qr: ["<svg><rect/></svg>", "<svg><circle/></svg>"],
      amount_tih: 2048,
    });
    vi.useFakeTimers();
    try {
      await w.vm.mintTest();
      expect(call).toHaveBeenLastCalledWith(mint, "/api/test-mint", {
        body: { amount_tih: 2048 },
      });
      expect(w.vm.token).toBe("cashuBxyz");
      expect(w.vm.frame).toContain("rect");
      vi.advanceTimersByTime(250);
      expect(w.vm.frame).toContain("circle");
    } finally {
      vi.useRealTimers();
    }
    expect(w.emitted("changed")).toBeTruthy();
    w.vm.frames = ["<img src=x onerror=alert(1)>"];
    expect(w.vm.frame).toBe("");
    const snap = opSnap();
    snap.op.capacity.available_tih = 0;
    await w.setProps({ snap });
    expect(w.vm.availText).toContain("Nothing left");
    delete (snap.op.capacity as any).available_tih;
    await w.setProps({ snap: { ...snap } });
    expect(w.vm.availText).toBe("Not capped");
  });

  it("redeems the token to the pool typed, and keeps a refund", async () => {
    localStorage.setItem("hashu.operator.testPool", "stratum+tcp://p:3333");
    const w = await mountIt(C.TestRedeemCard, { mint, snap: opSnap() });
    expect(w.vm.pool).toBe("stratum+tcp://p:3333");
    expect(w.vm.canRedeem).toBe(false);
    await w.vm.redeem();
    // (Another card's poll timer may still fire here; only ours counts.)
    expect(call).not.toHaveBeenCalledWith(
      mint,
      "/api/test-redeem",
      expect.anything()
    );
    Object.assign(w.vm, { token: "cashuBabc", worker: "me.rig" });
    call.mockResolvedValueOnce({ redemption_id: "r9", amount_tih: 1024 });
    await w.vm.redeem();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/test-redeem", {
      body: {
        token: "cashuBabc",
        pool_url: "stratum+tcp://p:3333",
        worker_name: "me.rig",
        worker_password: "",
      },
    });
    expect(w.emitted("redeemed")?.[0]).toEqual(["r9"]);
    expect(w.vm.token).toBe("");
    expect(localStorage.getItem("hashu.operator.testWorker")).toBe("me.rig");
    w.vm.token = "cashuBabc";
    call.mockRejectedValueOnce(
      new ApiError(400, "pool refused", { refund_token: "cashuBrefund" })
    );
    await w.vm.redeem();
    expect(w.vm.token).toBe("cashuBrefund");
    call.mockRejectedValueOnce(new Error("mint down"));
    await w.vm.mintTest();
    expect(w.vm.busy).toBe("");
  });

  it("copies the token", async () => {
    const w = await mountIt(C.TestRedeemCard, { mint, snap: opSnap() });
    const write = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: write },
      configurable: true,
    });
    w.vm.token = "cashuBabc";
    await w.vm.$nextTick();
    await w.find('[data-testid="test-copy"]').trigger("click");
    await settle();
    expect(write).toHaveBeenCalledWith("cashuBabc");
  });
});

describe("ReserveCard", () => {
  const ready = {
    available: true,
    on: true,
    ready: true,
    selling_held: true,
    pool_on: true,
    public: false,
    owed_tih: 10_000,
    queued_expired_tih: 1000,
    planned_supply_tih: 6000,
    horizon_hours: 168,
    shortfall_tih: 0,
    reserve_tih: 3000,
    gap_tih: 1000,
    mined_tih: 512,
    seeded: { 5: 2048 },
    holdings: [
      {
        unit: "ehash-abc",
        mint: "https://mint.hashpool.dev",
        stage: "paid",
        ehash: 100,
        tih_per_ehash: 30,
      },
      { unit: "ehash-def", mint: "https://x.example", ehash: 5 },
    ],
    history: [
      {
        t_ms: NOW - 600_000,
        owed: 9000,
        supply: 6000,
        reserve: 3000,
        gap: 0,
        on: true,
      },
      {
        t_ms: NOW,
        owed: 10_000,
        supply: 6000,
        reserve: 3000,
        gap: 1000,
        on: true,
      },
    ],
  };

  it("shows coverage, the chart and the holdings", async () => {
    call.mockResolvedValue(ready);
    const w = await mountIt(C.ReserveCard, { mint });
    expect(call).toHaveBeenCalledWith(mint, "/api/reserve");
    const text = w.text();
    expect(w.find('[data-testid="reserve-pill"]').text()).toBe("holding sales");
    expect(text).toContain("7-day plan");
    expect(text).toContain("expired epochs waiting");
    expect(text).toContain("Sales held; mining the gap");
    expect(text).toContain("Epoch 5 pot");
    expect(text).toContain("Mined into it");
    expect(text).toContain("mint.hashpool.dev · paid out");
    expect(text).toContain("stage unknown");
    expect(w.find('[data-testid="reserve-chart"]').exists()).toBe(true);
    expect(w.find('[data-testid="reserve-off"]').exists()).toBe(true);
    expect(w.find('[data-testid="reserve-public"]').text()).toBe("Publish");
  });

  it("hides on a mine without it and says when not counted yet", async () => {
    call.mockRejectedValue(new Error("404"));
    const w = await mountIt(C.ReserveCard, { mint });
    expect(w.find('[data-testid="reserve"]').exists()).toBe(false);
    call.mockResolvedValue({ available: false });
    await w.vm.load();
    await w.vm.$nextTick();
    expect(w.find('[data-testid="reserve"]').exists()).toBe(false);
    call.mockResolvedValue({
      available: true,
      ready: false,
      on: false,
      pool_on: false,
      public: true,
    });
    await w.vm.load();
    await w.vm.$nextTick();
    expect(w.text()).toContain("Not counted yet.");
    expect(w.find('[data-testid="reserve-needs-pool"]').exists()).toBe(true);
    expect(
      w.find('[data-testid="reserve-on"]').attributes("disabled")
    ).toBeDefined();
    expect(w.find('[data-testid="reserve-public"]').text()).toBe(
      "Stop publishing"
    );
    w.vm.d = {
      ...ready,
      gap_tih: 0,
      on: false,
      public: true,
      seeded: {},
      mined_tih: 0,
      horizon_hours: 12,
      queued_expired_tih: 0,
      history: [],
    };
    await w.vm.$nextTick();
    expect(w.text()).toContain("None: solvent");
    expect(w.text()).toContain("12-hour");
    expect(w.text()).toContain("https://mint.example/v1/hashu/reserve");
    expect(w.find('[data-testid="reserve-chart"]').exists()).toBe(false);
    w.vm.d = { ...w.vm.d, horizon_hours: null };
    expect(w.vm.rows[1][2]).toBe("Forecast");
  });

  it("turns on and publishes after asking; off and unpublish at once", async () => {
    call.mockResolvedValue({ ...ready, on: false, public: true });
    const w = await mountIt(C.ReserveCard, { mint });
    const dialog = vi.spyOn(w.vm.$q, "dialog").mockReturnValue({
      onOk: (f: () => any) => f(),
    } as any);
    await w.find('[data-testid="reserve-on"]').trigger("click");
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/reserve", {
      body: { on: true },
    });
    await w.vm.setOn(false);
    expect(call).toHaveBeenLastCalledWith(mint, "/api/reserve", {
      body: { on: false },
    });
    await w.vm.setPublic(false);
    expect(call).toHaveBeenLastCalledWith(mint, "/api/reserve", {
      body: { public: false },
    });
    w.vm.setPublic(true);
    await settle();
    expect(call).toHaveBeenLastCalledWith(mint, "/api/reserve", {
      body: { public: true },
    });
    expect(dialog).toHaveBeenCalledTimes(2);
    const notify = vi.spyOn(w.vm.$q, "notify");
    call.mockRejectedValueOnce(new Error("turn on the pool first"));
    await w.vm.post({ on: true }, "on");
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "negative" })
    );
  });
});

describe("SupplyCard", () => {
  const H = 3600e3;
  const row = (at: number, extra: any = {}) => ({
    at_ms: at,
    window_hours: 1,
    supply_tih: 6548,
    redeeming_tih: 100,
    held_tih: 3274,
    available_tih: 3000,
    sold_total_tih: 0,
    delivered_total_tih: 0,
    ...extra,
  });
  const data = {
    rows: [row(NOW - 2 * H), row(NOW - H, { sold_total_tih: 2048 })],
    live: { ...row(NOW), window_hours: 6, delivered_total_tih: 1024 },
    epochs: [
      {
        epoch: 9,
        starts_at: (NOW + 8 * H) / 1000,
        hours_in_window: 12,
        capacity_tih: 40000,
        owed_tih: 1000,
        free_tih: 39000,
      },
    ],
    mined: [{ hour: (NOW - H) / 1000, work_tih: 4096 }],
  };
  const at = (frac: number) =>
    ({
      clientX: frac * 300,
      currentTarget: {
        getBoundingClientRect: () => ({ left: 0, width: 300 }),
      },
    } as any);

  it("charts supply and running totals, and reads out what is tapped", async () => {
    call.mockResolvedValue(data);
    const w = await mountIt(C.SupplyCard, { mint });
    expect(call).toHaveBeenCalledWith(mint, "/api/supply");
    expect(w.find('[data-testid="supply-chart"]').exists()).toBe(true);
    expect(w.find('[data-testid="totals-chart"]').exists()).toBe(true);
    const readout = () => w.find('[data-testid="supply-readout"]').text();
    expect(readout()).toContain("Now: current stock");
    expect(readout()).toContain("Redeeming");
    w.vm.pickSupply(at(0));
    await w.vm.$nextTick();
    expect(readout()).toContain("covering 1 h");
    w.vm.pickSupply(at(0.99));
    await w.vm.$nextTick();
    expect(readout()).toContain("Epoch 9");
    expect(readout()).not.toContain("Redeeming");
    const totals = () => w.find('[data-testid="totals-readout"]').text();
    expect(totals()).toContain("Mined 4 PiH");
    w.vm.pickTotals(at(0));
    await w.vm.$nextTick();
    expect(totals()).toContain("Mined 0 TiH");
    // A zero-width box reads as the right edge.
    expect(
      w.vm.timeAt(
        {
          clientX: 0,
          currentTarget: {
            getBoundingClientRect: () => ({ left: 0, width: 0 }),
          },
        },
        1,
        2
      )
    ).toBe(2);
  });

  it("hides without history, waits for a second row for totals", async () => {
    call.mockRejectedValue(new Error("supply history is off"));
    const w = await mountIt(C.SupplyCard, { mint });
    expect(w.find('[data-testid="supply"]').exists()).toBe(false);
    call.mockResolvedValue({ rows: [] });
    await w.vm.load();
    await w.vm.$nextTick();
    expect(w.find('[data-testid="supply"]').exists()).toBe(false);
    call.mockResolvedValue({ rows: [row(NOW - H)] });
    await w.vm.load();
    await w.vm.$nextTick();
    expect(w.text()).toContain("Running totals start after");
    expect(w.find('[data-testid="supply-readout"]').text()).toContain(
      "covering 1 h"
    );
  });

  it("sits on the Stock tab of an operator mine only", async () => {
    call.mockResolvedValue(data);
    const w = await mountIt(C.StockTab, { mint, snap: opSnap() });
    expect(w.findComponent(C.SupplyCard).exists()).toBe(true);
    const s = await mountIt(C.StockTab, { mint: supplierMint, snap: opSnap() });
    expect(s.findComponent(C.SupplyCard).exists()).toBe(false);
  });
});
