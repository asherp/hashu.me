import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import {
  emptyRecord,
  useRedemptionSharesStore,
  type ShareRecord,
} from "src/stores/redemptionShares";

const URL_ = "https://mine.example/checkout/api/redemption/ab";

let RedemptionShares: any;
let formatDifficulty: (d: number) => string;
let SYNC_EVERY_MS: number;

beforeAll(async () => {
  await bootApp();
  const m: any = await import("src/components/RedemptionShares.vue");
  ({ formatDifficulty, SYNC_EVERY_MS } = m);
  RedemptionShares = m.default;
});

beforeEach(() => {
  vi.restoreAllMocks();
});

/** Mounts with the store's sync stubbed to set `rec`. */
async function mountWith(
  rec: Partial<ShareRecord> | null,
  delivered = 0,
  rateHs = 0
) {
  const store = useRedemptionSharesStore();
  vi.spyOn(store, "load").mockImplementation(async (key: string) => {
    store.records[key] = emptyRecord(key);
    return store.records[key];
  });
  const sync = vi
    .spyOn(store, "sync")
    .mockImplementation(async (key: string) => {
      if (rec) {
        store.records[key] = {
          key,
          status: "pending",
          held: 0,
          mineLeafCount: 0,
          mineRoot: null,
          root: null,
          workHashes: "0",
          bestHash: "",
          updated: 1,
          ...rec,
        };
      }
      return store.records[key];
    });
  const w = await mountApp(RedemptionShares, {
    props: { progressUrl: URL_, deliveredTih: delivered, rateHs },
  });
  await settle(5);
  return { w, sync, store };
}

/** The audit's "?" chip; its popup says why it passed or failed. */
async function openAudit(w: any) {
  const chip = w.findComponent({ name: "HelpChip" });
  expect(chip.exists()).toBe(true);
  return { text: () => chip.props("text") as string };
}

const best = "000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f";

