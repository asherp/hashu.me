import { describe, expect, it, beforeEach, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createRouter, createWebHistory } from "vue-router";
import { defineComponent, h } from "vue";

(globalThis as any).windowMixin = {};
const { default: FullscreenHeader } = await import("../FullscreenHeader.vue");

const Blank = defineComponent({ render: () => h("div") });

async function setup(start: string) {
  window.history.replaceState(null, "", start);
  const router = createRouter({
    history: createWebHistory(),
    routes: [
      { path: "/", component: Blank },
      { path: "/settings", component: Blank },
      { path: "/settings/units", component: Blank },
    ],
  });
  await router.push(start);
  await router.isReady();
  const App = defineComponent({
    render: () => h("div", [h(FullscreenHeader), h("router-view")]),
  });
  const w = mount(App, {
    global: {
      plugins: [router],
      stubs: {
        "q-header": { template: "<div><slot /></div>" },
        "q-toolbar": { template: "<div><slot /></div>" },
        "q-space": true,
        "q-btn": {
          template: '<button aria-label="Back" @click="$emit(\'click\')" />',
        },
        UpdateReadyBadge: true,
      },
    },
  });
  const back = async () => {
    await w.get('[aria-label="Back"]').trigger("click");
    await new Promise((r) => setTimeout(r, 20));
    await flushPromises();
  };
  return { router, back };
}

describe("FullscreenHeader back", () => {
  beforeEach(() => window.history.replaceState(null, "", "/"));

  it("goes back to where you came from", async () => {
    const { router, back } = await setup("/");
    await router.push("/settings");
    // jsdom does not traverse history, so watch the call.
    const spy = vi.spyOn(router, "back").mockImplementation(() => {});
    await back();
    expect(spy).toHaveBeenCalled();
  });

  it("opened fresh on Units, back goes Units > Settings > wallet", async () => {
    const { router, back } = await setup("/settings/units");
    await back();
    expect(router.currentRoute.value.path).toBe("/settings");
    await back();
    expect(router.currentRoute.value.path).toBe("/");
  });

  it("Settings never goes back into its own subpage", async () => {
    const { router, back } = await setup("/");
    await router.push("/settings/units");
    await router.push("/settings");
    await back();
    expect(router.currentRoute.value.path).toBe("/");
  });
});
