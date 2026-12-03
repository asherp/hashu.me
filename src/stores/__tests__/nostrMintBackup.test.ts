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

// A fake relay: published backup events can be fetched back.
const relay = vi.hoisted(() => ({ events: [] as any[], fail: false }));
vi.mock("@nostr-dev-kit/ndk", async (orig) => {
  const real = await orig<any>();
  class FakeNDK {
    signer: any;
    constructor(opts: any = {}) {
      this.signer = opts.signer;
    }
    async connect() {}
    assertSigner() {}
    async fetchEvents(filter: any) {
      if (relay.fail) throw new Error("relay down");
      return new Set(
        relay.events.filter(
          (e) => e.kind === filter.kinds[0] && filter.authors.includes(e.pubkey)
        )
      );
    }
  }
  real.NDKEvent.prototype.publish = async function () {
    relay.events.push(this);
    return new Set(["r"]);
  };
  return { ...real, default: FakeNDK };
});
const notes = vi.hoisted(() => ({
  notify: vi.fn(),
  notifyError: vi.fn(),
  notifySuccess: vi.fn(),
}));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));
vi.mock("../js/notify", async (orig) => ({ ...(await orig<any>()), ...notes }));

const wallet = vi.hoisted(() => ({ store: { mnemonic: "" } }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet.store }));
vi.mock("./wallet", () => ({ useWalletStore: () => wallet.store }));

import { useNostrMintBackupStore } from "src/stores/nostrMintBackup";
import { useSettingsStore } from "src/stores/settings";
import { useMintsStore } from "src/stores/mints";

const SEED =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const OTHER_SEED =
  "legal winner thank year wave sausage worth useful legal winner thank yellow";

beforeEach(() => {
  localStorage.clear();
  relay.events = [];
  relay.fail = false;
  Object.values(notes).forEach((f) => f.mockReset());
  wallet.store.mnemonic = SEED;
  useSettingsStore().defaultNostrRelays = ["wss://relay.example"] as any;
  useMintsStore().mints = [
    { url: "https://a.example", keys: [], keysets: [] },
    { url: "https://b.example", keys: [], keysets: [] },
  ] as any;
});
afterEach(() => vi.restoreAllMocks());