describe("RedemptionShares", () => {
  it("shows held shares, their work and a verified root", async () => {
    const { w, sync } = await mountWith({
      status: "verified",
      held: 1200,
      mineLeafCount: 1200,
      workHashes: String(4096n * 2n ** 40n),
      bestHash: best,
    });
    expect(sync).toHaveBeenCalledWith(URL_);
    expect(w.find('[data-testid="redemption-shares-count"]').text()).toBe(
      (1200).toLocaleString()
    );
    // Genesis-block hash: difficulty ~2.54 k, ~9.91 TiH of expected work.
    const bestEl = w.find('[data-testid="redemption-shares-best"]');
    expect(bestEl.text()).toMatch(/^≈ 9\.91 TiH/);
    const caption = w
      .find('[data-testid="redemption-shares-best-caption"]')
      .text();
    expect(caption).toBe("Average work to find one");
    expect(caption).not.toContain("difficulty");
    // One Audit row: Passed, and a chip whose popup says why.
    const result = w.find('[data-testid="redemption-shares-audit-result"]');
    expect(result.text()).toBe("Passed");
    expect(result.classes()).toContain("text-positive");
    // The why sits behind the chip, not on the card.
    expect(w.find('[data-testid="redemption-shares-audit"]').text()).toBe(
      "AuditPassed ?"
    );
    const status = await openAudit(w);
    expect(status.text()).toContain("root matches");
    expect(status.text()).toMatch(/prove ≈ .*TiH of work/);
    await w.find('[data-testid="redemption-shares-status"]').trigger("click");
    await settle();
    expect(
      document.querySelector('[data-testid="help-chip-text"]')?.textContent
    ).toContain("root matches");
    w.unmount();
  });

  it("says how often a share that hard turns up at the current speed", async () => {
    // Genesis-block hash: ~9.91 TiH of expected work; at 100 GH/s that's
    // ~109 s, so about one every 2 min.
    const { w } = await mountWith(
      { held: 3, mineLeafCount: 3, bestHash: best },
      0,
      1e11
    );
    expect(
      w.find('[data-testid="redemption-shares-best-caption"]').text()
    ).toBe("~1 every 2\u00a0min at this speed");
    w.unmount();
  });

  it("counts shares still to fetch", async () => {
    const { w } = await mountWith({ held: 2, mineLeafCount: 5 });
    expect(w.find('[data-testid="redemption-shares-count"]').text()).toBe(
      "2 of 5"
    );
    expect(
      w.find('[data-testid="redemption-shares-audit-result"]').text()
    ).toBe("Checking");
    expect((await openAudit(w)).text()).toContain("Fetching");
    w.unmount();
  });

  it.each([
    ["mismatch", "don't add up", "text-negative", "Failed"],
    ["bad_share", "Share 3", "text-negative", "Failed"],
    ["empty", "No shares yet", "text-grey-5", "None yet"],
  ])("shows %s", async (status, says, cls, result) => {
    const { w } = await mountWith({
      status: status as any,
      badSeq: 3,
      held: status === "empty" ? 0 : 1,
      mineLeafCount: 1,
    });
    expect(
      w.find('[data-testid="redemption-shares-audit-result"]').text()
    ).toBe(result);
    expect(
      w.find('[data-testid="redemption-shares-audit-result"]').classes()
    ).toContain(cls);
    expect((await openAudit(w)).text()).toContain(says);
    w.unmount();
  });

  it("lists shares below their target as a line item", async () => {
    const { w } = await mountWith({
      status: "verified",
      badCount: 3,
      held: 40,
      mineLeafCount: 40,
    });
    expect(
      w.find('[data-testid="redemption-shares-below-target"]').text()
    ).toBe("3");
    expect((await openAudit(w)).text()).toContain("Every share checked");
    w.unmount();
    const { w: none } = await mountWith({ status: "verified", held: 1 });
    expect(
      none.find('[data-testid="redemption-shares-below-target"]').exists()
    ).toBe(false);
    none.unmount();
  });

  it("hides on a mine that doesn't send shares", async () => {
    const { w } = await mountWith({ status: "unavailable" });
    expect(w.find('[data-testid="redemption-shares"]').exists()).toBe(false);
    w.unmount();
  });

  it("syncs again when more work is delivered, at most every few seconds", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const { w, sync } = await mountWith({ held: 1, mineLeafCount: 1 }, 1);
    expect(sync).toHaveBeenCalledTimes(1);
    await w.setProps({ deliveredTih: 2 });
    expect(sync).toHaveBeenCalledTimes(1);
    now.mockReturnValue(1_000_000 + SYNC_EVERY_MS);
    await w.setProps({ deliveredTih: 3 });
    expect(sync).toHaveBeenCalledTimes(2);
    // A drop doesn't.
    now.mockReturnValue(1_000_000 + 3 * SYNC_EVERY_MS);
    await w.setProps({ deliveredTih: 1 });
    expect(sync).toHaveBeenCalledTimes(2);
    w.unmount();
  });

  it("stays hidden without storage, and survives a failing sync", async () => {
    const store = useRedemptionSharesStore();
    vi.spyOn(store, "load").mockRejectedValue(new Error("no IndexedDB"));
    const sync = vi.spyOn(store, "sync");
    const w = await mountApp(RedemptionShares, {
      props: { progressUrl: URL_ },
    });
    await settle();
    expect(sync).not.toHaveBeenCalled();
    expect(w.find('[data-testid="redemption-shares"]').exists()).toBe(false);
    w.unmount();

    vi.restoreAllMocks();
    const s2 = useRedemptionSharesStore();
    vi.spyOn(s2, "load").mockResolvedValue(emptyRecord(URL_));
    const failing = vi.spyOn(s2, "sync").mockRejectedValue(new Error("quota"));
    const w2 = await mountApp(RedemptionShares, {
      props: { progressUrl: URL_ },
    });
    await settle();
    expect(failing).toHaveBeenCalled();
    w2.unmount();
  });

  it("formats difficulty", () => {
    expect(formatDifficulty(0)).toBe("");
    expect(formatDifficulty(NaN)).toBe("");
    expect(formatDifficulty(5)).toBe("5.00");
    expect(formatDifficulty(12_345)).toBe("12.3 k");
    expect(formatDifficulty(123_456_789)).toBe("123 M");
    expect(formatDifficulty(1e30)).toMatch(/ E$/);
  });

  it("leaves live to the rate line's chip, and doesn't poll streamed shares", async () => {
    const { w, sync, store } = await mountWith({ status: "pending", held: 3 });
    const st = () => w.findComponent({ name: "HelpChip" });
    expect((await openAudit(w)).text()).toContain("Fetching");
    store.streams[URL_] = "live";
    await settle();
    expect(st().exists()).toBe(false);
    sync.mockClear();
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + SYNC_EVERY_MS * 2);
    await w.setProps({ deliveredTih: 50 });
    expect(sync).not.toHaveBeenCalled();
    store.records[URL_] = { ...store.records[URL_], status: "empty", held: 0 };
    await settle();
    expect(st().exists()).toBe(false);
    store.records[URL_] = { ...store.records[URL_], status: "verified" };
    await settle();
    expect(st().props("text")).toContain("Every share checked");
    delete store.streams[URL_];
  });
});
