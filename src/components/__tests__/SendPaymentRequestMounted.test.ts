// Mounts the "Pay via Nostr / HTTP" button for a NUT-18 payment request:
// its label and target, preparing vouchers, paying and failing.
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { VueWrapper } from "@vue/test-utils";
import { PaymentRequestTransportType } from "@cashu/cashu-ts";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { useSendTokensStore } from "src/stores/sendTokensStore";
import { usePRStore } from "src/stores/payment-request";
import { useUiStore } from "src/stores/ui";

const notes = vi.hoisted(() => ({ notifyError: vi.fn() }));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));

const NOSTR = {
  type: PaymentRequestTransportType.NOSTR,
  target: "nprofile1" + "q".repeat(60),
};
const POST = {
  type: PaymentRequestTransportType.POST,
  target: "https://shop.example/pay",
};

let Button: any;
let wrapper: VueWrapper<any> | null = null;

async function mountButton(transport: any[], props: Record<string, any> = {}) {
  const send = useSendTokensStore();
  send.sendData.paymentRequest = { id: "r", transport } as any;
  wrapper = await mountApp(Button, { props });
  await settle();
  return wrapper.vm as any;
}

beforeAll(async () => {
  await bootApp();
  Button = (await import("../SendPaymentRequest.vue")).default;
});

beforeEach(() => {
  notes.notifyError.mockClear();
  useSendTokensStore().sendData.tokensBase64 = "";
  useUiStore().globalMutexLock = false;
  const pr = usePRStore();
  pr.parseAndPayPaymentRequest = vi.fn(async () => true) as any;
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

describe("SendPaymentRequest", () => {
  it("pays over Nostr with freshly prepared vouchers", async () => {
    const prepare = vi.fn(async () => "cashuBprepared");
    const vm = await mountButton([NOSTR], {
      prepareToken: prepare,
      fullWidth: true,
      buttonClass: ["a", "b"],
    });
    expect(vm.resolvedLabel).toContain("Nostr");
    expect(vm.detailText).toContain("nprofile1");
    expect(vm.computedButtonClasses).toEqual(["full-width", "a", "b"]);
    await vm.clickPaymentRequest();
    expect(usePRStore().parseAndPayPaymentRequest).toHaveBeenCalledWith(
      expect.objectContaining({ id: "r" }),
      "cashuBprepared"
    );
    expect(wrapper!.emitted("success")).toHaveLength(1);
  });

  it("pays over HTTP with vouchers already made", async () => {
    useSendTokensStore().sendData.tokensBase64 = "cashuBready";
    const vm = await mountButton([POST], { buttonClass: "extra" });
    expect(vm.resolvedLabel).toContain("HTTP");
    expect(vm.detailText).toContain("shop.example");
    expect(vm.computedButtonClasses).toEqual(["extra"]);
    (usePRStore().parseAndPayPaymentRequest as any).mockResolvedValueOnce(
      false
    );
    await vm.clickPaymentRequest();
    expect(wrapper!.emitted("success")).toBeUndefined();
  });

  it("reports a request it can't pay", async () => {
    const vm = await mountButton([{ type: "carrier", target: "x" }], {
      buttonClass: { big: true },
      buttonLabel: "Send it",
    });
    expect(vm.resolvedLabel).toBe("Send it");
    expect(vm.detailText).toBe("");
    expect(vm.computedButtonClasses).toEqual([{ big: true }]);
    await vm.clickPaymentRequest();
    expect(notes.notifyError).toHaveBeenCalled();
    expect(vm.loading).toBe(false);
  });

  it("says there are no vouchers to send", async () => {
    const vm = await mountButton([POST], {
      prepareToken: vi.fn(async () => undefined),
    });
    await vm.clickPaymentRequest();
    expect(notes.notifyError).toHaveBeenCalledWith(
      "No vouchers available for payment request.",
      "Could not pay request"
    );
  });

  it("does nothing while disabled or busy, and flags a bad URL", async () => {
    const vm = await mountButton(
      [{ type: PaymentRequestTransportType.POST, target: "not a url" }],
      { disable: true }
    );
    expect(vm.detailText).toBeTruthy();
    await vm.clickPaymentRequest();
    useUiStore().globalMutexLock = true;
    expect(vm.isLoading).toBe(true);
    expect(usePRStore().parseAndPayPaymentRequest).not.toHaveBeenCalled();
    useSendTokensStore().sendData.paymentRequest = undefined;
    expect(vm.getPaymentRequestTransportType(undefined)).toBe("");
    expect(vm.getPaymentRequestTarget(undefined)).toBe("");
    expect(vm.resolvedLabel).toBeTruthy();
  });
});
