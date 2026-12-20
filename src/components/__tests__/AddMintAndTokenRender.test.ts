// The add-mine sheet (preview fetch, duplicates, unreachable mines) and the
// voucher string view (decoded amount, mine domain, reveal animation).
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
import { useMintsStore } from "src/stores/mints";
import { useMintRecommendationsStore } from "src/stores/mintRecommendations";

const MINT = "https://mint.example";
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.useRealTimers();
});

describe("AddMintDialog", () => {
  let info: Record<string, any>;
  beforeEach(() => {
    info = {};
    const recs = useMintRecommendationsStore();
    recs.getHttpInfoForUrl = vi.fn((u: string) => info[u]) as any;
    recs.hasHttpInfo = vi.fn((u: string) => !!info[u]) as any;
    useMintsStore().mints = [{ url: MINT, keys: [], keysets: [] }] as any;
  });

  async function mountSheet(data: Record<string, any>, open = true) {
    const Sheet = (await import("../AddMintDialog.vue")).default;
    wrapper = await mountApp(Sheet, {
      props: {
        addMintData: data,
        showAddMintDialog: open,
        addMintBlocking: false,
      },
      global: {
        stubs: {
          BottomSheet: { template: "<div><slot /></div>" },
          MintAuditInfo: true,
          MintInfoContainer: true,
        },
      },
    });
    await settle();
    return wrapper.vm as any;
  }

  it("previews a reachable mine and adds it", async () => {
    const url = "https://new.example";
    useMintRecommendationsStore().requestMintHttpInfo = vi.fn(async () => {
      info[url] = { name: "New Mine", icon_url: "https://img/n.png" };
    }) as any;
    const vm = await mountSheet({ url, nickname: "", kind: "pool" });
    await settle();
    expect(vm.kindKey).toBe("pool");
    expect(vm.mintDisplayName).toBe("New Mine");
    expect(vm.mintIconUrl).toBe("https://img/n.png");
    expect(vm.mintInfoLoading).toBe(false);
    expect(vm.messageState).toBe("description");
    expect(vm.addMintDisabled).toBe(false);
    vm.addMintLocal();
    expect(wrapper!.emitted("add")![0]).toEqual([
      { url, nickname: "", kind: "pool" },
      true,
    ]);
    vm.showAddMintDialogLocal = false;
    expect(wrapper!.emitted("update:showAddMintDialog")![0]).toEqual([false]);
  });

  it("blocks a mine that is already added or can't be reached", async () => {
    let vm = await mountSheet({ url: MINT, nickname: "Mine" });
    expect(vm.mintAlreadyAdded).toBe(true);
    expect(vm.messageState).toBe("added");
    expect(vm.mintDisplayName).toBe("Mine");
    vm.addMintLocal();
    expect(wrapper!.emitted("add")).toBeUndefined();
    wrapper!.unmount();

    useMintRecommendationsStore().requestMintHttpInfo = vi.fn(async () => {
      throw new Error("offline");
    }) as any;
    vm = await mountSheet({ url: "https://down.example", nickname: "" });
    await settle();
    expect(vm.mintInfoError).toBe(true);
    expect(vm.messageState).toBe("error");
    expect(vm.mintDisplayName).toContain("down.example");

    // Info arriving late clears the error.
    info["https://down.example"] = { name: "Down" };
    await wrapper!.setProps({
      addMintData: { url: "https://down.example", nickname: "" },
    });
    await settle();
    expect(vm.kindKey).toBe("");
  });

  it("stays idle without a URL", async () => {
    const vm = await mountSheet({ url: "", nickname: "" });
    expect(vm.mintDisplayName).toBe("");
    expect(vm.mintInfoLoading).toBe(false);
  });
});

describe("TokenStringRender", () => {
  it("shows voucher words as plain text, nothing underlined", async () => {
    const Render = (await import("../TokenStringRender.vue")).default;
    wrapper = await mountApp(Render, {
      props: { tokenString: "", words: "abandon the ability, able about." },
    });
    await settle();
    const box = wrapper.find('[data-testid="receive-token-words"]');
    expect(box.text()).toBe("abandon the ability, able about.");
    expect(box.find("u").exists()).toBe(false);
  });

  it("shows the amount and mine domain and reveals the string", async () => {
    let frame: FrameRequestCallback | null = null;
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      frame = cb;
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const token = getEncodedToken({
      mint: MINT,
      unit: "sat",
      proofs: [
        {
          id: "00ad268c4d1f5826",
          amount: 8,
          secret: "s",
          C: "02" + "11".repeat(32),
        },
      ],
    } as any);
    const Render = (await import("../TokenStringRender.vue")).default;
    wrapper = await mountApp(Render, {
      props: { tokenString: token },
    });
    await settle();
    const vm = wrapper.vm as any;
    expect(vm.mintName).toBe("mint.example");
    expect(vm.displayAmount).toContain("8");
    const start = performance.now();
    frame!(start + 500);
    expect(vm.displayedToken.length).toBeGreaterThan(0);
    frame!(start + 10_000);
    expect(vm.displayedToken).toBe(token);

    await wrapper.setProps({ tokenString: "not a token" });
    expect(vm.mintName).toBe("");
    expect(vm.displayAmount).toBe("");
    await wrapper.setProps({ tokenString: "" });
    expect(vm.displayedToken).toBe("");
    vi.unstubAllGlobals();
  });
});
