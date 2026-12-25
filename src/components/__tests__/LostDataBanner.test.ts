import { describe, expect, it, vi } from "vitest";
import { mountApp, bootApp, settle } from "app/test/vitest/helpers/mountApp";
import LostDataBanner from "src/components/LostDataBanner.vue";
import { useStorageHealthStore } from "src/stores/storageHealth";

vi.mock("src/stores/dexie", () => ({ cashuDb: {} }));
const restore = vi.hoisted(() => ({ result: null as number | null }));
vi.mock("src/js/history-backup-ui", () => ({
  restoreHistoryFromNostr: vi.fn(async () => restore.result),
}));

describe("LostDataBanner", () => {
  it("shows when the database was cleared and links to both restores", async () => {
    await bootApp();
    const push = vi.fn();
    const w = await mountApp(LostDataBanner, {
      global: { mocks: { $router: { push } } },
    });
    const s = useStorageHealthStore();
    expect(w.find('[data-testid="lost-data-banner"]').exists()).toBe(false);
    s.lostAt = Date.UTC(2026, 11, 24);
    await settle();
    expect(w.text()).toContain("This browser cleared the wallet's data");
    await w.find('[data-testid="lost-data-seed"]').trigger("click");
    expect(push).toHaveBeenCalledWith("/restore");
    // Nothing found on the relays: the banner stays.
    await w.find('[data-testid="lost-data-nostr"]').trigger("click");
    await settle();
    expect(w.find('[data-testid="lost-data-banner"]').exists()).toBe(true);
    await w.find('[data-testid="lost-data-dismiss"]').trigger("click");
    await settle();
    expect(w.find('[data-testid="lost-data-banner"]').exists()).toBe(false);
    w.unmount();
  });
});

describe("LostDataBanner restore from Nostr", () => {
  it("closes once history came back", async () => {
    await bootApp();
    const w = await mountApp(LostDataBanner, {
      global: { mocks: { $router: { push: vi.fn() } } },
    });
    useStorageHealthStore().lostAt = Date.UTC(2026, 11, 25);
    await settle();
    restore.result = 3;
    await w.find('[data-testid="lost-data-nostr"]').trigger("click");
    await settle();
    expect(w.find('[data-testid="lost-data-banner"]').exists()).toBe(false);
    w.unmount();
  });
});
