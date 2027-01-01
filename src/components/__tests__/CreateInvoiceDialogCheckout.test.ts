// A mine's checkout link: the buy screen makes its invoice by itself once
// it can, once.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useUiStore } from "src/stores/ui";

let C: any;

beforeAll(async () => {
  (globalThis as any).windowMixin = {};
  C = (await import("../CreateInvoiceDialog.vue")).default;
});

describe("CreateInvoiceDialog checkout links", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it("creates once the screen is open and the amount can be bought", () => {
    const ui = useUiStore();
    const now = (o: Record<string, unknown>) =>
      C.computed.checkoutCreateNow.call({
        showCreateInvoiceDialog: true,
        canCreate: true,
        ...o,
      });
    expect(now({})).toBe(false);
    ui.checkoutAutoCreate = true;
    expect(now({})).toBe(true);
    expect(now({ canCreate: false })).toBe(false);
    expect(now({ showCreateInvoiceDialog: false })).toBe(false);

    const requestMintButton = vi.fn();
    C.watch.checkoutCreateNow.call({ requestMintButton }, true);
    expect(requestMintButton).toHaveBeenCalledTimes(1);
    expect(ui.checkoutAutoCreate).toBe(false);
    C.watch.checkoutCreateNow.call({ requestMintButton }, false);
    expect(requestMintButton).toHaveBeenCalledTimes(1);
  });

  it("forgets it when the screen closes", () => {
    const ui = useUiStore();
    ui.checkoutAutoCreate = true;
    const self: any = { checkedReusableOnchainQuote: 1 };
    C.watch.showCreateInvoiceDialog.call(self, false);
    expect(ui.checkoutAutoCreate).toBe(false);
  });
});
