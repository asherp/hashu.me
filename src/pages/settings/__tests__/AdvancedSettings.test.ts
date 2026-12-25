import { createPinia } from "pinia";
import { mount } from "@vue/test-utils";
import { beforeAll, describe, expect, it, vi } from "vitest";

const storeMocks = vi.hoisted(() => ({
  clearNostrDatabases: vi.fn(),
  clearMintDatabases: vi.fn(),
}));

vi.mock("quasar", async (importOriginal) => ({
  ...(await importOriginal<typeof import("quasar")>()),
  Ripple: {},
}));

vi.mock("src/stores/nostrUser", () => ({
  useNostrUserStore: () => ({
    clearAllDatabases: storeMocks.clearNostrDatabases,
  }),
}));

vi.mock("src/stores/mintRecommendations", () => ({
  useMintRecommendationsStore: () => ({
    clearAllDatabases: storeMocks.clearMintDatabases,
  }),
}));

let AdvancedSettings: any;

beforeAll(async () => {
  (globalThis as any).windowMixin = {};
  AdvancedSettings = (await import("../AdvancedSettings.vue")).default;
});

describe("AdvancedSettings", () => {
  it.each(["new_seed", "import_wallet", "reset_wallet"])(
    "keeps the %s confirmation controls enabled",
    async (setting) => {
      const wrapper = mount(AdvancedSettings, {
        global: {
          plugins: [createPinia()],
          config: {
            warnHandler: () => undefined,
          },
          mocks: {
            $t: (key: string) => key,
          },
          stubs: {
            SettingsPageShell: { template: "<div><slot /></div>" },
            SettingsSection: { template: "<div><slot /></div>" },
            QItem: {
              props: { disable: Boolean },
              emits: ["click"],
              template:
                '<div class="q-item" :class="{ disabled: disable }" @click="$emit(\'click\', $event)"><slot /></div>',
            },
            QItemSection: { template: "<div><slot /></div>" },
            QItemLabel: { template: "<div><slot /></div>" },
            QBtn: { template: "<button><slot /></button>" },
          },
        },
      });

      const row = wrapper
        .findAll(".q-item")
        .find((item) =>
          item.text().includes(`Settings.advanced.developer.${setting}.button`)
        );

      expect(row).toBeDefined();
      await row!.trigger("click");

      expect(row!.classes()).not.toContain("disabled");
      expect(
        row!.findAll("button").every((button) => !button.attributes("disabled"))
      ).toBe(true);
    }
  );

  it("waits for wallet databases to clear before clearing local storage", async () => {
    let resolveDexieClear!: () => void;
    let resolveNostrClear!: () => void;
    const deleteAllTables = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveDexieClear = resolve;
        })
    );
    storeMocks.clearNostrDatabases.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveNostrClear = resolve;
        })
    );
    storeMocks.clearMintDatabases.mockResolvedValue(undefined);
    const clearLocalStorage = vi.spyOn(localStorage, "clear");

    const nukePromise = AdvancedSettings.methods.nukeWallet.call({
      exportWalletState: vi.fn().mockResolvedValue(undefined),
      deleteAllTables,
    });

    await vi.waitFor(() => expect(deleteAllTables).toHaveBeenCalledOnce());
    expect(storeMocks.clearNostrDatabases).not.toHaveBeenCalled();
    expect(clearLocalStorage).not.toHaveBeenCalled();

    resolveDexieClear();
    await vi.waitFor(() =>
      expect(storeMocks.clearNostrDatabases).toHaveBeenCalledOnce()
    );
    expect(clearLocalStorage).not.toHaveBeenCalled();

    resolveNostrClear();
    await nukePromise;

    expect(storeMocks.clearMintDatabases).toHaveBeenCalledOnce();
    expect(clearLocalStorage).toHaveBeenCalledOnce();
  });
});

describe("AdvancedSettings wallet export", () => {
  it("asks a password, then exports the whole wallet behind it", () => {
    let ok: ((v: string) => unknown) | null = null;
    const exportWalletState = vi.fn();
    AdvancedSettings.methods.exportWithPassword.call({
      exportWalletState,
      $t: (k: string) => k,
      $q: { dialog: () => ({ onOk: (f: any) => (ok = f) }) },
    });
    ok!("pw");
    expect(exportWalletState).toHaveBeenCalledWith({ password: "pw" });
  });

  it("hands any file to the import", async () => {
    const restoreFromBackup = vi.fn();
    AdvancedSettings.methods.readBackupFile.call(
      { restoreFromBackup, notifyError: vi.fn() },
      new File(['{"cashu.mints":"[]"}'], "b.json")
    );
    await vi.waitFor(() =>
      expect(restoreFromBackup).toHaveBeenCalledWith({ "cashu.mints": "[]" })
    );
  });
});

describe("AdvancedSettings backup before delete", () => {
  const ctx = (exportWalletState: any) => {
    const c: any = {
      showNukeBackup: false,
      nukePassword: "x",
      nuking: false,
      exportWalletState,
      nukeWallet: vi.fn(async () => undefined),
      notifyError: vi.fn(),
    };
    for (const m of [
      "askBackupFirst",
      "backupAndDelete",
      "deleteWithoutBackup",
    ])
      c[m] = AdvancedSettings.methods[m].bind(c);
    return c;
  };

  it("asks first, with an empty password", () => {
    const c = ctx(vi.fn());
    c.askBackupFirst();
    expect(c.showNukeBackup).toBe(true);
    expect(c.nukePassword).toBe("");
  });

  it("with a password: locked file, then delete", async () => {
    const c = ctx(vi.fn(async () => undefined));
    c.nukePassword = "pw";
    await c.backupAndDelete();
    expect(c.exportWalletState).toHaveBeenCalledWith({ password: "pw" });
    expect(c.nukeWallet).toHaveBeenCalled();
  });

  it("without one: plain file, then delete", async () => {
    const c = ctx(vi.fn(async () => undefined));
    c.nukePassword = "";
    await c.backupAndDelete();
    expect(c.exportWalletState).toHaveBeenCalledWith({ plain: true });
    expect(c.nukeWallet).toHaveBeenCalled();
  });

  it("a failed backup deletes nothing", async () => {
    const c = ctx(vi.fn(async () => Promise.reject(new Error("no space"))));
    await c.backupAndDelete();
    expect(c.notifyError).toHaveBeenCalledWith("no space");
    expect(c.nukeWallet).not.toHaveBeenCalled();
    expect(c.nuking).toBe(false);
  });

  it("can delete without a backup", async () => {
    const c = ctx(vi.fn());
    c.showNukeBackup = true;
    await c.deleteWithoutBackup();
    expect(c.exportWalletState).not.toHaveBeenCalled();
    expect(c.nukeWallet).toHaveBeenCalled();
    expect(c.showNukeBackup).toBe(false);
  });
});