describe("nostrMintBackup store", () => {
  it("derives the same backup key from the same seed only", async () => {
    const s = useNostrMintBackupStore();
    const a = await s.initializeBackupKeysFromMnemonic(SEED);
    const b = await s.initializeBackupKeysFromMnemonic(SEED);
    const c = await s.initializeBackupKeysFromMnemonic(OTHER_SEED);
    expect(a).toEqual(b);
    expect(a.publicKeyHex).not.toBe(c.publicKeyHex);
    expect(s.conversationKey).toBeNull();
    await s.initializeBackupKeys();
    expect(s.mintBackupPublicKey).toBe(a.publicKeyHex);
    expect(s.conversationKey).toBeInstanceOf(Uint8Array);
  });

  it("backs up the mine list encrypted and finds it again with the seed", async () => {
    const s = useNostrMintBackupStore();
    useSettingsStore().nostrMintBackupEnabled = false;
    await s.backupMintsToNostr(true); // disabled: nothing
    expect(relay.events).toHaveLength(0);
    await s.enableBackup();
    expect(s.enabled).toBe(true);
    expect(relay.events).toHaveLength(1);
    const ev = relay.events[0];
    expect(ev.kind).toBe(30078);
    expect(ev.tags).toContainEqual(["d", "mint-list"]);
    expect(ev.content).not.toContain("a.example");
    expect(s.lastBackupTimestamp).toBeGreaterThan(0);
    expect(notes.notifySuccess).toHaveBeenCalled();

    const found = await s.searchMintsOnNostr(SEED);
    expect(found.map((m) => m.url)).toEqual([
      "https://a.example",
      "https://b.example",
    ]);
    expect(notes.notify).toHaveBeenCalledWith(
      "Found 2 mint(s) in Nostr backups"
    );
    expect(await s.searchMintsOnNostr(OTHER_SEED)).toEqual([]);
    expect(notes.notify).toHaveBeenCalledWith(
      "No mine backups found on Nostr for this seed phrase"
    );
  });

  it("keeps the newest timestamp per mine and skips undecryptable events", async () => {
    const s = useNostrMintBackupStore();
    useSettingsStore().nostrMintBackupEnabled = true;
    vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    await s.backupMintsToNostr();
    (Date.now as any).mockReturnValue(2_000_000);
    useMintsStore().mints = [
      { url: "https://a.example", keys: [], keysets: [] },
    ] as any;
    await s.backupMintsToNostr();
    relay.events.push({ ...relay.events[0], kind: 30078, content: "garbage" });
    const found = await s.searchMintsOnNostr(SEED);
    expect(found[0]).toMatchObject({
      url: "https://a.example",
      timestamp: 2000,
    });
    expect(found[1]).toMatchObject({
      url: "https://b.example",
      timestamp: 1000,
    });
  });

  it("selects found mines and adds the new ones", async () => {
    const s = useNostrMintBackupStore();
    s.discoveredMints = [
      { url: "https://a.example", timestamp: 1, selected: false },
      { url: "https://c.example", timestamp: 1, selected: false },
      { url: "https://d.example", timestamp: 1, selected: false },
    ];
    s.selectAllMints();
    expect(s.discoveredMints.every((m) => m.selected)).toBe(true);
    s.deselectAllMints();
    s.toggleMintSelection("https://c.example");
    s.toggleMintSelection("https://nope");
    expect(
      s.discoveredMints.filter((m) => m.selected).map((m) => m.url)
    ).toEqual(["https://c.example"]);
    const mints = useMintsStore();
    mints.addMint = vi.fn(async ({ url }: any) => {
      if (url.includes("d.")) throw new Error("offline");
      return { url } as any;
    }) as any;
    s.selectAllMints();
    await s.addSelectedMintsToWallet(s.discoveredMints);
    expect(mints.addMint).toHaveBeenCalledTimes(2); // a.example already there
    expect(notes.notifySuccess).toHaveBeenCalledWith(
      "Added 1 mint(s) to your wallet"
    );
    expect(notes.notifyError).toHaveBeenCalledWith(
      "Failed to add mint https://d.example: offline"
    );
    await s.addSelectedMintsToWallet([]);
    expect(notes.notify).toHaveBeenCalledWith("No new mines were added");
    s.clearDiscoveredMints?.();
  });

  it("reports missing relays, an empty list, a busy backup and search failures", async () => {
    const s = useNostrMintBackupStore();
    useSettingsStore().nostrMintBackupEnabled = true;
    useSettingsStore().defaultNostrRelays = [] as any;
    await expect(s.backupMintsToNostr(true)).rejects.toThrow(
      "No Nostr relays configured"
    );
    useSettingsStore().defaultNostrRelays = ["wss://r"] as any;
    useMintsStore().mints = [];
    await s.backupMintsToNostr();
    expect(relay.events).toHaveLength(0);
    expect(s.needsBackup).toBe(false);
    s.backupInProgress = true;
    await s.backupMintsToNostr();
    s.backupInProgress = false;
    relay.fail = true;
    await expect(s.searchMintsOnNostr(SEED)).rejects.toThrow("relay down");
    expect(s.searchInProgress).toBe(false);
    await s.forceBackup();
    expect(useSettingsStore().nostrMintBackupEnabled).toBe(true);
    s.disableBackup();
    expect(s.enabled).toBe(false);
    expect(s.currentMintUrls).toEqual([]);
  });
});

