import { describe, expect, it } from "vitest";
import { mountApp, bootApp, settle } from "app/test/vitest/helpers/mountApp";
import StorageFullBanner from "src/components/StorageFullBanner.vue";
import { storageFull } from "src/js/storage-full";

describe("StorageFullBanner", () => {
  it("shows after a failed write until dismissed, and again on the next", async () => {
    await bootApp();
    storageFull.at = 0;
    storageFull.seen = 0;
    const w = await mountApp(StorageFullBanner);
    const shown = () => w.find('[data-testid="storage-full-banner"]').exists();
    expect(shown()).toBe(false);
    storageFull.at = 10;
    await settle();
    expect(w.text()).toContain("The wallet couldn't save");
    await w.find('[data-testid="storage-full-dismiss"]').trigger("click");
    await settle();
    expect(shown()).toBe(false);
    storageFull.at = 20;
    await settle();
    expect(shown()).toBe(true);
    w.unmount();
  });
});
