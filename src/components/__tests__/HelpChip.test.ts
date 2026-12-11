import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { h } from "vue";
import type { VueWrapper } from "@vue/test-utils";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";

let HelpChip: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  HelpChip = (await import("../HelpChip.vue")).default;
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = "";
});

describe("HelpChip", () => {
  it("shows its explainer on tap and hides it on a second tap", async () => {
    wrapper = await mountApp(HelpChip, {
      props: { text: "Only delivered hashes are charged." },
      attachTo: document.body,
    });
    const chip = wrapper.find(".help-chip");
    expect(chip.attributes("aria-label")).toBe("What's this?");
    expect(chip.attributes("aria-expanded")).toBe("false");
    await chip.trigger("click");
    await settle();
    expect(wrapper.findComponent({ name: "HelpChip" }).vm.open).toBe(true);
    expect(chip.attributes("aria-expanded")).toBe("true");
    expect(document.body.textContent).toContain(
      "Only delivered hashes are charged."
    );
    await chip.trigger("click");
    await settle();
    expect(wrapper.findComponent({ name: "HelpChip" }).vm.open).toBe(false);
  });

  it("opens from the keyboard", async () => {
    wrapper = await mountApp(HelpChip, { props: { text: "Hi" } });
    const chip = wrapper.find(".help-chip");
    await chip.trigger("keydown", { key: "Enter" });
    expect(wrapper.findComponent({ name: "HelpChip" }).vm.open).toBe(true);
    await chip.trigger("keydown", { key: " " });
    expect(wrapper.findComponent({ name: "HelpChip" }).vm.open).toBe(false);
  });

  it("keeps the tap from reaching the field it sits in", async () => {
    let reached = 0;
    const hit = () => reached++;
    wrapper = await mountApp({
      render: () =>
        h("div", { onClick: hit, onMousedown: hit, onTouchstart: hit }, [
          h(HelpChip, { text: "x" }),
        ]),
    });
    const chip = wrapper.find(".help-chip");
    await chip.trigger("mousedown");
    await chip.trigger("touchstart");
    await chip.trigger("click");
    expect(reached).toBe(0);
  });
});