describe("NostrMintRestore", () => {
  let Comp: any;
  let wrapper: VueWrapper<any> | null = null;
  beforeAll(async () => {
    await bootApp();
    Comp = (await import("src/components/NostrMintRestore.vue")).default;
  });
  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    document.body.innerHTML = "";
  });

  async function mountIt(props: any) {
    wrapper = await mountApp(Comp, { props: { mnemonic: SEED, ...props } });
    await settle();
    return wrapper;
  }

  it("refuses to search with an invalid phrase", async () => {
    const w = await mountIt({ isMnemonicValid: false });
    await w.vm.searchForMints();
    expect(notes.notifyError).toHaveBeenCalled();
    expect(w.vm.hasSearched).toBe(false);
  });

  it("finds backed-up mines, shows their names, and adds the selected ones", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (u: string) => {
        if (String(u).includes("c.example")) throw new Error("down");
        return {
          ok: true,
          status: 200,
          headers: new Headers({ "content-type": "application/json" }),
          json: async () => ({
            name: "Dee",
            icon_url: "https://img/d.png",
            nuts: {},
          }),
          text: async () =>
            JSON.stringify({
              name: "Dee",
              icon_url: "https://img/d.png",
              nuts: {},
            }),
        };
      })
    );
    const s = useNostrMintBackupStore();
    s.searchMintsOnNostr = vi.fn(async () => {
      s.discoveredMints = [
        { url: "https://a.example", timestamp: 1_700_000_000, selected: false },
        { url: "https://c.example", timestamp: 1_700_000_000, selected: false },
        { url: "https://d.example", timestamp: 1_700_000_000, selected: false },
      ];
      return s.discoveredMints;
    }) as any;
    const w = await mountIt({ isMnemonicValid: true });
    await w.vm.searchForMints();
    await settle(10);
    expect(w.vm.hasSearched).toBe(true);
    expect(w.vm.availableMints.map((m: any) => m.url)).toEqual([
      "https://c.example",
      "https://d.example",
    ]);
    expect(w.vm.getMintDisplayName("https://d.example")).toBe("Dee");
    expect(w.vm.getMintIconUrl("https://d.example")).toBe("https://img/d.png");
    expect(w.vm.getMintDisplayName("https://c.example")).toBe("c.example");
    expect(w.vm.getMintIconUrl("https://c.example")).toBeNull();
    expect(w.vm.isFetchingMintInfo("https://d.example")).toBe(false);
    expect(w.vm.formatDate(1_700_000_000)).toMatch(/2023/);
    expect(w.vm.anySelected).toBe(false);
    await w.vm.addSelectedMints(); // none selected
    s.selectAllMints();
    expect(w.vm.allSelected).toBe(true);
    s.addSelectedMintsToWallet = vi.fn(async () => undefined) as any;
    await w.vm.addSelectedMints();
    expect(s.addSelectedMintsToWallet).toHaveBeenCalled();
    expect(w.vm.anySelected).toBe(false);
    s.selectAllMints();
    s.addSelectedMintsToWallet = vi.fn(async () => {
      throw new Error("x");
    }) as any;
    await w.vm.addSelectedMints();
    expect(notes.notifyError).toHaveBeenCalled();
    s.searchMintsOnNostr = vi.fn(async () => {
      throw new Error("relay");
    }) as any;
    await w.vm.searchForMints();
    expect(notes.notifyError).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it("searches and adds every found mine by itself in auto mode", async () => {
    const s = useNostrMintBackupStore();
    const mints = useMintsStore();
    mints.addMint = vi.fn(async ({ url }: any) => {
      if (url.includes("x.")) throw new Error("no");
      return { url } as any;
    }) as any;
    s.searchMintsOnNostr = vi.fn(async () => {
      s.discoveredMints = [
        { url: "https://e.example", timestamp: 1, selected: false },
        { url: "https://x.example", timestamp: 1, selected: false },
      ];
      return s.discoveredMints;
    }) as any;
    await mountIt({ isMnemonicValid: true, autoAdd: true });
    await settle(10);
    expect(s.searchMintsOnNostr).toHaveBeenCalledWith(SEED);
    expect(mints.addMint).toHaveBeenCalledWith(
      { url: "https://e.example" },
      false
    );
    wrapper!.unmount();
    wrapper = null;
    expect(s.discoveredMints).toEqual([]);
  });
});
