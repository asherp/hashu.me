<template>
  <SettingsPageShell
    :title="$t('Settings.menu.backup.title')"
    :caption="$t('Settings.menu.backup.caption')"
  >
    <!-- seed phrase -->
    <SettingsSection
      :title="$t('Settings.backup_restore.backup_seed.title')"
      :caption="$t('Settings.backup_restore.backup_seed.description')"
    >
      <q-item class="settings-control-item">
        <q-item-section>
          <q-input
            outlined
            readonly
            v-model="hiddenMnemonic"
            :label="$t('Settings.backup_restore.backup_seed.seed_phrase_label')"
            autogrow
          >
            <template v-slot:append>
              <q-btn
                flat
                dense
                round
                icon="visibility"
                color="primary"
                data-testid="reveal-seed"
                @click="toggleMnemonicVisibility"
              ></q-btn>
              <q-btn
                flat
                dense
                round
                icon="content_copy"
                color="primary"
                data-testid="copy-seed"
                @click="copyText(mnemonic)"
              ></q-btn>
            </template>
          </q-input>
        </q-item-section>
      </q-item>
    </SettingsSection>

    <!-- restore -->
    <SettingsSection
      :title="$t('Settings.backup_restore.restore_ecash.title')"
      :caption="$t('Settings.backup_restore.restore_ecash.description')"
    >
      <q-item>
        <q-item-section>
          <q-item-label>{{
            $t("Settings.backup_restore.restore_ecash.title")
          }}</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-btn
            class="q-px-md"
            color="primary"
            size="sm"
            rounded
            outline
            to="/restore"
            >{{ $t("Settings.backup_restore.restore_ecash.button") }}</q-btn
          >
        </q-item-section>
      </q-item>
    </SettingsSection>

    <!-- hashu.me: whether the browser keeps the wallet's storage -->
    <SettingsSection
      :title="$t('Settings.backup_restore.storage.title')"
      :caption="$t('Settings.backup_restore.storage.description')"
    >
      <q-item data-testid="storage-status">
        <q-item-section avatar>
          <q-icon
            :name="persisted ? 'verified_user' : 'warning'"
            :color="persisted ? 'positive' : 'warning'"
          />
        </q-item-section>
        <q-item-section>
          <q-item-label>{{ storageLabel }}</q-item-label>
          <q-item-label v-if="!persisted" caption>{{
            $t("Settings.backup_restore.storage.not_protected_caption")
          }}</q-item-label>
          <q-item-label v-if="lostAt" caption data-testid="storage-lost-at">{{
            $t("Settings.backup_restore.storage.lost_at", {
              when: new Date(lostAt).toLocaleString(),
            })
          }}</q-item-label>
        </q-item-section>
        <q-item-section v-if="!persisted" side>
          <q-btn
            class="q-px-md"
            color="primary"
            size="sm"
            rounded
            outline
            data-testid="storage-ask"
            @click="requestPersist"
            >{{ $t("Settings.backup_restore.storage.ask") }}</q-btn
          >
        </q-item-section>
      </q-item>
    </SettingsSection>

    <!-- hashu.me: encrypted backup files, by hand or automatic -->
    <SettingsSection
      :title="$t('Settings.backup_restore.backup_file.title')"
      :caption="$t('Settings.backup_restore.backup_file.description')"
    >
      <q-item>
        <q-item-section>
          <q-item-label>{{ bf("download") }}</q-item-label>
          <q-item-label caption>{{ bf("download_caption") }}</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-btn
            class="q-px-md"
            color="primary"
            size="sm"
            rounded
            outline
            data-testid="backup-download"
            @click="download()"
            >{{ bf("download") }}</q-btn
          >
        </q-item-section>
      </q-item>
      <q-item>
        <q-item-section>
          <q-item-label>{{ bf("with_seed") }}</q-item-label>
          <q-item-label caption>{{ bf("with_seed_caption") }}</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-btn
            class="q-px-md"
            color="primary"
            size="sm"
            rounded
            outline
            data-testid="backup-with-seed"
            @click="openPasswordDialog"
            >{{ bf("download") }}</q-btn
          >
        </q-item-section>
      </q-item>
      <q-item data-testid="auto-backup">
        <q-item-section>
          <q-item-label>{{ bf("auto") }}</q-item-label>
          <q-item-label caption data-testid="auto-backup-status">{{
            autoCaption
          }}</q-item-label>
          <q-item-label
            v-if="autoError"
            caption
            class="text-negative"
            data-testid="auto-backup-error"
            >{{
              autoError === "other_backup" ? bf("auto_other") : autoError
            }}</q-item-label
          >
        </q-item-section>
        <q-item-section v-if="autoSupported" side>
          <div class="row no-wrap q-gutter-xs">
            <q-btn
              v-if="autoOn && needsPermission"
              class="q-px-md"
              color="primary"
              size="sm"
              rounded
              outline
              data-testid="auto-backup-allow"
              @click="allowAuto"
              >{{ bf("allow") }}</q-btn
            >
            <q-btn
              v-if="autoOn && needsFile"
              class="q-px-md"
              color="primary"
              size="sm"
              rounded
              outline
              data-testid="auto-backup-repick"
              @click="chooseAuto"
              >{{ bf("choose") }}</q-btn
            >
            <q-btn
              v-if="autoOn"
              class="q-px-md"
              size="sm"
              rounded
              flat
              data-testid="auto-backup-off"
              @click="turnOffAuto"
              >{{ bf("off") }}</q-btn
            >
            <q-btn
              v-else
              class="q-px-md"
              color="primary"
              size="sm"
              rounded
              outline
              data-testid="auto-backup-choose"
              @click="chooseAuto"
              >{{ bf("choose") }}</q-btn
            >
          </div>
        </q-item-section>
      </q-item>
    </SettingsSection>

    <q-dialog v-model="showPassword">
      <q-card style="min-width: 300px; max-width: 420px">
        <q-card-section class="text-subtitle1">
          {{ unlocking ? fileName : bf("with_seed") }}
        </q-card-section>
        <q-card-section class="q-pt-none">
          <q-input
            v-model="password"
            type="password"
            outlined
            dense
            autofocus
            data-testid="backup-password"
            :label="bf('password')"
          />
          <q-input
            v-if="!unlocking"
            v-model="password2"
            type="password"
            outlined
            dense
            class="q-mt-sm"
            data-testid="backup-password2"
            :label="bf('confirm')"
            :error="!!password2 && password !== password2"
            :error-message="bf('mismatch')"
          />
        </q-card-section>
        <q-card-actions align="right">
          <q-btn
            flat
            v-close-popup
            :label="$t('global.actions.cancel.label')"
          />
          <q-btn
            flat
            color="primary"
            data-testid="backup-password-go"
            :disable="!password || (!unlocking && password !== password2)"
            :loading="working"
            :label="
              unlocking
                ? $t('Settings.backup_restore.restore_file.unlock')
                : bf('download')
            "
            @click="passwordGo"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>

    <!-- hashu.me: restore parts of a backup file -->
    <SettingsSection
      :title="$t('Settings.backup_restore.restore_file.title')"
      :caption="$t('Settings.backup_restore.restore_file.description')"
    >
      <q-item>
        <q-item-section>
          <q-item-label>{{
            $t("Settings.backup_restore.restore_file.title")
          }}</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-btn
            class="q-px-md"
            color="primary"
            size="sm"
            rounded
            outline
            data-testid="restore-file"
            @click="pickFile"
            >{{ $t("Settings.backup_restore.restore_file.choose") }}</q-btn
          >
          <input
            ref="fileInput"
            type="file"
            accept=".json,application/json"
            style="display: none"
            data-testid="restore-file-input"
            @change="onFile"
          />
        </q-item-section>
      </q-item>
    </SettingsSection>

    <q-dialog v-model="showParts">
      <q-card style="min-width: 300px; max-width: 420px">
        <q-card-section class="text-subtitle1">
          {{ fileName }}
        </q-card-section>
        <q-card-section class="q-pt-none">
          <q-list>
            <q-item
              v-for="p in partRows"
              :key="p.part"
              tag="label"
              :disable="!p.count"
              :data-testid="`restore-part-${p.part}`"
            >
              <q-item-section avatar>
                <q-checkbox
                  v-model="picked"
                  :val="p.part"
                  :disable="!p.count"
                />
              </q-item-section>
              <q-item-section>
                <q-item-label>{{ p.label }}</q-item-label>
                <q-item-label caption>{{ p.caption }}</q-item-label>
              </q-item-section>
            </q-item>
          </q-list>
          <div class="text-caption text-grey-6 q-mt-sm">
            {{ $t("Settings.backup_restore.restore_file.no_vouchers") }}
          </div>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn
            flat
            v-close-popup
            :label="$t('global.actions.cancel.label')"
          />
          <q-btn
            flat
            color="primary"
            :disable="!picked.length || restoring"
            :loading="restoring"
            data-testid="restore-file-go"
            :label="$t('Settings.backup_restore.restore_file.restore')"
            @click="restore"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </SettingsPageShell>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapActions, mapState } from "pinia";
