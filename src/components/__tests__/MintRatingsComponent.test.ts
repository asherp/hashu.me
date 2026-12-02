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
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { useNostrStore } from "src/stores/nostr";
import { useNostrUserStore } from "src/stores/nostrUser";
import { useMintRecommendationsStore } from "src/stores/mintRecommendations";

const URL = "https://mint.example";
const ME = "aa".repeat(32);
const FRIEND = "bb".repeat(32);
const STRANGER = "cc".repeat(32);

const review = (
  eventId: string,
  pubkey: string,
  rating: number | null,
  created_at: number,
  comment = ""
) => ({
  eventId,
  pubkey,
  rating,
  created_at,
  comment,
  url: URL,
});

let Ratings: any;
let wrapper: VueWrapper<any> | null = null;
let push: ReturnType<typeof vi.fn>;
let profiles: Record<string, any>;

async function mountRatings(props: any = {}) {
  wrapper = await mountApp(Ratings, {
    props: { url: URL, reviews: [], ...props },
    global: { mocks: { $router: { push } } },
  });
  await settle(5);
  return wrapper;
}

beforeAll(async () => {
  await bootApp();
  Ratings = (await import("../MintRatingsComponent.vue")).default;
});
beforeEach(() => {
  push = vi.fn();
  profiles = {
    [FRIEND]: { name: "Friend", image: "https://img/f.png" },
    [STRANGER]: { display_name: "Stranger" },
  };
  const nostr = useNostrStore();
  nostr.connected = true;
  (nostr as any).ndk = {
    getUser: ({ pubkey }: any) => ({
      profile: undefined as any,
      async fetchProfile() {
        if (pubkey === ME) throw new Error("relay down");
        this.profile = profiles[pubkey];
      },
    }),
  };
  nostr.pubkey = ME;
  const user = useNostrUserStore();
  user.ensureDbInitialized = vi.fn(async () => undefined) as any;
  user.shallowCrawlWebOfTrust = vi.fn(async () => undefined) as any;
  user.wotHopsByPubkey = { [FRIEND]: 1 } as any;
  const recs = useMintRecommendationsStore();
  recs.getReviewsForUrl = vi.fn(async () => []) as any;
  recs.fetchReviewsForUrl = vi.fn(async () => undefined) as any;
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: vi.fn() },
    configurable: true,
  });
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("MintRatingsComponent", () => {
  it("offers the first review when there are none", async () => {
    useNostrUserStore().wotHopsByPubkey = {} as any;
    const w = await mountRatings({ allowCreateReview: true });
    expect(w.vm.hasAnyReviews).toBe(false);
    expect(w.vm.averageDisplay).toBe("n/a");
    expect(w.vm.ratingPercentage(5)).toBe(0);
    expect(useNostrUserStore().shallowCrawlWebOfTrust).toHaveBeenCalled();
    expect(
      useMintRecommendationsStore().fetchReviewsForUrl
    ).toHaveBeenCalledWith(URL);
    w.vm.openCreateReview();
    expect(push).toHaveBeenCalledWith({
      path: "/createreview",
      query: { mintUrl: URL },
    });
  });

  it("merges prop and stored reviews, averages and sorts them with mine pinned", async () => {
    useMintRecommendationsStore().urlReviews.set(URL, [
      review("e3", STRANGER, 2, 300, "meh"),
      review("e1", FRIEND, 5, 100, "great"), // duplicate of the prop review
    ] as any);
    const w = await mountRatings({
      reviews: [
        review("e1", FRIEND, 5, 100, "great"),
        review("e2", ME, 4, 50, ""),
        review("e4", STRANGER, null, 400, "no stars"),
      ],
      allowCreateReview: true,
      mintInfo: { icon_url: "https://img/m.png", name: "Mint" },
    });
    expect(w.vm.allReviews).toHaveLength(4);
    expect(w.vm.ratingsOnly).toHaveLength(3);
    expect(w.vm.averageDisplay).toBe("3.7");
    expect(w.vm.ratingDistribution).toEqual({ 1: 0, 2: 1, 3: 0, 4: 1, 5: 1 });
    expect(w.vm.ratingPercentage(5)).toBeCloseTo(100 / 3);
    const order = () => w.vm.sorted.map((r: any) => r.eventId);
    expect(order()).toEqual(["e2", "e4", "e3", "e1"]);
    w.vm.selectSort("oldest");
    expect(order()).toEqual(["e2", "e1", "e3", "e4"]);
    w.vm.selectSort("highest");
    expect(order()).toEqual(["e2", "e1", "e3", "e4"]);
    w.vm.selectSort("lowest");
    expect(order()[0]).toBe("e2");
    expect(w.vm.currentSortLabel).not.toBe("");
    expect(w.vm.showSortSheet).toBe(false);
    // Profiles load for shown reviewers.
    await settle(5);
    expect(w.vm.profiles[FRIEND]).toEqual({
      name: "Friend",
      picture: "https://img/f.png",
    });
    expect(w.vm.displayName(STRANGER)).toBe("Stranger");
    expect(w.vm.hasProfileName(ME)).toBe(false);
    expect(w.vm.displayName(ME)).toBe(`${ME.slice(0, 8)}…${ME.slice(-4)}`);
    expect(document.body.textContent).toContain("great");
  });

  it("filters by comment and by web of trust", async () => {
    const w = await mountRatings({
      reviews: [
        review("e1", FRIEND, 5, 100, "great"),
        review("e2", ME, 4, 50, " "),
        review("e3", STRANGER, 1, 70, "bad"),
      ],
    });
    w.vm.onlyWithComment = true;
    expect(w.vm.filtered.map((r: any) => r.eventId)).toEqual(["e1", "e3"]);
    w.vm.onlyWithComment = false;
    w.vm.page = 2;
    w.vm.filterByWoT = true;
    await settle();
    expect(w.vm.page).toBe(1);
    expect(w.vm.filtered.map((r: any) => r.eventId).sort()).toEqual([
      "e1",
      "e2",
    ]);
    expect(w.vm.totalReviews).toBe(2);
    expect(w.vm.wotColor(1)).toBe("light-green-5");
    expect(w.vm.wotColor(2)).toBe("amber-5");
    expect(w.vm.wotColor(3)).toBe("");
    expect(w.vm.wotColor(null)).toBe("");
  });

  it("pages through many reviews", async () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      review(`e${i}`, STRANGER, (i % 5) + 1, i)
    );
    const w = await mountRatings({ reviews: many });
    expect(w.vm.totalPages).toBe(2);
    expect(w.vm.paged).toHaveLength(10);
    w.vm.page = 2;
    await settle();
    expect(w.vm.paged).toHaveLength(2);
  });

  it("formats keys and dates and copies an npub", async () => {
    const w = await mountRatings();
    expect(w.vm.shortPubkey("")).toBe("");
    expect(w.vm.npub(FRIEND)).toMatch(/^npub1/);
    expect(w.vm.npub("zz")).toBe("zz…zz");
    expect(w.vm.shortNpub(FRIEND)).toMatch(/^npub1.…/);
    expect(w.vm.formatDate(0)).not.toBe("");
    expect(w.vm.formatDateOnly(0)).toMatch(/19(69|70)/);
    w.vm.copyNpub(FRIEND);
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      w.vm.npub(FRIEND)
    );
    expect(w.vm.myPubkey).toBe(ME);
  });

  it("reloads reviews when the mine changes and survives store errors", async () => {
    const recs = useMintRecommendationsStore();
    const w = await mountRatings();
    await w.setProps({ url: "https://other.example" });
    await settle();
    expect(recs.getReviewsForUrl).toHaveBeenCalledWith("https://other.example");
    recs.getReviewsForUrl = vi.fn(async () => {
      throw new Error("db");
    }) as any;
    useNostrUserStore().ensureDbInitialized = vi.fn(async () => {
      throw new Error("db");
    }) as any;
    wrapper!.unmount();
    const w2 = await mountRatings();
    expect(w2.vm.hasAnyReviews).toBe(false);
    expect(w2.vm.wotHop(STRANGER)).toBeNull();
  });

  it("opens and closes the sort sheet", async () => {
    const w = await mountRatings({
      reviews: [review("e1", FRIEND, 5, 1, "hi")],
    });
    w.vm.showSortSheet = true;
    await settle();
    expect(document.querySelector(".sort-sheet")).not.toBeNull();
    w.vm.closeSortSheet();
    await settle();
    expect(document.querySelector(".sort-sheet")).toBeNull();
  });
});
