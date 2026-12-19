// Sending hashes types the amount in the display unit (Units page), like
// buying does: "1.5" with PiH sends 1,536 TiH and reads "1.5 PiH".
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { reactive } from "vue";
import type { VueWrapper } from "@vue/test-utils";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { useMintsStore } from "src/stores/mints";
import { useProofsStore } from "src/stores/proofs";
import { useSendTokensStore } from "src/stores/sendTokensStore";
import { useSettingsStore } from "src/stores/settings";

const wallet = vi.hoisted(() => ({ store: null as any }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet.store }));

const MINT = "https://mint.example";

let Dialog: any;
let wrapper: VueWrapper<any> | null = null;

async function open(unit = "tih", balance = 4096) {
  const ms = useMintsStore();
  ms.mints = [
    { url: MINT, keys: [], keysets: [{ id: "ks", unit, active: true }] },
  ] as any;
  ms.activeMintUrl = MINT;
  ms.activeUnit = unit;
  const proofs = [
    { id: "ks", amount: balance, secret: "b", C: "c", reserved: false },
  ] as any;
  useProofsStore().proofs = proofs;
  ms.activeProofs = proofs;
  wrapper = await mountApp(Dialog, {
    global: {
      stubs: {
        ChooseMint: true,
        DisplayTokenComponent: true,
        SendPaymentRequest: true,
        PaymentRequestInfo: true,
      },
    },
  });
  await settle();
  useSendTokensStore().showSendTokens = true;
  await settle();
  return wrapper.vm as any;
}

async function type(...keys: string[]) {
  for (const key of keys) {
    window.dispatchEvent(new KeyboardEvent("keydown", { key }));
    await settle();
  }
}

function amountText(): string {
  return document.body.querySelector(".amount-display")?.textContent ?? "";
}

beforeAll(async () => {
  await bootApp();
  Dialog = (await import("../SendTokenDialog.vue")).default;
});

beforeEach(() => {
  wallet.store = reactive({
    send: vi.fn(async () => ({ sendProofs: [] })),
    sendToLock: vi.fn(),
    coinSelect: vi.fn(),
    spendableProofs: vi.fn(),
    getFeesForProofs: vi.fn(),
    onTokenPaid: vi.fn(async () => undefined),
    mintWallet: vi.fn(async () => ({ unit: "tih" })),
    checkTokenSpendable: vi.fn(),
  });
  const send = useSendTokensStore();
  send.clearSendData();
  send.sendData.p2pkPubkey = "";
  send.showSendTokens = false;
  const s = useSettingsStore();
  s.hashuDisplayUnit = "PiH" as any;
  s.hashuAutoScaleUnit = false;
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = "";
});

describe("SendTokenDialog display unit", () => {
  it("types hashes in the display unit and sends whole TiH", async () => {
    const vm = await open();
    expect(vm.hashuDisplay).toEqual({ factor: 1024, label: "PiH" });
    await type("1", ".", "5");
    const send = useSendTokensStore();
    expect(vm.hashuBuffer).toBe("1.5");
    expect(send.sendData.amount).toBe(1536);
    expect(amountText()).toMatch(/1.5 PiH/);
    expect(amountText()).not.toMatch(/TiH/);
    // The decimal key shows on the keypad for display units.
    expect(
      document.body.querySelector('[data-testid="keypad-decimal"]')
    ).not.toBe(null);
  });

  it("shows an amount set elsewhere (payment request) in the display unit", async () => {
    const send = useSendTokensStore();
    send.sendData.amount = 2048;
    const vm = await open();
    expect(vm.hashuBuffer).toBe("2");
    expect(amountText()).toMatch(/2 PiH/);
    send.sendData.amount = 3072;
    await settle();
    expect(vm.hashuBuffer).toBe("3");
    // Reset after sending clears what was typed.
    send.sendData.amount = null;
    await settle();
    expect(vm.hashuBuffer).toBe("");
  });

  it("follows auto scale and the THd family", async () => {
    const s = useSettingsStore();
    s.hashuDisplayUnit = "THD" as any;
    const vm = await open();
    expect(vm.hashuDisplay.label).toBe("THd");
    await type("1");
    expect(useSendTokensStore().sendData.amount).toBe(
      Math.round(vm.hashuDisplay.factor)
    );
    expect(amountText()).toMatch(/1 THd/);
    // Switching to TiH types whole TiH again.
    s.hashuDisplayUnit = "TiH" as any;
    await settle();
    expect(vm.hashuDisplay).toBe(null);
    expect(vm.hashuBuffer).toBe("");
  });

  it("leaves sat amounts alone", async () => {
    const vm = await open("sat", 100);
    expect(vm.hashuDisplay).toBe(null);
    await type("2", "1");
    expect(useSendTokensStore().sendData.amount).toBe(21);
    expect(vm.hashuBuffer).toBe("");
  });
});

describe("SendTokenDialog slider", () => {
  it("drags hashes in few-proof steps up to the balance", async () => {
    await open("tih", 3070);
    const slider = document.body.querySelector(
      '[data-testid="send-amount-slider"]'
    );
    expect(slider).not.toBe(null);
    (
      document.body.querySelector(
        '[data-testid="send-amount-slider-max"]'
      ) as HTMLElement
    ).click();
    await settle();
    expect(useSendTokensStore().sendData.amount).toBe(3070);
  });

  it("works in sats and cents too, in the keyset's unit", async () => {
    await open("sat", 1000);
    (
      document.body.querySelector(
        '[data-testid="send-amount-slider-max"]'
      ) as HTMLElement
    ).click();
    await settle();
    expect(useSendTokensStore().sendData.amount).toBe(1000);
    wrapper?.unmount();
    await open("usd", 250);
    (
      document.body.querySelector(
        '[data-testid="send-amount-slider-max"]'
      ) as HTMLElement
    ).click();
    await settle();
    // 250 cents = $2.50
    expect(useSendTokensStore().sendData.amount).toBe(2.5);
  });

  it("is not shown once a token is made", async () => {
    const vm = await open("tih", 3070);
    useSendTokensStore().sendData.tokens = "x" as any;
    await settle();
    expect(vm.showSendSlider).toBe(false);
  });
});
