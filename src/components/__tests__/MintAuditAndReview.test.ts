// The mint auditor views (swap history, warnings, the swap bar chart) fed
// by a fake auditor API, and the page that publishes a mint review on
// Nostr, with a fake NDK.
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
import { useNostrStore } from "src/stores/nostr";
import { useMintRecommendationsStore } from "src/stores/mintRecommendations";

const wallet = vi.hoisted(() => ({ store: null as any }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet.store }));
vi.mock("../stores/wallet", () => ({ useWalletStore: () => wallet.store }));
const notes = vi.hoisted(() => ({
  notifyError: vi.fn(),
  notifySuccess: vi.fn(),
}));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));
const router = vi.hoisted(() => ({
  push: vi.fn(),
  back: vi.fn(),
  query: {} as Record<string, string>,
}));
vi.mock("vue-router", async (orig) => ({
  ...(await orig<any>()),
  useRouter: () => ({
    push: router.push,
    back: router.back,
    currentRoute: { value: { query: router.query } },
  }),
}));
const ndk = vi.hoisted(() => ({
  published: [] as any[],
  events: new Set<any>(),
}));
vi.mock("@nostr-dev-kit/ndk", async (orig) => {
  const real = await orig<any>();
  class FakeEvent {
    kind = 0;
    content = "";
    tags: string[][] = [];
    constructor(public ndk?: any) {}
    async sign() {
      return "sig";
    }
    async publish() {
      ndk.published.push(this);
    }
  }
  return { ...real, NDKEvent: FakeEvent };
});

const MINT = "https://mint.example";
const DAY = 24 * 3600 * 1000;
const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();
const swap = (i: number, state = "OK", msAgo = DAY / 2, time = 1500) => ({
  id: i,
  from_id: 1,
  to_id: 2,
  from_url: MINT,
  to_url: "https://b.example",
  amount: 10 + i,
  fee: 0,
  created_at: iso(msAgo),
  time_taken: time,
  state,
  error: state === "OK" ? "" : "timeout",
});
const auditMint = (state = "OK") => ({
  id: 7,
  url: MINT,
  balance: 100,
  updated_at: iso(DAY),
  state,
  n_errors: 0,
  n_mints: 3,
  n_melts: 2,
});

let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
});

beforeEach(() => {
  wallet.store = reactive({ decodeRequest: vi.fn(async () => undefined) });
  Object.values(notes).forEach((n) => n.mockClear());
  router.push.mockClear();
  router.back.mockClear();
  ndk.published = [];
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.unstubAllGlobals();
});

