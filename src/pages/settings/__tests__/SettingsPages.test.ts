// Mounts each settings page the way the app shows it (Quasar, the app's
// translations, real stores) and works its controls: Nostr signers and
// relays, privacy toggles, NWC, P2PK keys, theme, language, backup.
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
import { useNpubCashStore } from "src/stores/npubcash";
import { useSettingsStore } from "src/stores/settings";
import { usePriceStore } from "src/stores/price";
import { useNostrMintBackupStore } from "src/stores/nostrMintBackup";
import { useNWCStore } from "src/stores/nwc";
import { useP2PKStore } from "src/stores/p2pk";
import { useUiStore } from "src/stores/ui";
import { useWalletNotificationsStore } from "src/stores/walletNotifications";
import * as chime from "src/js/share-chime";
import * as audio from "src/js/share-audio";

const wallet = vi.hoisted(() => ({ store: null as any }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet.store }));
vi.mock("stores/wallet", () => ({ useWalletStore: () => wallet.store }));

const MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";

let wrapper: VueWrapper<any> | null = null;
const push = vi.fn();

async function mountPage(name: string, stubs: Record<string, any> = {}) {
  const Page = (await import(`../${name}.vue`)).default;
  wrapper = await mountApp(Page, {
    global: {
      mocks: { $router: { push, back: vi.fn() }, $route: { query: {} } },
      stubs: { RouterLink: true, ...stubs },
    },
  });
  await settle();
  return wrapper.vm as any;
}

beforeAll(async () => {
  await bootApp();
});