import { useWalletStore } from "src/stores/wallet";
import { useStorageStore } from "src/stores/storage";
import { useStorageHealthStore } from "src/stores/storageHealth";
import {
  parseBackupFile,
  summarize,
  type BackupPart,
  type BackupSummary,
  type ParsedBackup,
} from "src/js/backup-restore";
import { notifyError, notifySuccess } from "src/js/notify";
import {
  asBackupFile,
  BackupLockedError,
  openBackup,
  type BackupFile,
} from "src/js/backup-file";
import { useAutoBackupStore } from "src/stores/autoBackup";
import SettingsPageShell from "./SettingsPageShell.vue";
import SettingsSection from "./SettingsSection.vue";

export default defineComponent({
  name: "BackupRestoreSettings",
  mixins: [windowMixin],
  components: {
    SettingsPageShell,
    SettingsSection,
  },
  data: function () {
    return {
      hideMnemonic: true,
      showParts: false,
      fileName: "",
      backup: null as ParsedBackup | null,
      summary: null as BackupSummary | null,
      picked: [] as BackupPart[],
      restoring: false,
      showPassword: false,
      unlocking: null as BackupFile | null,
      password: "",
      password2: "",
      working: false,
    };
  },
  computed: {
    ...mapState(useWalletStore, ["mnemonic"]),
    ...mapState(useStorageHealthStore, ["persisted", "lostAt"]),
    ...mapState(useAutoBackupStore, {
      autoSupported: "supported",
      autoOn: "on",
      autoLastAt: "lastAt",
      autoFileName: "fileName",
      autoError: "error",
      needsPermission: "needsPermission",
      needsFile: "needsFile",
    }),
    autoCaption(): string {
      if (!this.autoSupported) return this.bf("auto_unsupported");
      if (!this.autoOn) return this.bf("auto_caption");
      if (this.needsFile) return this.bf("auto_lost");
      if (this.needsPermission) return this.bf("auto_permission");
      const at = Number(this.autoLastAt) || 0;
      if (!at) return this.bf("auto_never");
      return this.bf("auto_last", {
        when: new Date(at).toLocaleString(),
        name: this.autoFileName,
      });
    },
    storageLabel(): string {
      const k =
        this.persisted === true
          ? "protected"
          : this.persisted === false
          ? "not_protected"
          : "unknown";
      return this.$t(`Settings.backup_restore.storage.${k}`);
    },
    hiddenMnemonic() {
      if (this.hideMnemonic) {
        return this.mnemonic
          .split(" ")
          .map((w) => "*".repeat(6))
          .join(" ");
      } else {
        return this.mnemonic;
      }
    },
    partRows(): {
      part: BackupPart;
      label: string;
      caption: string;
      count: number;
    }[] {
      const s = this.summary;
      if (!s) return [];
      const t = (k: string, v: Record<string, number> = {}) =>
        this.$t(`Settings.backup_restore.restore_file.${k}`, v);
      if (s.kind === "shares") {
        return [
          {
            part: "shares",
            label: t("shares"),
            caption: t("shares_caption", {
              shares: s.shares,
              redemptions: s.redemptions,
            }),
            count: s.shares,
          },
        ];
      }
      const shares =
        s.shares > 0
          ? [
              {
                part: "shares" as BackupPart,
                label: t("shares"),
                caption: t("shares_caption", {
                  shares: s.shares,
                  redemptions: s.shareRedemptions,
                }),
                count: s.shares,
              },
            ]
          : [];
      return [
        {
          part: "history",
          label: t("history"),
          caption: t("history_caption", {
            redemptions: s.redemptions,
            other: s.payments + s.vouchers,
          }),
          count: s.redemptions + s.payments + s.vouchers,
        },
        {
          part: "settings",
          label: t("settings"),
          caption: t("settings_caption"),
          count: s.settings,
        },
        ...shares,
      ];
    },
  },
  mounted() {
    this.refreshPersisted();
    if (this.autoOn) useAutoBackupStore().loadHandle();
  },
  methods: {
    ...mapActions(useStorageHealthStore, [
      "refreshPersisted",
      "requestPersist",
    ]),
    bf(k: string, v: Record<string, unknown> = {}): string {
      return this.$t(`Settings.backup_restore.backup_file.${k}`, v);
    },
    async download(password?: string) {
      try {
        await useStorageStore().exportWalletState({ password });
        return true;
      } catch (err: any) {
        notifyError(String(err?.message ?? err));
        return false;
      }
    },
    openPasswordDialog() {
      this.unlocking = null;
      this.password = "";
      this.password2 = "";
      this.showPassword = true;
    },
    async passwordGo() {
      this.working = true;
      try {
        if (this.unlocking) {
          await this.openLocked(this.unlocking, this.password);
        } else if (await this.download(this.password)) {
          this.showPassword = false;
        }
      } finally {
        this.working = false;
      }
    },
    /** Opens an encrypted file, then offers its parts. */
    async openLocked(file: BackupFile, password?: string) {
      try {
        const data = await openBackup(
          file,
          password ? { password } : { seed: useWalletStore().seed }
        );
        this.showPassword = false;
        this.offerParts({ kind: "wallet", data });
      } catch (err: any) {
        const reason =
          err instanceof BackupLockedError ? err.reason : "unrecognized";
        notifyError(this.$t(`Settings.backup_restore.restore_file.${reason}`));
      }
    },
    async chooseAuto() {
      await useAutoBackupStore().choose();
    },
    async allowAuto() {
      await useAutoBackupStore().allow();
    },
    async turnOffAuto() {
      await useAutoBackupStore().turnOff();
    },
    toggleMnemonicVisibility: function () {
      this.hideMnemonic = !this.hideMnemonic;
    },
    pickFile() {
      (this.$refs.fileInput as HTMLInputElement).click();
    },
    async onFile(e: Event) {
      const input = e.target as HTMLInputElement;
      const file = input.files?.[0];
      input.value = "";
      if (!file) return;
      const text = await file.text();
      this.fileName = file.name;
      let locked: BackupFile | null = null;
      try {
        locked = asBackupFile(JSON.parse(text));
      } catch {
        // not JSON: parseBackupFile says so below
      }
      if (locked) {
        if (locked.lock === "password") {
          this.unlocking = locked;
          this.password = "";
          this.showPassword = true;
        } else {
          await this.openLocked(locked);
        }
        return;
      }
      const parsed = parseBackupFile(text);
      if (!parsed) {
        notifyError(
          this.$t("Settings.backup_restore.restore_file.unrecognized")
        );
        return;
      }
      this.offerParts(parsed);
    },
    offerParts(parsed: ParsedBackup) {
      this.backup = parsed;
      this.summary = summarize(parsed);
      // History and shares by default: settings replace current ones.
      this.picked = this.partRows
        .filter((p) => p.count > 0 && p.part !== "settings")
        .map((p) => p.part);
      this.showParts = true;
    },
    async restore() {
      if (!this.backup) return;
      this.restoring = true;
      try {
        const done = await useStorageStore().restoreParts(
          this.backup,
          this.picked
        );
        notifySuccess(
          this.$t("Settings.backup_restore.restore_file.done", {
            n: done.history + done.shares + done.settings,
          })
        );
        this.showParts = false;
        if (done.settings > 0) window.location.reload();
      } catch (err: any) {
        notifyError(String(err?.message ?? err));
      } finally {
        this.restoring = false;
      }
    },
  },
});
</script>
