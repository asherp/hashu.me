// Mounts a wallet component the way the app runs it: Quasar, Pinia, the
// app's translations and the global windowMixin (formatCurrency, …).
import { mount, type MountingOptions } from "@vue/test-utils";
import { Quasar, Dialog, Notify, LocalStorage } from "quasar";
import { getActivePinia } from "pinia";

let ready: Promise<any> | null = null;

/** Loads the app's boot globals once (window.windowMixin, i18n). */
export function bootApp() {
  ready ??= (async () => {
    await import("src/boot/base.js");
    // Keep the mixin's data and helpers (formatCurrency, …), not its
    // app-start hooks (dark mode, safe areas, …).
    const { data, methods } = (window as any).windowMixin;
    (window as any).windowMixin = { data, methods };
    return (await import("src/boot/i18n.js")).i18n;
  })();
  return ready;
}

export async function mountApp(
  component: any,
  options: MountingOptions<any> = {}
) {
  const i18n = await bootApp();
  i18n.global.locale = "en-US";
  return mount(component, {
    attachTo: document.body,
    ...options,
    global: {
      ...(options.global ?? {}),
      plugins: [
        [Quasar, { plugins: { Dialog, Notify, LocalStorage } }],
        getActivePinia()!,
        i18n,
        ...(options.global?.plugins ?? []),
      ],
      config: {
        warnHandler: () => undefined,
        ...(options.global?.config ?? {}),
      },
    },
  });
}

/** Lets Vue and pending promises settle. */
export async function settle(times = 3) {
  for (let i = 0; i < times; i++) await new Promise((r) => setTimeout(r, 0));
}
