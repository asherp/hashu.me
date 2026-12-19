import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { VueWrapper } from "@vue/test-utils";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";

let LiveSharesChip: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  LiveSharesChip = (await import("../LiveSharesChip.vue")).default;
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = "";
});

describe("LiveSharesChip", () => {
  it("says Live and explains itself on tap", async () => {
    wrapper = await mountApp(LiveSharesChip, { attachTo: document.body });
    const chip = wrapper.find('[data-testid="live-shares-chip"]');
    expect(chip.text()).toMatch(/Live$/);
    expect(chip.attributes("aria-expanded")).toBe("false");
    await chip.trigger("click");
    await settle();
    expect(chip.attributes("aria-expanded")).toBe("true");
    expect(document.body.textContent).toContain(
      "Each share arrives as it's mined and is checked here."
    );
    await chip.trigger("click");
    await settle();
    expect(chip.attributes("aria-expanded")).toBe("false");
  });

  it("opens from the keyboard", async () => {
    wrapper = await mountApp(LiveSharesChip, { attachTo: document.body });
    const chip = wrapper.find('[data-testid="live-shares-chip"]');
    await chip.trigger("keydown", { key: "Enter" });
    await settle();
    expect(chip.attributes("aria-expanded")).toBe("true");
    await chip.trigger("keydown", { key: " " });
    await settle();
    expect(chip.attributes("aria-expanded")).toBe("false");
  });

  it("greyed out in the past: a tap goes back to now", async () => {
    wrapper = await mountApp(LiveSharesChip, {
      props: { past: true },
      attachTo: document.body,
    });
    const chip = wrapper.find('[data-testid="live-shares-chip"]');
    expect(chip.classes()).toContain("text-grey-6");
    expect(chip.attributes("data-past")).toBe("true");
    expect(chip.attributes("aria-label")).toBe("Back to now");
    await chip.trigger("click");
    await settle();
    expect(wrapper.emitted("present")).toHaveLength(1);
    expect(chip.attributes("aria-expanded")).toBe("false");
  });
});
