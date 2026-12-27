import { describe, expect, it, vi } from "vitest";
import { mountApp, bootApp, settle } from "app/test/vitest/helpers/mountApp";
import LostDataBanner from "src/components/LostDataBanner.vue";
import { useStorageHealthStore } from "src/stores/storageHealth";
import { useAutoRestoreStore } from "src/stores/autoRestore";

vi.mock("src/stores/dexie", () => ({ cashuDb: {} }));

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
    await w.find('[data-testid="lost-data-file"]').trigger("click");
    expect(push).toHaveBeenCalledWith("/settings/backup");
    await w.find('[data-testid="lost-data-dismiss"]').trigger("click");
    await settle();
    expect(w.find('[data-testid="lost-data-banner"]').exists()).toBe(false);
    w.unmount();
  });

  it("says when the wipe happened and whether storage was protected", async () => {
    await bootApp();
    const w = await mountApp(LostDataBanner);
    const s = useStorageHealthStore();
    s.lostAt = Date.UTC(2026, 11, 27, 17);
    await settle();
    const when = () => w.find('[data-testid="lost-data-when"]').text();
    expect(when()).toMatch(/^Found /);
    s.lostSince = Date.UTC(2026, 11, 26, 3);
    s.lostPersisted = "0";
    await settle();
    expect(when()).toMatch(/^Cleared between .+ and .+\./);
    expect(when()).toContain("Storage wasn't protected.");
    s.lostPersisted = "1";
    await settle();
    expect(when()).not.toContain("protected");
    expect(w.text()).toContain("a backup file brings back history");
    s.noteRestored(7);
    await settle();
    expect(w.text()).toContain("History came back from the wallet's own copy");
    expect(w.find('[data-testid="lost-data-seed"]').exists()).toBe(true);
    const auto = useAutoRestoreStore();
    auto.running = true;
    await settle();
    expect(w.text()).toContain("Bringing hashes back from your seed");
    expect(w.find('[data-testid="lost-data-seed"]').exists()).toBe(false);
    auto.running = false;
    auto.doneFor = s.lostAt;
    await settle();
    expect(w.text()).toContain("History and hashes came back on their own.");
    expect(w.find('[data-testid="lost-data-seed"]').exists()).toBe(false);
    s.restoredFor = 0;
    await settle();
    expect(w.text()).toContain("Hashes came back from your seed");
    w.unmount();
  });
});
