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
import { useTokensStore } from "src/stores/tokens";
import * as claims from "src/js/message-claims";

// The mine's NUT-07 answer: spent for secret "a" only; secret "z" is on a
// mine that can't be reached.
const checkPayments = vi.fn(async (payments: claims.ChatPayment[]) => {
  const out = new Map<claims.ChatPayment, "spent" | "unspent">();
  for (const p of payments) {
    if (p.secrets[0] === "z") continue;
    const spent = p.secrets.every((s) => s === "a");
    out.set(p, spent ? "spent" : "unspent");
    if (spent) claims.remember(p);
  }
  return out;
});
vi.mock("src/js/message-claims", async (orig) => ({
  ...((await orig()) as object),
  checkPayments: (ps: any) => checkPayments(ps),
}));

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
  claims.resetClaimsCache();
  checkPayments.mockClear();
  useTokensStore().historyTokens = [];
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
    expect(
      wrapper!.findAll('[data-testid="mint-message-claimed"]').length
    ).toBe(1);
    expect(
      wrapper!.findAll('[data-testid="mint-message-receive"]').length
    ).toBe(1);

    // Receive opens the wallet's receive dialog and closes the chat.
    vm.receive(freshTok);
    const receive = useReceiveTokensStore();
    expect(receive.receiveData.tokensBase64).toBe(freshTok);
    expect(receive.showReceiveTokens).toBe(true);
    expect(wrapper!.emitted("update:modelValue")!.at(-1)).toEqual([false]);
    expect(router.push).toHaveBeenCalledWith("/");
  });

  it("remembers claimed hashes across opens, and trusts its own history", async () => {
    const spentTok = tokenOf("a");
    const mineTok = tokenOf("h1", "h2");
    const offlineTok = tokenOf("z");
    const vm = await mountDialog();
    const convo = vm.store.open(PUB, []);
    convo.messages.push(
      { id: "1", outgoing: false, text: spentTok, created_at: 1 },
      { id: "2", outgoing: false, text: mineTok, created_at: 2 }
    );
    // This wallet's history already holds the second payment's proofs.
    useTokensStore().historyTokens = [
      {
        id: "r",
        status: "paid",
        amount: 16,
        date: "2026-12-01 00:00:00",
        token: mineTok,
        mint: MINT,
        unit: "sat",
      },
    ] as any;
    await settle();
    await vm.checkClaimed();
    expect(vm.claimed[spentTok]).toBe("spent");
    expect(vm.claimed[mineTok]).toBe("spent");
    // Only the payment history didn't know about went to the mine.
    expect(checkPayments).toHaveBeenCalledTimes(1);
    expect(checkPayments.mock.calls[0][0].map((p) => p.secrets)).toEqual([
      ["a"],
    ]);

    // Reopened later (history gone, mine offline): still claimed, no ask.
    useTokensStore().historyTokens = [];
    checkPayments.mockClear();
    vm.onShow();
    await settle();
    expect(vm.claimed[spentTok]).toBe("spent");
    expect(checkPayments).not.toHaveBeenCalled();

    // While the mine is asked: a note, not a Receive button.
    let release: () => void = () => undefined;
    checkPayments.mockImplementationOnce(
      (ps) =>
        new Promise((r) => {
          release = () => r(new Map(ps.map((p) => [p, "unspent"])) as any);
        })
    );
    convo.messages.push({
      id: "3",
      outgoing: false,
      text: tokenOf("b"),
      created_at: 3,
    });
    await settle();
    expect(vm.claimed[tokenOf("b")]).toBe("checking");
    expect(
      wrapper!.find('[data-testid="mint-message-checking"]').exists()
    ).toBe(true);
    release();
    await settle();
    expect(vm.claimed[tokenOf("b")]).toBe("unspent");

    // A mine that can't be reached keeps the Receive button.
    convo.messages.push({
      id: "4",
      outgoing: false,
      text: offlineTok,
      created_at: 4,
    });
    await settle();
    expect(vm.claimed[offlineTok]).toBe("unspent");
  });

  it("asks the mine about a payment whose history row is only pending", async () => {
    // A payment that came in over chat gets a pending row before it is
    // received; if receiving failed, it is not claimed.
    const tok = tokenOf("p");
    const vm = await mountDialog();
    const convo = vm.store.open(PUB, []);
    useTokensStore().historyTokens = [
      {
        id: "pending",
        status: "pending",
        amount: 8,
        date: "2026-12-09 13:49:00",
        token: tok,
        mint: MINT,
        unit: "sat",
      },
    ] as any;
    convo.messages.push({ id: "1", outgoing: false, text: tok, created_at: 1 });
    await settle();
    await vm.checkClaimed();
    expect(checkPayments).toHaveBeenCalledTimes(1);
    expect(vm.claimed[tok]).toBe("unspent");
    expect(wrapper!.find('[data-testid="mint-message-receive"]').exists()).toBe(
      true
    );
    expect(claims.isRemembered({ mint: MINT, secrets: ["p"] })).toBe(false);
  });
});
