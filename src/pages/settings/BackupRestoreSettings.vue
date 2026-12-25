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

    <!-- hashu.me: encrypted history backup on Nostr relays -->
    <SettingsSection
      :title="$t('Settings.backup_restore.nostr_backup.title')"
      :caption="$t('Settings.backup_restore.nostr_backup.description')"
    >
      <q-item tag="label" data-testid="nostr-backup-toggle">
        <q-item-section>
          <q-item-label>{{
            $t("Settings.backup_restore.nostr_backup.toggle")
          }}</q-item-label>
          <q-item-label caption data-testid="nostr-backup-last">{{
            lastBackupLabel
          }}</q-item-label>
          <q-item-label
            v-if="remoteAhead"
            caption
            class="text-warning"
            data-testid="nostr-backup-ahead"
            >{{
              $t("Settings.backup_restore.nostr_backup.remote_ahead")
            }}</q-item-label
          >
        </q-item-section>
        <q-item-section side>
          <q-toggle v-model="historyBackupEnabled" color="primary" />
        </q-item-section>
      </q-item>
      <q-item>
        <q-item-section>
          <div class="row q-gutter-sm justify-end">
            <q-btn
              class="q-px-md"
              color="primary"
              size="sm"
              rounded
              outline
              :loading="backupBusy"
              data-testid="nostr-backup-now"
              @click="backupToNostr"
              >{{
                $t("Settings.backup_restore.nostr_backup.backup_now")
              }}</q-btn
            >
            <q-btn
              class="q-px-md"
              color="primary"
              size="sm"
              rounded
              outline
              :loading="backupBusy"
              data-testid="nostr-backup-restore"
              @click="restoreFromNostr"
              >{{ $t("Settings.backup_restore.nostr_backup.restore") }}</q-btn
            >
          </div>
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
import { useHistoryBackupStore } from "src/stores/historyBackup";
import { restoreHistoryFromNostr } from "src/js/history-backup-ui";
import {
  parseBackupFile,
  summarize,
  type BackupPart,
  type BackupSummary,
  type ParsedBackup,
} from "src/js/backup-restore";
import { notifyError, notifySuccess } from "src/js/notify";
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
    };
  },
  computed: {
    ...mapState(useWalletStore, ["mnemonic"]),
    ...mapState(useStorageHealthStore, ["persisted", "lostAt"]),
    ...mapState(useHistoryBackupStore, ["lastBackupAt", "remoteAhead"]),
    backupBusy(): boolean {
      return useHistoryBackupStore().busy;
    },
    historyBackupEnabled: {
      get(): boolean {
        return useHistoryBackupStore().enabled;
      },
      set(v: boolean) {
        const b = useHistoryBackupStore();
        b.enabled = v;
        if (v) b.schedule();
      },
    },
    lastBackupLabel(): string {
      const t = (k: string, v: Record<string, string> = {}) =>
        this.$t(`Settings.backup_restore.nostr_backup.${k}`, v);
      if (!this.lastBackupAt) return t("never");
      return t("last", {
        when: new Date(this.lastBackupAt).toLocaleString(undefined, {
          dateStyle: "medium",
          timeStyle: "short",
        }),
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
  },
  methods: {
    ...mapActions(useStorageHealthStore, [
      "refreshPersisted",
      "requestPersist",
    ]),
    toggleMnemonicVisibility: function () {
      this.hideMnemonic = !this.hideMnemonic;
    },
    async backupToNostr() {
      try {
        await useHistoryBackupStore().backupNow(true);
        notifySuccess(this.$t("Settings.backup_restore.nostr_backup.saved"));
      } catch (err: any) {
        notifyError(String(err?.message ?? err));
      }
    },
    async restoreFromNostr() {
      await restoreHistoryFromNostr((k, v) =>
        this.$t(`Settings.backup_restore.nostr_backup.${k}`, v ?? {})
      );
    },
    pickFile() {
      (this.$refs.fileInput as HTMLInputElement).click();
    },
    async onFile(e: Event) {
      const input = e.target as HTMLInputElement;
      const file = input.files?.[0];
      input.value = "";
      if (!file) return;
      const parsed = parseBackupFile(await file.text());
      if (!parsed) {
        notifyError(
          this.$t("Settings.backup_restore.restore_file.unrecognized")
        );
        return;
      }
      this.backup = parsed;
      this.summary = summarize(parsed);
      this.fileName = file.name;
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
