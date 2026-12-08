import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { VueWrapper } from "@vue/test-utils";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";

let PoolCheckNotice: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  PoolCheckNotice = (await import("../PoolCheckNotice.vue")).default;
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

const DETAIL = "Pool connected. This connection is not encrypted.";

async function mountNotice(props: any) {
  wrapper = await mountApp(PoolCheckNotice, { props });
  await settle();
  return wrapper;
}

describe("PoolCheckNotice", () => {
  it("shows one line and opens the detail on tap", async () => {
    const w = await mountNotice({
      summary: "Connected · not encrypted",
      detail: DETAIL,
      icon: "lock_open",
      colorClass: "text-warning",
    });
    const row = w.find('[data-testid="pool-check-summary"]');
    expect(row.text()).toContain("Connected · not encrypted");
    expect(row.attributes("aria-expanded")).toBe("false");
    expect(w.find(".pool-check-notice").classes()).toContain("text-warning");
    expect(w.find('[data-testid="pool-check-detail"]').exists()).toBe(false);
    await row.trigger("click");
    expect(w.find('[data-testid="pool-check-detail"]').text()).toBe(DETAIL);
    expect(row.attributes("aria-expanded")).toBe("true");
    await row.trigger("click");
    expect(w.find('[data-testid="pool-check-detail"]').exists()).toBe(false);
  });

  it("opens from the keyboard and folds on a new result", async () => {
    const w = await mountNotice({ summary: "Short", detail: DETAIL });
    const row = w.find('[data-testid="pool-check-summary"]');
    await row.trigger("keydown", { key: "Enter" });
    expect(w.find('[data-testid="pool-check-detail"]').exists()).toBe(true);
    await w.setProps({ detail: "Another test result." });
    expect(w.find('[data-testid="pool-check-detail"]').exists()).toBe(false);
    await row.trigger("keydown", { key: " " });
    expect(w.find('[data-testid="pool-check-detail"]').text()).toBe(
      "Another test result."
    );
  });

  it("doesn't expand when there's nothing more to say", async () => {
    const w = await mountNotice({
      summary: "private address",
      detail: "private address",
    });
    const row = w.find('[data-testid="pool-check-summary"]');
    expect(row.attributes("role")).toBeUndefined();
    await row.trigger("click");
    expect(w.find('[data-testid="pool-check-detail"]').exists()).toBe(false);
  });
});
