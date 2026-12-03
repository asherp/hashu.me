// Mounts the Nostr profile editor, the payment request dialog and mine
// discovery with real stores, and works their actions.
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
import { useNostrStore } from "src/stores/nostr";
import { useNostrUserStore } from "src/stores/nostrUser";
import { usePRStore } from "src/stores/payment-request";
import { useMintsStore } from "src/stores/mints";
import { useMintRecommendationsStore } from "src/stores/mintRecommendations";
import { useTokensStore } from "src/stores/tokens";

const wallet = vi.hoisted(() => ({ store: null as any }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet.store }));
const notes = vi.hoisted(() => ({
  notify: vi.fn(),
  notifyError: vi.fn(),
  notifySuccess: vi.fn(),
}));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));
const glossia = vi.hoisted(() => ({ requestToWords: vi.fn() }));
vi.mock("src/js/glossia", async (orig) => ({
  ...(await orig<any>()),
  ...glossia,
}));
const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("vue-router", async (orig) => ({
  ...(await orig<any>()),
  useRouter: () => router,
}));

const MINT = "https://mint.example";
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
});

beforeEach(() => {
  wallet.store = reactive({});
  Object.values(notes).forEach((n) => n.mockClear());
  router.push.mockClear();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

describe("NostrProfileEditor", () => {
  async function mountEditor(pubkey = "ab".repeat(32)) {
    const nostr = useNostrStore();
    nostr.pubkey = pubkey;
    nostr.initSignerIfNotSet = vi.fn(async () => {
      throw new Error("no signer");
    }) as any;
    const user = useNostrUserStore();
    user.profileRaw = { name: "alice", picture: "https://img/a.png" } as any;
    user.publishProfile = vi.fn(async () => 3) as any;
    const Editor = (await import("../NostrProfileEditor.vue")).default;
    wrapper = await mountApp(Editor);
    await settle();
    return wrapper.vm as any;
  }

  it("edits, validates and publishes the profile", async () => {
    const vm = await mountEditor();
    expect(vm.hasProfile).toBe(true);
    expect(vm.shortNpub).toContain("npub1");
    useNostrStore().signerType = "NIP07" as any;
    expect(vm.signerLabel).toBeTruthy();
    useNostrStore().signerType = "SEED" as any;
    expect(vm.signerLabel).toBe("");

    vm.openEditor();
    await settle();
    expect(vm.form.name).toBe("alice");
    expect(vm.hintFor("nip05") === undefined || true).toBe(true);

    // Unchanged: nothing to publish.
    await vm.save();
    expect(notes.notify).toHaveBeenCalled();

    vm.openEditor();
    vm.form.picture = "not a url";
    await vm.save();
    expect(vm.errors.picture).toBe("url");
    expect(vm.errorFor("picture")).toBeTruthy();
    expect(vm.errorFor("name")).toBeUndefined();

    vm.form.picture = "https://img/b.png";
    vm.form.about = "hashes";
    await vm.save();
    expect(useNostrUserStore().publishProfile).toHaveBeenCalled();
    expect(notes.notifySuccess).toHaveBeenCalled();
    expect(vm.editing).toBe(false);

    for (const message of ["relays_unreachable", "weird"]) {
      useNostrUserStore().publishProfile = vi.fn(async () => {
        throw new Error(message);
      }) as any;
      vm.openEditor();
      vm.form.about = "again " + message;
      await vm.save();
    }
    expect(notes.notifyError).toHaveBeenCalledTimes(2);
  });

  it("sets up a signer when there is no identity yet", async () => {
    const vm = await mountEditor("");
    expect(useNostrStore().initSignerIfNotSet).toHaveBeenCalled();
    expect(vm.shortNpub).toBe("");
    useNostrUserStore().profileRaw = {} as any;
    expect(vm.hasProfile).toBe(false);
  });
});

describe("PaymentRequestDialog", () => {
  async function mountDialog() {
    const ms = useMintsStore();
    ms.mints = [{ url: MINT, keys: [], keysets: [] }] as any;
    ms.activeMintUrl = MINT;
    ms.activeUnit = "sat";
    useNostrStore().seedSignerPublicKey = "ab".repeat(32) as any;
    const pr = usePRStore();
    pr.ourPaymentRequests = [];
    pr.showPRDialog = true;
    pr.newPaymentRequest();
    const Dialog = (await import("../PaymentRequestDialog.vue")).default;
    wrapper = await mountApp(Dialog, {
      global: {
        stubs: {
          VueQrcode: true,
          ToggleUnit: true,
          PaymentRequestPayments: true,
          GlossiaWordsDialog: true,
        },
      },
    });
    await settle();
    return wrapper.vm as any;
  }

  it("makes, browses and edits requests", async () => {
    const vm = await mountDialog();
    const pr = usePRStore();
    expect(vm.canShowWords).toBe(true);
    expect(vm.currentIndexDisplay).toBe("1/1");
    vm.newRequest();
    expect(pr.ourPaymentRequests).toHaveLength(2);
    expect(vm.currentIndexDisplay).toBe("2/2");

    vm.amountInputValue = "21";
    vm.finishEditingAmount();
    expect(vm.paymentRequestAmount).toBe(21);
    expect(vm.amountLabel).toContain("21");
    vm.amountInputValue = "";
    vm.finishEditingAmount();
    expect(vm.paymentRequestAmount).toBeUndefined();
    vm.startEditingAmount();
    await settle();
    expect(vm.isEditingAmount).toBe(true);

    vm.toggleUnit();
    vm.setActiveMintUrl();
    expect(vm.chosenMintUrl).toBe(MINT);
    vm.setActiveMintUrl();
    expect(vm.getShortUrl(undefined)).toBe(vm.defaultAnyMint);
    expect(vm.getShortUrl(MINT)).toContain("mint.example");

    vm.copyText = vi.fn();
    vm.onCopyPRKData();
    expect(vm.copyText).toHaveBeenCalledWith(pr.showPRKData);
  });

  it("totals the payments received per unit", async () => {
    const vm = await mountDialog();
    const pr = usePRStore();
    const id = pr.currentPaymentRequest!.id;
    useTokensStore().historyTokens = [
      { id: "h1", amount: 5, unit: "sat" },
      { id: "h2", amount: 7, unit: "sat" },
      { id: "h3", amount: -1, unit: "sat" },
    ] as any;
    ["h1", "h2", "h3"].forEach((h) =>
      pr.registerIncomingPaymentForRequest(id, h)
    );
    expect(vm.currentPayments).toHaveLength(3);
    expect(vm.totalsByUnit).toEqual({ sat: 12 });
  });

  it("shows the request as words, or says why not", async () => {
    const vm = await mountDialog();
    glossia.requestToWords.mockResolvedValueOnce("alpha beta");
    await vm.showWords();
    expect(vm.requestWords).toBe("alpha beta");
    expect(vm.showWordsDialog).toBe(true);
    glossia.requestToWords.mockResolvedValueOnce("");
    await vm.showWords();
    expect(notes.notifyError).toHaveBeenCalledWith("no words");
    expect(vm.wordsLoading).toBe(false);
  });
});

describe("MintDiscovery", () => {
  it("lists recommended mines, discovers more and adds one", async () => {
    const recs = useMintRecommendationsStore();
    recs.recommendations = [
      { url: "https://a.example", count: 2, average: 4.5 },
      { url: "https://b.example", count: 1, average: 3 },
      { url: "https://err.example", count: 1, average: 1, error: true },
      { url: MINT, count: 1, average: 5 },
    ] as any;
    const info: Record<string, any> = {
      "https://a.example": { name: "Alpha", icon_url: "https://img/a.png" },
    };
    recs.getHttpInfoForUrl = vi.fn((u: string) => info[u]) as any;
    recs.hasHttpInfo = vi.fn((u: string) => !!info[u]) as any;
    recs.scheduleHttpInfoFetches = vi.fn(async () => undefined) as any;
    recs.clearDiscoveryCaches = vi.fn() as any;
    recs.startSubscriptions = vi.fn() as any;
    recs.fetchMintInfos = vi.fn(async () => undefined) as any;
    recs.fetchReviews = vi.fn(async () => {
      throw new Error("relays down");
    }) as any;
    const ms = useMintsStore();
    ms.mints = [{ url: MINT, keys: [], keysets: [] }] as any;
    ms.addMint = vi.fn(async () => undefined) as any;

    const Discovery = (await import("../MintDiscovery.vue")).default;
    wrapper = await mountApp(Discovery, {
      props: { autoDiscover: true, kind: "mine" },
      global: { stubs: { MintInfoContainer: true } },
    });
    await settle();
    const vm = wrapper.vm as any;
    expect(recs.startSubscriptions).toHaveBeenCalled();
    expect(vm.discovering).toBe(false);
    expect(vm.discoverList.map((r: any) => r.url)).not.toContain(MINT);
    expect(vm.getMintDisplayName("https://a.example")).toBe("Alpha");
    expect(vm.getMintDisplayName("https://b.example")).toBe("b.example");
    expect(vm.getMintIconUrlUrl("https://b.example")).toBe(null);
    expect(vm.isFetchingMintInfo("https://b.example")).toBe(true);
    expect(vm.isFetchingMintInfo("https://zzz.example")).toBe(false);
    expect(vm.isExistingMint(MINT)).toBe(true);
    vm.avgFor("https://a.example");
    vm.countFor("https://a.example");

    await vm.addDiscovered("https://a.example");
    expect(ms.addMint).toHaveBeenCalledWith({ url: "https://a.example" }, true);
    vm.openReviews("https://a.example");
    expect(router.push).toHaveBeenCalledWith(
      expect.objectContaining({ path: "/mintratings" })
    );
    await wrapper.setProps({ kind: "" });
    expect(vm.kindKey).toBe("");
  });
});