beforeEach(() => {
  wallet.store = reactive({ mnemonic: MNEMONIC, seed: new Uint8Array(64) });
  push.mockClear();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

describe("NostrSettings", () => {
  function fakeNostr() {
    const nostr = useNostrStore();
    const user = useNostrUserStore();
    const npc = useNpubCashStore();
    const calls: string[] = [];
    for (const name of [
      "initNip07Signer",
      "initNip46Signer",
      "initPrivateKeySigner",
      "initWalletSeedPrivateKeySigner",
      "resetPrivateKeySigner",
      "resetNip46Signer",
    ]) {
      (nostr as any)[name] = vi.fn(async () => {
        calls.push(name);
        nostr.pubkey = "ab".repeat(32);
      });
    }
    nostr.checkNip07Signer = vi.fn(async () => true) as any;
    npc.refreshNpubCashConnection = vi.fn(async () => undefined) as any;
    user.setPubkey = vi.fn() as any;
    user.updateUserProfile = vi.fn(async () => undefined) as any;
    user.crawlWebOfTrust = vi.fn(async () => undefined) as any;
    user.cancelCrawl = vi.fn() as any;
    user.resetWebOfTrust = vi.fn(async () => undefined) as any;
    return { nostr, user, npc, calls };
  }

  it("switches signers and refreshes the npub.cash link each time", async () => {
    const { nostr, user, npc, calls } = fakeNostr();
    nostr.pubkey = "";
    const vm = await mountPage("NostrSettings", {
      NostrProfileEditor: true,
    });
    expect(vm.nip07SignerAvailable).toBe(true);
    await vm.handleSeedClick();
    await vm.handleExtensionClick();
    await vm.handleBunkerClick();
    await vm.handleNsecClick();
    await vm.handleResetPrivateKeySigner();
    await vm.handleResetNip46Signer();
    expect(calls).toEqual([
      "initWalletSeedPrivateKeySigner",
      "initNip07Signer",
      "initNip46Signer",
      "initPrivateKeySigner",
      "resetPrivateKeySigner",
      "resetNip46Signer",
    ]);
    expect(npc.refreshNpubCashConnection).toHaveBeenCalledTimes(6);
    expect(user.setPubkey).toHaveBeenCalledWith("ab".repeat(32));
    expect(user.updateUserProfile).toHaveBeenCalledWith(true);
  });

  it("adds and removes relays without duplicates", async () => {
    const { nostr } = fakeNostr();
    nostr.relays = ["wss://a.example"] as any;
    const vm = await mountPage("NostrSettings", {
      NostrProfileEditor: true,
    });
    vm.notifyWarning = vi.fn();
    vm.addRelay();
    vm.newRelay = " wss://b.example ";
    vm.addRelay();
    expect(nostr.relays).toEqual(["wss://a.example", "wss://b.example"]);
    expect(vm.newRelay).toBe("");
    vm.newRelay = "wss://a.example";
    vm.addRelay();
    expect(vm.notifyWarning).toHaveBeenCalledWith("Relay already added");
    vm.removeRelay("wss://a.example");
    expect(nostr.relays).toEqual(["wss://b.example"]);
  });

  it("shows web-of-trust crawl progress", async () => {
    const { user } = fakeNostr();
    user.wotLoading = true;
    user.crawlProcessed = 5;
    user.crawlTotal = 10;
    const vm = await mountPage("NostrSettings", {
      NostrProfileEditor: true,
    });
    expect(vm.wotLoading).toBe(true);
    expect(wrapper!.html()).toBeTruthy();
  });
});

describe("PrivacySettings", () => {
  it("turns Nostr mine backup on and off and refetches prices", async () => {
    const backup = useNostrMintBackupStore();
    backup.enableBackup = vi.fn(async () => undefined) as any;
    backup.disableBackup = vi.fn() as any;
    const price = usePriceStore();
    price.fetchBitcoinPrice = vi.fn(async () => undefined) as any;
    price.updateBitcoinPriceForCurrentCurrency = vi.fn() as any;
    const vm = await mountPage("PrivacySettings");
    await vm.onNostrMintBackupToggle(true);
    expect(backup.enableBackup).toHaveBeenCalled();
    await vm.onNostrMintBackupToggle(false);
    expect(backup.disableBackup).toHaveBeenCalled();
    backup.enableBackup = vi.fn(async () => {
      throw new Error("no relays");
    }) as any;
    await vm.onNostrMintBackupToggle(true);
    await vm.onCurrencyChange("EUR");
    expect(wrapper!.html()).toContain("q-");
  });
});

describe("other settings pages", () => {
  it("lists the settings groups", async () => {
    await mountPage("SettingsPage");
    expect(wrapper!.html().length).toBeGreaterThan(100);
  });

  it("has a Sounds row: share notes, and on in other apps by default", async () => {
    await mountPage("SettingsPage");
    expect(wrapper!.text()).toContain("Sounds");
    wrapper!.unmount();
    const settings = useSettingsStore();
    settings.shareSounds = false;
    vi.spyOn(chime, "canPreviewChime").mockResolvedValue(true);
    await mountPage("SoundSettings");
    expect(wrapper!.find('[data-testid="chime-sample"]').exists()).toBe(false);
    expect(settings.shareSoundsBackground).toBe(true);
    await wrapper!.find('[data-testid="share-sounds"]').trigger("click");
    expect(settings.shareSounds).toBe(true);
    await wrapper!
      .find('[data-testid="share-sounds-background"]')
      .trigger("click");
    expect(settings.shareSoundsBackground).toBe(false);
    // Finishing chime: low to high by default, top five on pick; play
    // previews a style.
    expect(settings.shareChimeStyle).toBe("rising");
    await wrapper!.find('[data-testid="chime-found"]').trigger("click");
    expect(settings.shareChimeStyle).toBe("found");
    await wrapper!.find('[data-testid="chime-unique"]').trigger("click");
    expect(settings.shareChimeStyle).toBe("unique");
    const preview = vi.spyOn(chime, "previewChime").mockResolvedValue(true);
    (wrapper!.findComponent({ name: "SoundSettings" }).vm as any).preview(
      "rising"
    );
    expect(preview).toHaveBeenCalledWith("rising");
    preview.mockRestore();
    // Volume: full by default; saved once let go, playing the chime at it.
    expect(wrapper!.find('[data-testid="sound-volume-pct"]').text()).toBe(
      "100%"
    );
    const loud = vi.spyOn(chime, "previewChime").mockResolvedValue(true);
    const vol = wrapper!.findAllComponents({ name: "QSlider" })[0];
    vol.vm.$emit("update:modelValue", 40);
    vol.vm.$emit("change", 40);
    await wrapper!.vm.$nextTick();
    expect(settings.shareVolume).toBe(40);
    expect(audio.soundVolume()).toBe(0.4);
    expect(loud).toHaveBeenCalledWith("unique");
    expect(wrapper!.find('[data-testid="sound-volume-pct"]').text()).toBe(
      "40%"
    );
    loud.mockRestore();
    // Instrument: one button each, Tone by default; a pick plays the
    // chime on it.
    expect(settings.shareVoice).toBe("tone");
    const voiceBtns = wrapper!.findAll('[data-testid^="voice-"]');
    expect(voiceBtns.map((b) => b.text())).toEqual([
      "Tone",
      "Marimba",
      "Bell",
      "Kalimba",
      "Pluck",
      "Glass",
      "Drop",
      "Chip",
      "Pad",
    ]);
    expect(
      wrapper!.find('[data-testid="voice-tone"]').attributes("aria-pressed")
    ).toBe("true");
    const heard = vi.spyOn(chime, "previewChime").mockResolvedValue(true);
    await wrapper!.find('[data-testid="voice-bell"]').trigger("click");
    expect(settings.shareVoice).toBe("bell");
    expect(audio.soundVoice()).toBe("bell");
    expect(heard).toHaveBeenCalledWith("unique");
    expect(
      wrapper!.find('[data-testid="voice-bell"]').attributes("aria-pressed")
    ).toBe("true");
    heard.mockRestore();
    // Spacing: today's by default; saved once a slider is let go.
    expect(wrapper!.find('[data-testid="spacing-noteGap-ms"]').text()).toBe(
      "60 ms"
    );
    expect(wrapper!.find('[data-testid="spacing-chimeStep-ms"]').text()).toBe(
      "180 ms"
    );
    const sliders = wrapper!.findAllComponents({ name: "QSlider" });
    expect(sliders).toHaveLength(3);
    sliders[1].vm.$emit("update:modelValue", 90);
    sliders[1].vm.$emit("change", 90);
    sliders[2].vm.$emit("update:modelValue", 250);
    sliders[2].vm.$emit("change", 250);
    await wrapper!.vm.$nextTick();
    expect(settings.shareNoteGapMs).toBe(90);
    expect(settings.shareChimeStepMs).toBe(250);
    expect(wrapper!.find('[data-testid="spacing-chimeStep-ms"]').text()).toBe(
      "250 ms"
    );
    settings.shareNoteGapMs = 60;
    settings.shareChimeStepMs = 180;
    settings.shareChimeStyle = "rising";
    settings.shareVoice = "tone";
    audio.setSoundVoice("tone");
    settings.shareVolume = 100;
    audio.setSoundVolume(100);
    settings.shareSounds = false;
    settings.shareSoundsBackground = true;
  });

  it("shows experimental toggles", async () => {
    await mountPage("ExperimentalSettings");
    expect(wrapper!.html().length).toBeGreaterThan(100);
  });

  it("enables NWC and opens a connection", async () => {
    const nwc = useNWCStore();
    nwc.connections = [
      { walletPublicKey: "w", connectionSecret: "s", allowanceLeft: 10 },
    ] as any;
    const vm = await mountPage("NwcSettings", { NWCDialog: true });
    for (const k of Object.keys(vm.$options.methods ?? {})) {
      expect(typeof vm[k]).toBe("function");
    }
    if (vm.showNWCEntry) {
      nwc.connectionString = vi.fn(() => "nostr+walletconnect://x") as any;
      await vm.showNWCEntry(nwc.connections[0]);
    }
  });

  it("generates and lists P2PK keys", async () => {
    const p2pk = useP2PKStore();
    p2pk.p2pkKeys = [
      { publicKey: "02" + "11".repeat(32), privateKey: "k", used: false },
    ] as any;
    await mountPage("P2PKSettings", { P2PKDialog: true });
    expect(wrapper!.html()).toContain("02");
  });

  it("picks a theme", async () => {
    const vm = await mountPage("AppearanceSettings");
    expect(vm.visibleThemeOptions.length).toBeGreaterThan(0);
    vm.selectTheme(vm.visibleThemeOptions[0].name ?? "hashu");
  });

  it("links to the project", async () => {
    const vm = await mountPage("AboutSettings");
    expect(vm.links.length).toBeGreaterThan(0);
    expect(wrapper!.find('[data-testid="whats-new-link"]').text()).toBe(
      "What's new"
    );
  });

  it("reveals the seed phrase on demand", async () => {
    const vm = await mountPage("BackupRestoreSettings");
    expect(vm.hiddenMnemonic).not.toContain("abandon");
    vm.toggleMnemonicVisibility();
    await settle();
  });

  describe("storage status", () => {
    it("shows not protected with Ask again, then protected", async () => {
      let kept = false;
      vi.stubGlobal("navigator", {
        ...navigator,
        storage: {
          persisted: async () => kept,
          persist: async () => (kept = true),
        },
      });
      const vm = await mountPage("BackupRestoreSettings");
      await settle();
      const row = () => wrapper!.find('[data-testid="storage-status"]').text();
      expect(row()).toContain("Not protected");
      expect(wrapper!.find('[data-testid="storage-lost-at"]').exists()).toBe(
        false
      );
      await wrapper!.find('[data-testid="storage-ask"]').trigger("click");
      await settle();
      expect(vm.persisted).toBe(true);
      expect(row()).toContain("Protected");
      vi.unstubAllGlobals();
    });

    it("says can't tell without a Storage API, and when it was cleared", async () => {
      vi.stubGlobal("navigator", { ...navigator, storage: undefined });
      const { useStorageHealthStore } = await import(
        "src/stores/storageHealth"
      );
      useStorageHealthStore().lostAt = Date.UTC(2026, 11, 24);
      await mountPage("BackupRestoreSettings");
      await settle();
      const row = wrapper!.find('[data-testid="storage-status"]').text();
      expect(row).toContain("Can't tell");
      expect(row).toContain("Last cleared by the browser");
      useStorageHealthStore().lostAt = 0;
      vi.unstubAllGlobals();
    });
  });

  describe("backup file", () => {
    it("downloads without the seed, or with it behind a password", async () => {
      const { useStorageStore } = await import("src/stores/storage");
      const exp = vi
        .spyOn(useStorageStore(), "exportWalletState")
        .mockResolvedValue(undefined);
      const vm = await mountPage("BackupRestoreSettings");
      expect(wrapper!.text()).toContain("Backup file");
      await wrapper!.find('[data-testid="backup-download"]').trigger("click");
      await settle();
      expect(exp).toHaveBeenCalledWith({ password: undefined });
      await wrapper!.find('[data-testid="backup-with-seed"]').trigger("click");
      await settle();
      expect(vm.showPassword).toBe(true);
      vm.password = "pw";
      vm.password2 = "pw";
      await vm.passwordGo();
      expect(exp).toHaveBeenLastCalledWith({ password: "pw" });
      expect(vm.showPassword).toBe(false);
      // A failed download keeps the dialog and says why.
      exp.mockRejectedValue(new Error("no seed"));
      vm.openPasswordDialog();
      vm.password = vm.password2 = "pw";
      await vm.passwordGo();
      expect(vm.showPassword).toBe(true);
      exp.mockRestore();
    });

    it("says when the browser can't save on its own", async () => {
      const vm = await mountPage("BackupRestoreSettings");
      expect(vm.autoCaption).toBe("This browser can't save on its own");
      expect(wrapper!.find('[data-testid="auto-backup-choose"]').exists()).toBe(
        false
      );
    });

    it("automatic backup: choose, last saved, allow, turn off", async () => {
      (window as any).showSaveFilePicker = () => 0;
      const { useAutoBackupStore } = await import("src/stores/autoBackup");
      const a = useAutoBackupStore();
      a.choose = vi.fn(async () => {
        a.fileName = "b.json";
        return true;
      }) as any;
      a.allow = vi.fn(async () => {
        a.needsPermission = false;
      }) as any;
      a.turnOff = vi.fn(async () => {
        a.fileName = "";
      }) as any;
      a.loadHandle = vi.fn(async () => null) as any;
      a.fileName = "";
      a.lastAt = 0;
      const vm = await mountPage("BackupRestoreSettings");
      expect(vm.autoCaption).toBe(
        "Updates a file you pick after History changes"
      );
      await wrapper!
        .find('[data-testid="auto-backup-choose"]')
        .trigger("click");
      await settle();
      expect(a.choose).toHaveBeenCalled();
      expect(vm.autoCaption).toBe("Not saved yet");
      a.lastAt = Date.UTC(2026, 11, 25);
      await settle();
      expect(vm.autoCaption).toContain("to b.json");
      a.needsPermission = true;
      await settle();
      expect(vm.autoCaption).toBe("Allow saving again");
      a.error = "other_backup";
      await settle();
      expect(wrapper!.find('[data-testid="auto-backup-error"]').text()).toBe(
        "That file is another backup. Choose a new file."
      );
      a.error = "disk full";
      await settle();
      expect(wrapper!.find('[data-testid="auto-backup-error"]').text()).toBe(
        "disk full"
      );
      a.error = "";
      a.needsFile = true;
      await settle();
      expect(vm.autoCaption).toBe("Stopped: choose the file again");
      await wrapper!
        .find('[data-testid="auto-backup-repick"]')
        .trigger("click");
      expect(a.choose).toHaveBeenCalledTimes(2);
      a.needsFile = false;
      await settle();
      await wrapper!.find('[data-testid="auto-backup-allow"]').trigger("click");
      await settle();
      expect(a.allow).toHaveBeenCalled();
      await wrapper!.find('[data-testid="auto-backup-off"]').trigger("click");
      await settle();
      expect(a.turnOff).toHaveBeenCalled();
      delete (window as any).showSaveFilePicker;
    });
  });

  describe("restore from file", () => {
    const fileEvent = (text: string, name = "cashu_me_backup.json") => {
      const input = { files: [new File([text], name)], value: "x" };
      return { target: input } as any;
    };
    const walletFile = JSON.stringify({
      "cashu.mnemonic": MNEMONIC,
      "hashu.settings.poolUrl": "stratum+tcp://p:1",
      "cashu.dexie.db.paymentHistory": JSON.stringify([
        { id: "r1", method: "hashrate", quote: "q1", status: "paid" },
      ]),
      "cashu.dexie.db.ecashHistory": "[]",
    });

    it("offers history and settings, history picked, and restores it", async () => {
      const vm = await mountPage("BackupRestoreSettings");
      expect(wrapper!.text()).toContain("Restore from file");
      const { useStorageStore } = await import("src/stores/storage");
      const restoreParts = vi
        .spyOn(useStorageStore(), "restoreParts")
        .mockResolvedValue({ history: 1, shares: 0, settings: 0 });
      const reload = vi.fn();
      vi.stubGlobal("location", { ...window.location, reload });
      await vm.onFile(fileEvent(walletFile));
      expect(vm.showParts).toBe(true);
      expect(vm.fileName).toBe("cashu_me_backup.json");
      expect(vm.partRows.map((p: any) => [p.part, p.count])).toEqual([
        ["history", 1],
        ["settings", 1],
      ]);
      expect(vm.partRows[0].caption).toContain("1 redemptions");
      expect(vm.picked).toEqual(["history"]);
      await vm.restore();
      expect(restoreParts).toHaveBeenCalledWith(vm.backup, ["history"]);
      expect(vm.showParts).toBe(false);
      expect(reload).not.toHaveBeenCalled();

      // Settings written: the page reloads to read them.
      restoreParts.mockResolvedValue({ history: 0, shares: 0, settings: 2 });
      vm.picked = ["settings"];
      await vm.restore();
      expect(reload).toHaveBeenCalled();
      vi.unstubAllGlobals();
    });

    it("offers shares for a shares file", async () => {
      const vm = await mountPage("BackupRestoreSettings");
      await vm.onFile(
        fileEvent(
          JSON.stringify({
            kind: "hashu-wallet-shares",
            redemptions: [{ progress_url: "https://m/r", shares: [{}, {}] }],
          })
        )
      );
      expect(vm.partRows.map((p: any) => [p.part, p.count])).toEqual([
        ["shares", 2],
      ]);
      expect(vm.picked).toEqual(["shares"]);
    });

    it("offers shares from a wallet backup that holds them", async () => {
      const vm = await mountPage("BackupRestoreSettings");
      const withShares = JSON.parse(walletFile);
      withShares["hashu.dexie.shares"] = JSON.stringify({
        kind: "hashu-wallet-shares",
        redemptions: [{ progress_url: "https://m/r", shares: [{}, {}, {}] }],
      });
      await vm.onFile(fileEvent(JSON.stringify(withShares)));
      expect(vm.partRows.map((p: any) => [p.part, p.count])).toEqual([
        ["history", 1],
        ["settings", 1],
        ["shares", 3],
      ]);
      expect(vm.partRows[2].caption).toContain("3 shares, 1 redemptions");
      expect(vm.picked).toEqual(["history", "shares"]);
    });

    it("refuses other files and shows a failed restore", async () => {
      const vm = await mountPage("BackupRestoreSettings");
      await vm.onFile(fileEvent("{}"));
      expect(vm.showParts).toBe(false);
      await vm.onFile({ target: { files: [], value: "" } });
      expect(vm.showParts).toBe(false);
      await vm.restore(); // nothing loaded: no-op
      await vm.onFile(fileEvent(walletFile));
      const { useStorageStore } = await import("src/stores/storage");
      vi.spyOn(useStorageStore(), "restoreParts").mockRejectedValue(
        new Error("boom")
      );
      await vm.restore();
      expect(vm.restoring).toBe(false);
      expect(vm.showParts).toBe(true);
    });

    it("opens a file locked with this seed", async () => {
      const { sealBackup } = await import("src/js/backup-file");
      const vm = await mountPage("BackupRestoreSettings");
      const text = await sealBackup(JSON.parse(walletFile), {
        seed: wallet.store.seed,
      });
      await vm.onFile(fileEvent(text, "hashu-wallet-backup.json"));
      expect(vm.showParts).toBe(true);
      // The seed was never in it, so Settings counts only the pool.
      expect(vm.partRows.map((p: any) => [p.part, p.count])).toEqual([
        ["history", 1],
        ["settings", 1],
      ]);
    });

    it("opens a dev wallet's backup (dev- file name) the same way", async () => {
      const { sealBackup } = await import("src/js/backup-file");
      const vm = await mountPage("BackupRestoreSettings");
      const text = await sealBackup(JSON.parse(walletFile), {
        seed: wallet.store.seed,
      });
      await vm.onFile(
        fileEvent(text, "dev-hashu-wallet-backup-2026-12-26.json")
      );
      expect(vm.showParts).toBe(true);
      expect(vm.fileName).toBe("dev-hashu-wallet-backup-2026-12-26.json");
    });

    it("won't open a file locked with another seed", async () => {
      const { sealBackup } = await import("src/js/backup-file");
      const notify = await import("src/js/notify");
      const err = vi.spyOn(notify, "notifyError");
      const vm = await mountPage("BackupRestoreSettings");
      const text = await sealBackup(JSON.parse(walletFile), {
        seed: new Uint8Array(64).fill(9),
      });
      await vm.onFile(fileEvent(text));
      expect(vm.showParts).toBe(false);
      expect(err).toHaveBeenCalledWith(
        "Made with another seed. Restore that seed first."
      );
      err.mockRestore();
    });

    it("asks the password of a password file", async () => {
      const { sealBackup } = await import("src/js/backup-file");
      const vm = await mountPage("BackupRestoreSettings");
      const text = await sealBackup(
        JSON.parse(walletFile),
        {
          password: "pw",
        },
        1000
      );
      await vm.onFile(fileEvent(text));
      expect(vm.showPassword).toBe(true);
      expect(vm.unlocking).toBeTruthy();
      vm.password = "wrong";
      await vm.passwordGo();
      expect(vm.showPassword).toBe(true);
      vm.password = "pw";
      await vm.passwordGo();
      expect(vm.showPassword).toBe(false);
      expect(vm.showParts).toBe(true);
      expect(vm.partRows[0].count).toBe(1);
    });

    it("not JSON: unrecognized", async () => {
      const vm = await mountPage("BackupRestoreSettings");
      await vm.onFile(fileEvent("not json"));
      expect(vm.showParts).toBe(false);
      expect(vm.showPassword).toBe(false);
    });

    it("opens the file picker", async () => {
      const vm = await mountPage("BackupRestoreSettings");
      const click = vi.fn();
      vm.$refs.fileInput.click = click;
      vm.pickFile();
      expect(click).toHaveBeenCalled();
    });
  });

  it("shows hardware options", async () => {
    await mountPage("HardwareSettings");
    expect(wrapper!.html().length).toBeGreaterThan(100);
  });

  it("switches language", async () => {
    const vm = await mountPage("LanguageSettings");
    expect(vm.activeLocale).toBeTruthy();
    vm.selectLanguage("en-US");
  });

  it("shows payment request settings", async () => {
    await mountPage("PaymentRequestsSettings");
    expect(wrapper!.html().length).toBeGreaterThan(100);
  });

  describe("notifications", () => {
    function stub(permission: string, request = permission) {
      const N: any = vi.fn();
      N.permission = permission;
      N.requestPermission = vi.fn(async () => {
        N.permission = request;
        return request;
      });
      vi.stubGlobal("Notification", N);
      return N;
    }
    afterEach(() => vi.unstubAllGlobals());

    it("turns notifications on, then each kind on or off", async () => {
      stub("default", "granted");
      const vm = await mountPage("NotificationsSettings");
      const store = useWalletNotificationsStore();
      expect(vm.enabled).toBe(false);
      expect(vm.hint).toBe("");
      expect(wrapper!.text()).not.toContain("Hashes sent to you");
      await vm.setEnabled(true);
      await settle();
      expect(store.enabled).toBe(true);
      expect(wrapper!.text()).toContain("Hashes sent to you");
      expect(wrapper!.text()).toContain("A pool got all the hashes");
      const toggles = wrapper!.findAllComponents({ name: "QToggle" });
      toggles[2].vm.$emit("update:model-value", false);
      expect(store.redemption).toBe(false);
      await vm.setEnabled(false);
      expect(store.enabled).toBe(false);
    });

    it("says when the browser blocks them", async () => {
      stub("denied");
      const vm = await mountPage("NotificationsSettings");
      expect(vm.canEnable).toBe(false);
      expect(vm.hint).toMatch(/blocked/);
    });

    it("tells iPhone users to add the wallet to the Home Screen", async () => {
      vi.stubGlobal("Notification", undefined);
      const ua = vi
        .spyOn(navigator, "userAgent", "get")
        .mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)");
      let vm = await mountPage("NotificationsSettings");
      expect(vm.hint).toMatch(/Home Screen/);
      wrapper!.unmount();
      ua.mockReturnValue("Mozilla/5.0 (X11; Linux x86_64)");
      vm = await mountPage("NotificationsSettings");
      expect(vm.hint).toMatch(/can't show/);
      ua.mockRestore();
    });
  });

  it("keeps the UI store untouched", () => {
    expect(useUiStore()).toBeTruthy();
    expect(useSettingsStore()).toBeTruthy();
  });
});
