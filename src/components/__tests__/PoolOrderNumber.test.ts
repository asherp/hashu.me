import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { mountApp } from "app/test/vitest/helpers/mountApp";
import PoolOrderNumber from "../PoolOrderNumber.vue";

let wrapper: any;

beforeEach(() => setActivePinia(createPinia()));
afterEach(() => wrapper?.unmount());

const el = (w: any) => w.find('[data-testid="pool-order-number"]');
const tip = (w: any) => (w.vm as any).tooltip as string;

describe("PoolOrderNumber", () => {
  it("1 is where redemptions go", async () => {
    wrapper = await mountApp(PoolOrderNumber, { props: { n: 1 } });
    expect(wrapper.text()).toBe("1");
    expect(el(wrapper).classes()).toContain("text-primary");
    expect(tip(wrapper)).toContain("Redemptions go to this pool");
  });

  it("2 to 4 are backups", async () => {
    wrapper = await mountApp(PoolOrderNumber, { props: { n: 4 } });
    expect(el(wrapper).attributes("data-used")).toBe("true");
    expect(tip(wrapper)).toContain("redemptions go here instead");
  });

  it("past the last backup is grey and unused", async () => {
    wrapper = await mountApp(PoolOrderNumber, { props: { n: 5 } });
    expect(el(wrapper).attributes("data-used")).toBe("false");
    expect(el(wrapper).classes()).toContain("text-grey-6");
    expect(tip(wrapper)).toBe(
      "Not used: redemptions try the top card and 3 backups."
    );
  });
});