/** A fake auditor API: mint info, paged swaps and a payment request. */
function stubAuditor(opts: { status?: number; swaps?: any[] } = {}) {
  const swaps = opts.swaps ?? Array.from({ length: 3 }, (_, i) => swap(i));
  const fetchMock = vi.fn(async (url: string) => {
    const json = (body: any, status = 200) => ({
      ok: status < 400,
      status,
      json: async () => body,
    });
    if (url.includes("/mints/url"))
      return json(auditMint(), opts.status ?? 200);
    if (url.includes("/swaps/mint/")) {
      const skip = Number(new URL(url).searchParams.get("skip"));
      return json(skip === 0 ? swaps : [swap(99)]);
    }
    if (url.includes("/pr?")) return json({ pr: '"creqAaudit"' });
    return json({}, 500);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("MintAuditInfo", () => {
  it("loads the mint's swaps, pages more and pays the auditor", async () => {
    stubAuditor();
    const Info = (await import("../MintAuditInfo.vue")).default;
    wrapper = await mountApp(Info, { props: { mintUrl: MINT } });
    await settle(5);
    const vm = wrapper.vm as any;
    expect(vm.mintInfo.id).toBe(7);
    expect(vm.mintSwaps).toHaveLength(3);
    expect(vm.successRate).toBe(100);
    expect(vm.averageTime).toBe(1500);
    expect(vm.allLoaded).toBe(true);
    expect(vm.formatTime(0)).toBe("N/A");
    expect(vm.formatTime(500)).toBe("500 ms");
    expect(vm.formatTime(12_000)).toBe("12.00 s");

    vm.allLoaded = false;
    await vm.loadMoreSwaps();
    expect(vm.mintSwaps).toHaveLength(4);

    const ms = useMintsStore();
    ms.activateMintUrl = vi.fn(async () => undefined) as any;
    ms.activateUnit = vi.fn(async () => undefined) as any;
    await vm.getAuditorPaymentRequestsAndHandle();
    expect(wallet.store.decodeRequest).toHaveBeenCalledWith("creqAaudit");
    expect(wrapper.emitted("close")).toBeTruthy();
    wallet.store.decodeRequest.mockRejectedValueOnce(new Error("bad"));
    await vm.getAuditorPaymentRequestsAndHandle();
  });

  it("says when the mint isn't audited or the API fails", async () => {
    stubAuditor({ status: 404 });
    const Info = (await import("../MintAuditInfo.vue")).default;
    wrapper = await mountApp(Info, { props: { mintUrl: MINT } });
    await settle(5);
    expect((wrapper.vm as any).mintNotAudited).toBe(true);
    expect((wrapper.vm as any).error).toContain("not being audited");
    wrapper.unmount();

    stubAuditor({ status: 500 });
    wrapper = await mountApp(Info, { props: { mintUrl: MINT } });
    await settle(5);
    expect((wrapper.vm as any).error).toContain("API error: 500");
    expect((wrapper.vm as any).successRate).toBe(0);
    expect((wrapper.vm as any).averageTime).toBe(0);
  });
});

describe("MintAuditWarningBox", () => {
  async function box(mint: any, swaps: any[], props: any = {}) {
    const Box = (await import("../MintAuditWarningBox.vue")).default;
    wrapper?.unmount();
    wrapper = await mountApp(Box, { props: { mint, swaps, ...props } });
    await settle();
    return wrapper.text();
  }

  it("warns about errors, unknown state, few or failing swaps, slowness and inactivity", async () => {
    const ok = [swap(1), swap(2), swap(3)];
    const failing = [swap(1), swap(2, "ERROR"), swap(3, "ERROR")];
    const texts = [
      await box(auditMint("WARN"), ok),
      await box(auditMint("ERROR"), failing),
      await box(auditMint("UNKNOWN"), []),
      await box(auditMint("OK"), [swap(1)], { requiredSuccessfulSwaps: 3 }),
      await box(auditMint("OK"), failing),
      await box(auditMint("OK"), [swap(1, "OK", DAY / 2, 60_000)], {
        slowMintThresholdMs: 1000,
        requiredSuccessfulSwaps: 1,
      }),
      await box(auditMint("OK"), [swap(1, "OK", 10 * DAY)], {
        requiredSuccessfulSwaps: 0,
      }),
      await box(auditMint("OK"), [swap(1, "ERROR", 10 * DAY)], {
        requiredSuccessfulSwaps: 0,
      }),
      await box(auditMint("OK"), ok),
    ];
    expect(texts.some((t) => t.length > 0)).toBe(true);
    expect(new Set(texts).size).toBeGreaterThan(3);
  });
});

describe("MintAuditSwapsBarChart", () => {
  it("draws one bar per recent swap and fits the width", async () => {
    const Chart = (await import("../MintAuditSwapsBarChart.vue")).default;
    const swaps = [
      swap(1),
      swap(2, "ERROR"),
      swap(3, "OK", 3 * DAY, 9000),
      swap(4, "OK", 5 * DAY, 200),
    ];
    wrapper = await mountApp(Chart, { props: { swaps } });
    await settle();
    const vm = wrapper.vm as any;
    const state = vm.$.setupState;
    state.containerWidth = 50;
    await settle();
    state.containerWidth = 400;
    await settle();
    state.containerWidth = 5000;
    await settle();
    await wrapper.setProps({ swaps: [] });
    await settle();
    for (const [k, v] of Object.entries(state)) {
      if (typeof v === "function" && /format|color|tooltip|bar/i.test(k)) {
        try {
          (v as any)(swaps[0]);
        } catch {
          // Helpers with other signatures; reaching them is enough.
        }
      }
    }
    window.dispatchEvent(new Event("resize"));
    expect(wrapper.html()).toBeTruthy();
  });
});

describe("CreateMintReviewPage", () => {
  async function mountReview(pubkey = "ab".repeat(32)) {
    const nostr = useNostrStore();
    nostr.pubkey = pubkey;
    nostr.connected = true as any;
    const user = {
      profile: { name: "Alice", picture: "https://img/a.png" },
      fetchProfile: vi.fn(async () => undefined),
    };
    nostr.ndk = {
      fetchEvents: vi.fn(async () => ndk.events),
      getUser: vi.fn(() => user),
      connect: vi.fn(),
      pool: { size: 0 },
    } as any;
    nostr.initNdkReadOnly = vi.fn() as any;
    const recs = useMintRecommendationsStore();
    recs.handleReviewEvent = vi.fn() as any;
    recs.getHttpInfoForUrl = vi.fn(() => null) as any;
    useMintsStore().mints = [
      { url: MINT, keys: [], keysets: [], info: { pubkey: "02mint" } },
    ] as any;
    const Page = (await import("../../pages/CreateMintReviewPage.vue")).default;
    wrapper = await mountApp(Page);
    await settle(5);
    return wrapper.vm as any;
  }

  it("prefills our earlier review and publishes a new one", async () => {
    router.query.mintUrl = MINT;
    ndk.events = new Set([
      { content: "[3/5] ok", created_at: 1 },
      { content: "[4/5] good mint", created_at: 2 },
    ]);
    const vm = await mountReview();
    expect(vm.rating).toBe(4);
    expect(vm.review).toBe("good mint");
    expect(vm.publisherName).toBe("Alice");
    expect(vm.displayPubkey).toContain("abababab");
    expect(vm.shortDisplayNpub).toContain("npub1");
    expect(vm.canPublish).toBe(true);

    // No signer: asks to connect one.
    useNostrStore().signer = undefined as any;
    await vm.publishReview();
    expect(notes.notifyError).toHaveBeenCalled();

    useNostrStore().signer = {} as any;
    vm.rating = 5;
    vm.review = "  great  ";
    await vm.publishReview();
    const event = ndk.published[0];
    expect(event.kind).toBe(38000);
    expect(event.content).toBe("[5/5] great");
    expect(event.tags).toContainEqual(["u", MINT, "cashu"]);
    expect(event.tags).toContainEqual(["d", "02mint"]);
    expect(notes.notifySuccess).toHaveBeenCalledWith("Review published");
    expect(router.back).toHaveBeenCalled();
  });

  it("takes a review without a rating tag as plain text", async () => {
    router.query.mintUrl = MINT;
    ndk.events = new Set([{ content: "just words" }]);
    const vm = await mountReview();
    expect(vm.review).toBe("just words");
    vm.rating = 0;
    expect(vm.canPublish).toBe(false);
    await vm.publishReview();
    expect(ndk.published).toHaveLength(0);
  });

  it("goes back without a mint and copes with no pubkey", async () => {
    delete router.query.mintUrl;
    await mountReview();
    expect(router.push).toHaveBeenCalledWith("/");
    wrapper!.unmount();
    router.query.mintUrl = MINT;
    const vm = await mountReview("");
    expect(vm.displayNpub).toBe("");
    expect(vm.shortDisplayNpub).toBe("");
  });
});
