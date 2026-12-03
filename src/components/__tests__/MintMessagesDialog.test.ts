// The chat with a mint: opening syncs and marks read, sending (and its
// failure), and hashes the mint sent shown as claimed or receivable.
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
import { getEncodedToken } from "@cashu/cashu-ts";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { useMintMessagesStore } from "src/stores/mintMessages";
import { useMintsStore } from "src/stores/mints";
import { useWalletStore } from "src/stores/wallet";
import { useReceiveTokensStore } from "src/stores/receiveTokensStore";

const MINT = "https://mint.example";
const PUB = "ab".repeat(32);
const KS = "00ad268c4d1f5826";
const proof = (secret: string) => ({
  id: KS,
  amount: 8,
  secret,
  C: "02" + "11".repeat(32),
});
const tokenOf = (...secrets: string[]) =>
  getEncodedToken({
    mint: MINT,
    unit: "sat",
    proofs: secrets.map(proof),
  } as any);

let wrapper: VueWrapper<any> | null = null;
const router = { push: vi.fn() };

beforeAll(async () => {
  await bootApp();
});

beforeEach(() => {
  localStorage.clear();
  useMintsStore().mints = [
    { url: MINT, keys: [], keysets: [{ id: KS, unit: "sat", active: true }] },
  ] as any;
  const store = useMintMessagesStore();
  store.conversations = {};
  store.sync = vi.fn(async () => undefined) as any;
  store.send = vi.fn(async () => undefined) as any;
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.useRealTimers();
});

async function mountDialog() {
  const Dialog = (await import("../MintMessagesDialog.vue")).default;
  wrapper = await mountApp(Dialog, {
    props: {
      modelValue: true,
      pubkey: PUB,
      npub: "npub1" + "q".repeat(58),
      relays: ["wss://mint-relay.example"],
      mintUrl: MINT,
      title: "Mine",
    },
    global: {
      stubs: { QDialog: { template: "<div><slot /></div>" } },
      mocks: { $route: { path: "/mint" }, $router: router },
    },
  });
  await settle();
  return wrapper.vm as any;
}

describe("MintMessagesDialog", () => {
  it("opens the conversation, syncs every so often, and stops on hide", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const vm = await mountDialog();
    const store = useMintMessagesStore();
    vm.onShow();
    expect(store.conversations[PUB]).toMatchObject({
      relays: ["wss://mint-relay.example"],
      mintUrl: MINT,
      title: "Mine",
    });
    expect(store.sync).toHaveBeenCalledWith(PUB);
    vi.advanceTimersByTime(15_000);
    expect((store.sync as any).mock.calls.length).toBeGreaterThanOrEqual(2);
    vm.onHide();
    const calls = (store.sync as any).mock.calls.length;
    vi.advanceTimersByTime(30_000);
    expect((store.sync as any).mock.calls.length).toBe(calls);
    expect(vm.shortNpub).toMatch(/^npub1q{7}…q{6}$/);
    expect(vm.when(1_700_000_000)).toBeTruthy();
    expect(wrapper!.find('[data-testid="mint-messages-empty"]').exists()).toBe(
      true
    );
  });

  it("sends the draft, and shows why when it can't", async () => {
    const vm = await mountDialog();
    const store = useMintMessagesStore();
    vm.draft = "  ";
    await vm.send();
    expect(store.send).not.toHaveBeenCalled();
    vm.draft = "Do you sell PHd?";
    await vm.send();
    expect(store.send).toHaveBeenCalledWith(PUB, "Do you sell PHd?");
    expect(vm.draft).toBe("");
    (store.send as any).mockRejectedValueOnce(new Error("No relay took it"));
    vm.draft = "again";
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await vm.send();
    expect(vm.error).toContain("No relay took it");
    expect(vm.draft).toBe("again");
    expect(vm.sending).toBe(false);
  });

  it("checks whether hashes the mint sent were already claimed", async () => {
    const spentTok = tokenOf("a");
    const freshTok = tokenOf("b");
    const vm = await mountDialog();
    const wallet = useWalletStore();
    vi.spyOn(wallet, "mintWallet").mockResolvedValue({
      groupProofsByState: vi.fn(async (ps: any[]) => ({
        spent: ps.filter((p) => p.secret === "a"),
      })),
    } as any);
    const store = vm.store;
    const convo = store.open(PUB, []);
    convo.messages.push(
      { id: "1", outgoing: false, text: `here: ${spentTok}`, created_at: 1 },
      { id: "2", outgoing: false, text: freshTok, created_at: 2 },
      { id: "3", outgoing: true, text: tokenOf("c"), created_at: 3 },
      { id: "4", outgoing: false, text: "cashuBnotatoken", created_at: 4 }
    );
    await settle();
    await vm.checkClaimed();
    await settle();
    expect(vm.claimed[spentTok]).toBe("spent");
    expect(vm.claimed[freshTok]).toBe("unspent");
    expect(Object.keys(vm.claimed)).not.toContain(tokenOf("c"));
    expect(store.unread(PUB)).toBe(0);

    // Receive opens the wallet's receive dialog and closes the chat.
    vm.receive(freshTok);
    const receive = useReceiveTokensStore();
    expect(receive.receiveData.tokensBase64).toBe(freshTok);
    expect(receive.showReceiveTokens).toBe(true);
    expect(wrapper!.emitted("update:modelValue")!.at(-1)).toEqual([false]);
    expect(router.push).toHaveBeenCalledWith("/");
  });
});
