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
  extra: Record<string, unknown> = {},
  bestRow: Record<string, unknown> | null = null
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
  vi.spyOn(store, "bestShare").mockResolvedValue(bestRow as any);
  const w = await mountApp(RedemptionShares, {
    props: { progressUrl: URL_, deliveredTih: delivered, ...extra },
  });
  await settle(5);
  return { w, sync, store };
}

/** The audit row's chip (a wrapper that doesn't exist when absent). */
function auditChip(w: any) {
  return (
    w
      .findAllComponents({ name: "HelpChip" })
      .find(
        (c: any) => c.attributes("data-testid") === "redemption-shares-status"
      ) ?? { exists: () => false }
  );
}

/** The audit's "?" chip; its popup says why it passed or failed. */
async function openAudit(w: any) {
  const chip = auditChip(w);
  expect(chip.exists()).toBe(true);
  return { text: () => chip.props("text") as string };
}

/** The luckiest share's "?" popup text. */
function bestHelp(w: any): string {
  const chip = w
    .findAllComponents({ name: "HelpChip" })
    .find(
      (c: any) => c.attributes("data-testid") === "redemption-shares-best-help"
    );
  expect(chip).toBeTruthy();
  return chip.props("text");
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
    expect(bestEl.text()).toMatch(/^≈ 9\.91 TiH$/);
    // No caption: what it means sits behind its chip. Without the mine's
    // pause times there's no speed to tell how often.
    expect(
      w.find('[data-testid="redemption-shares-best-caption"]').exists()
    ).toBe(false);
    expect(bestHelp(w)).toBe("Average work to find a share this lucky.");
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

  it("says how often a share that lucky turns up at the speed until then", async () => {
    // Opened at 0, paused 0:10–0:30 (20 s), luckiest share at 0:50 with
    // 0.1 TiH delivered: 0.1 TiH over 30 s of hashing ≈ 0.0033 TiH/s. The
    // share's ~9.91 TiH at that speed: ~99 × 30 s ≈ 50 min.
    const row = { seq: 2, credited_ms: 50_000, filled_tih: 0.1 };
    const pauses = [{ from_ms: 10_000, to_ms: 30_000 }];
    const { w } = await mountWith(
      { held: 3, mineLeafCount: 3, bestHash: best },
      0,
      { openedMs: 0, pauses },
      row
    );
    expect(bestHelp(w)).toMatch(
      /^Average work to find a share this lucky\. At this redemption's average speed until then \(0\.0033 TiH\/s\), about 1 every 50 min\.$/
    );
    // Without what it takes, it only says what the value means.
    for (const [extra, r] of [
      [{ openedMs: 0, pauses: null }, row],
      [{ openedMs: null, pauses }, row],
      [{ openedMs: 0, pauses }, null],
      [
        { openedMs: 0, pauses },
        { ...row, credited_ms: null },
      ],
      [
        { openedMs: 0, pauses },
        { ...row, filled_tih: 0 },
      ],
      [{ openedMs: 60_000, pauses }, row],
    ] as const) {
      const { w: o } = await mountWith(
        { held: 3, mineLeafCount: 3, bestHash: best },
        0,
        extra as any,
        r as any
      );
      expect(bestHelp(o)).toBe("Average work to find a share this lucky.");
      o.unmount();
    }
    w.unmount();
  });

  it("keeps the luckiest share's help when storage fails or the share changes", async () => {
    const store = useRedemptionSharesStore();
    const { w } = await mountWith(
      { held: 3, mineLeafCount: 3, bestHash: best },
      0,
      { openedMs: 0, pauses: [] },
      { seq: 0, credited_ms: 1000, filled_tih: 1 }
    );
    expect(bestHelp(w)).toContain("about 1 every");
    (store.bestShare as any).mockRejectedValue(new Error("no IndexedDB"));
    store.records[URL_] = {
      ...store.records[URL_],
      bestHash: "0".repeat(10) + best.slice(10),
    };
    await settle();
    expect(bestHelp(w)).toContain("about 1 every");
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
    const st = () => auditChip(w);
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
