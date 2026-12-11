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
import { useMintsStore } from "src/stores/mints";
import { useRestoreStore } from "src/stores/restore";
import { useUiStore } from "src/stores/ui";

const notes = vi.hoisted(() => ({
  notifyError: vi.fn(),
  notifySuccess: vi.fn(),
}));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));

const VALID =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const mints = [
  {
    url: "https://a.example",
    keys: [],
    keysets: [],
    info: { name: "A", icon_url: "https://img/a.png" },
  },
  { url: "https://b.example", keys: [], keysets: [], nickname: "Bee" },
];

let View: any;
let wrapper: VueWrapper<any> | null = null;
let restoreMint: ReturnType<typeof vi.fn>;

async function mountView(onboarding = false) {
  wrapper = await mountApp(View, {
    props: { onboarding },
    global: { stubs: { NostrMintRestore: true } },
  });
  await settle();
  return wrapper;
}

beforeAll(async () => {
  await bootApp();
  View = (await import("../RestoreView.vue")).default;
});
beforeEach(() => {
  localStorage.clear();
  Object.values(notes).forEach((f) => f.mockReset());
  useMintsStore().mints = JSON.parse(JSON.stringify(mints));
  restoreMint = vi.fn(async () => undefined);
  useRestoreStore().restoreMint = restoreMint as any;
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("RestoreView", () => {
  it("checks the seed phrase as it is typed", async () => {
    const w = await mountView();
    expect(w.vm.mnemonicError).toBe("");
    w.vm.mnemonicInput = "Abandon  ABANDON";
    expect(useRestoreStore().mnemonicToRestore).toBe("abandon  abandon");
    expect(w.vm.mnemonicWordCount).toBe(2);
    expect(w.vm.mnemonicError).toBe("2/12 words entered");
    expect(w.vm.isMnemonicValid).toBe(false);
    w.vm.mnemonicInput = Array(12).fill("abandon").join(" ");
    expect(w.vm.isMnemonicValid).toBe(false);
    expect(w.vm.mnemonicError).not.toBe("");
    w.vm.mnemonicInput = `  ${VALID}  `;
    expect(w.vm.isMnemonicValid).toBe(true);
    expect(w.vm.mnemonicError).toBe("");
    expect(document.body.textContent).toContain("a.example");
    expect(w.vm.getMintIconUrl(mints[0])).toBe("https://img/a.png");
    expect(w.vm.getMintIconUrl(mints[1])).toBeUndefined();
    expect(w.vm.getMintIconUrl({ info: {} })).toBeUndefined();
  });

  it("restores only the selected mines, with a valid phrase", async () => {
    const w = await mountView();
    await w.vm.restoreSelectedMints(); // nothing selected
    w.vm.toggleMintSelection("https://b.example");
    expect(w.vm.anySelected).toBe(true);
    expect(w.vm.allSelected).toBe(false);
    await w.vm.restoreSelectedMints(); // invalid phrase
    expect(restoreMint).not.toHaveBeenCalled();
    w.vm.mnemonicInput = ` ${VALID} `;
    await w.vm.restoreSelectedMints();
    expect(restoreMint).toHaveBeenCalledWith("https://b.example");
    expect(useRestoreStore().mnemonicToRestore).toBe(VALID);
    expect(notes.notifySuccess).toHaveBeenCalled();
    expect(w.vm.selectedMintsCount).toBe(0);
    w.vm.selectAllMints();
    expect(w.vm.allSelected).toBe(true);
    w.vm.toggleMintSelection("https://b.example");
    expect(w.vm.selectedMintsCount).toBe(1);
    restoreMint.mockRejectedValueOnce(new Error("offline"));
    await w.vm.restoreSelectedMints();
    expect(notes.notifyError).toHaveBeenCalled();
    expect(w.vm.restoreAllMintsText).toBe(
      w.vm.$t("RestoreView.actions.restore_all_mints.label")
    );
  });

  it("restores one mine or all of them", async () => {
    const w = await mountView();
    await w.vm.restoreMintForMint("https://a.example");
    await w.vm.restoreAllMints();
    expect(restoreMint).not.toHaveBeenCalled();
    w.vm.mnemonicInput = VALID;
    await w.vm.restoreMintForMint("https://a.example");
    expect(restoreMint).toHaveBeenCalledWith("https://a.example");
    await w.vm.restoreAllMints();
    expect(restoreMint).toHaveBeenCalledTimes(3);
    expect(notes.notifySuccess).toHaveBeenCalled();
    restoreMint.mockRejectedValue(new Error("down"));
    await w.vm.restoreMintForMint("https://a.example");
    await w.vm.restoreAllMints();
    expect(notes.notifyError).toHaveBeenCalledTimes(2);
  });

  it("fills in this wallet's own seed with one tap", async () => {
    const w = await mountView();
    w.vm.mnemonic = VALID;
    await settle();
    const btn = document.querySelector(
      '[data-testid="restore-use-own-seed"]'
    ) as HTMLElement;
    expect(btn.textContent).toContain("Use this wallet's seed");
    btn.click();
    await settle();
    expect(useRestoreStore().mnemonicToRestore).toBe(VALID);
    expect(w.vm.isMnemonicValid).toBe(true);
    w.vm.mnemonic = "";
    await settle();
    expect(
      document.querySelector('[data-testid="restore-use-own-seed"]')
    ).toBeNull();
  });

  it("pastes a seed phrase and reports a failed paste", async () => {
    const w = await mountView();
    useUiStore().pasteFromClipboard = vi.fn(
      async () => `  ${VALID.replace(/ /g, "\n")} `
    ) as any;
    await w.vm.pasteMnemonic();
    expect(useRestoreStore().mnemonicToRestore).toBe(VALID);
    useUiStore().pasteFromClipboard = vi.fn(async () => {
      throw new Error("denied");
    }) as any;
    await w.vm.pasteMnemonic();
    expect(notes.notifyError).toHaveBeenCalled();
  });

  it("selects every mine during onboarding, without asking for the phrase", async () => {
    const w = await mountView(true);
    expect(w.vm.allSelected).toBe(true);
    expect(w.vm.isMnemonicValid).toBe(true);
    expect(w.vm.mnemonicError).toBe("");
    useMintsStore().mints.push({
      url: "https://c.example",
      keys: [],
      keysets: [],
    } as any);
    await settle();
    expect(w.vm.selectedMints.has("https://c.example")).toBe(true);
    await w.vm.restoreSelectedMints();
    expect(restoreMint).toHaveBeenCalledTimes(3);
    await w.vm.restoreMintForMint("https://a.example");
    await w.vm.restoreAllMints();
    expect(restoreMint).toHaveBeenCalledTimes(7);
  });

  it("selects all when switched into onboarding", async () => {
    const w = await mountView(false);
    expect(w.vm.anySelected).toBe(false);
    await w.setProps({ onboarding: true });
    expect(w.vm.allSelected).toBe(true);
  });
});
