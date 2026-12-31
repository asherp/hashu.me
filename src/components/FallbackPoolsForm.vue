<template>
  <div class="fallback-pools-form q-gutter-y-md" data-testid="fallback-pools">
    <div
      v-for="(pool, i) in hashuFallbackPools"
      :key="i"
      class="q-gutter-y-sm"
      :data-testid="`fallback-pool-${i}`"
    >
      <div class="row items-center no-wrap">
        <div class="col text-subtitle2">
          {{ $t("FallbackPools.item", { n: i + 1 })
          }}<HelpChip
            v-if="i === 0"
            :text="$t('FallbackPools.text')"
            data-testid="fallback-help"
          />
        </div>
        <q-btn
          flat
          dense
          no-caps
          color="primary"
          :label="$t('FallbackPools.remove')"
          :data-testid="`fallback-remove-${i}`"
          @click="remove(i)"
        />
      </div>
      <q-select
        :model-value="shownId(pool)"
        :options="poolOptions"
        emit-value
        map-options
        outlined
        rounded
        dense
        :label="$t('RedeemPoolDialog.inputs.pool.label')"
        :data-testid="`fallback-select-${i}`"
        @update:model-value="(v) => pick(i, v)"
      />
      <q-input
        v-if="shownId(pool) === otherPoolId"
        :model-value="pool.poolUrl"
        outlined
        rounded
        dense
        autocapitalize="off"
        autocorrect="off"
        spellcheck="false"
        :label="$t('RedeemPoolDialog.inputs.pool_url.label')"
        :hint="$t('RedeemPoolDialog.inputs.pool_url.hint')"
        :error="pool.poolUrl.length > 0 && !urlValid(pool)"
        :error-message="$t('RedeemPoolDialog.inputs.pool_url.invalid')"
        :data-testid="`fallback-url-${i}`"
        @update:model-value="(v) => update(i, { poolUrl: String(v ?? '') })"
      />
      <WorkerNameField
        :model-value="workerInput(pool)"
        :options="workerOptions(pool)"
        @remove="(name) => removeWorker(pool, name)"
        @commit="(name) => restoreWorker(pool, name)"
        outlined
        rounded
        dense
        autocapitalize="off"
        autocorrect="off"
        spellcheck="false"
        :label="
          preset(pool)?.workerPrefix
            ? $t('RedeemPoolDialog.inputs.worker.address_label')
            : $t('RedeemPoolDialog.inputs.worker.label')
        "
        :placeholder="preset(pool)?.worker"
        :error="
          !!preset(pool)?.workerPrefix &&
          workerInput(pool).length > 0 &&
          !workerValid(pool)
        "
        :error-message="$t('RedeemPoolDialog.inputs.worker.invalid_address')"
        :data-testid="`fallback-worker-${i}`"
        @update:model-value="(v) => setWorker(i, String(v ?? ''))"
      >
        <template v-if="preset(pool)?.workerPrefix" #label>
          {{ $t("RedeemPoolDialog.inputs.worker.address_label")
          }}<HelpChip
            :text="
              $t('RedeemPoolDialog.inputs.worker.prefix_note', {
                prefix: shortAddress(preset(pool)?.workerPrefix ?? ''),
              })
            "
            :data-testid="`fallback-worker-prefix-${i}`"
          />
        </template>
        <template v-else-if="preset(pool)?.hint" #label>
          {{ $t("RedeemPoolDialog.inputs.worker.label")
          }}<HelpChip
            :text="preset(pool)?.hint ?? ''"
            :data-testid="`fallback-worker-help-${i}`"
          />
        </template>
      </WorkerNameField>
    </div>
    <q-btn
      v-if="hashuFallbackPools.length < max"
      outline
      rounded
      no-caps
      color="primary"
      class="full-width"
      :label="$t('FallbackPools.add')"
      data-testid="fallback-add"
      @click="add"
    />
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapState, mapWritableState } from "pinia";
import { useSettingsStore } from "src/stores/settings";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";
import {
  hashpoolMintFromPoolId,
  hashpoolOptionLabels,
  hashpoolPoolId,
} from "src/js/hashpool-miner";
import {
  MAX_FALLBACK_POOLS,
  OTHER_POOL_ID,
  POOL_PRESETS,
  emptySavedPool,
  isStratumUrl,
  poolPreset,
  resolvePoolUrl,
  workerInputFor,
  workerNameFor,
  workerNameValid,
  workerOptionsFor,
  type SavedPool,
} from "src/js/hashu-redeem";
import {
  addedPassword,
  poolChoiceFor,
  shortAddress,
} from "src/js/pool-accounts";
import WorkerNameField from "src/components/WorkerNameField.vue";
import HelpChip from "src/components/HelpChip.vue";

/**
 * Backup pools, tried in order when the main pool can't be reached or
 * refuses the work. Saved straight to settings, like PoolSettingsForm.
 */
export default defineComponent({
  name: "FallbackPoolsForm",
  components: { WorkerNameField, HelpChip },
  data() {
    return { otherPoolId: OTHER_POOL_ID, max: MAX_FALLBACK_POOLS };
  },
  computed: {
    ...mapWritableState(useSettingsStore, ["hashuFallbackPools"]),
    ...mapState(usePoolAccountsStore, ["hashpoolStratums", "workersAt"]),
    poolOptions() {
      const labels = hashpoolOptionLabels(
        this.$t("RedeemPoolDialog.inputs.hashpool_pool"),
        this.hashpoolStratums.map((h) => `${h.host}:${h.port}`)
      );
      return [
        ...this.hashpoolStratums.map((h, i) => ({
          label: labels[i],
          value: hashpoolPoolId(h.mintUrl),
        })),
        ...POOL_PRESETS.map((p) => ({ label: p.name, value: p.id })),
        {
          label: this.$t("RedeemPoolDialog.inputs.other_pool"),
          value: OTHER_POOL_ID,
        },
      ];
    },
  },
  methods: {
    /** The picker's choice: a typed-in URL on a Hashpool mine's
     * stratum host shows as that mine. */
    shownId(pool: SavedPool): string {
      if (pool.poolId !== OTHER_POOL_ID) return pool.poolId;
      const { poolId } = poolChoiceFor(
        pool.poolUrl,
        pool.workerName,
        this.hashpoolStratums
      );
      return hashpoolMintFromPoolId(poolId) ? poolId : OTHER_POOL_ID;
    },
    /** A pool picked for backup `i`. A Hashpool mine fills in its stratum
     * and this wallet's mining login, like the main pool's picker. */
    async pick(i: number, poolId: string) {
      const mintUrl = hashpoolMintFromPoolId(poolId);
      const leaving = hashpoolMintFromPoolId(
        this.shownId(this.hashuFallbackPools[i])
      );
      if (!mintUrl) {
        this.update(
          i,
          leaving
            ? { poolId, poolUrl: "", workerName: "", workerPassword: "" }
            : { poolId }
        );
        return;
      }
      this.update(i, { poolId });
      const s = await useHashpoolMinerStore().stratum(mintUrl);
      if (this.hashuFallbackPools[i]?.poolId !== poolId) return;
      this.update(i, {
        poolUrl: `stratum+tcp://${s.host}:${s.port}`,
        workerName: s.user,
        workerPassword: s.password,
      });
    },
    /** A worker typed or picked for backup `i`; its card's password
     * goes with it. */
    setWorker(i: number, input: string) {
      const pool = this.hashuFallbackPools[i];
      const workerName = workerNameFor(pool.poolId, input);
      if (workerName === pool.workerName) return;
      this.update(i, {
        workerName,
        workerPassword: this.cardPassword(pool, workerName),
      });
    },
    /** The password the pool card saved for this worker (passwords are
     * set on the cards, not here). */
    cardPassword(pool: SavedPool, workerName: string): string {
      if (hashpoolMintFromPoolId(this.shownId(pool))) {
        return pool.workerPassword ?? "";
      }
      return addedPassword(
        usePoolAccountsStore().addedWorkers,
        resolvePoolUrl(pool.poolId, pool.poolUrl ?? ""),
        workerName
      );
    },
    preset(pool: SavedPool) {
      return poolPreset(pool.poolId);
    },
    shortAddress,
    workerNameFor,
    workerInput(pool: SavedPool): string {
      return workerInputFor(pool.poolId, pool.workerName ?? "");
    },
    /** Worker names this wallet used at this backup's pool before. */
    workerOptions(pool: SavedPool): string[] {
      return workerOptionsFor(
        pool.poolId,
        this.workersAt(resolvePoolUrl(pool.poolId, pool.poolUrl ?? ""))
      );
    },
    /** A removed name typed in again goes back on the list. */
    restoreWorker(pool: SavedPool, input: string) {
      usePoolAccountsStore().unhideWorker(
        resolvePoolUrl(pool.poolId, pool.poolUrl ?? ""),
        workerNameFor(pool.poolId, input)
      );
    },
    /** Takes a past worker name off this pool's suggestions. */
    removeWorker(pool: SavedPool, input: string) {
      usePoolAccountsStore().hideWorker(
        resolvePoolUrl(pool.poolId, pool.poolUrl ?? ""),
        workerNameFor(pool.poolId, input)
      );
    },
    workerValid(pool: SavedPool): boolean {
      return workerNameValid(pool.poolId, pool.workerName ?? "");
    },
    urlValid(pool: SavedPool): boolean {
      return isStratumUrl(resolvePoolUrl(pool.poolId, pool.poolUrl));
    },
    update(i: number, patch: Partial<SavedPool>) {
      const next = [...this.hashuFallbackPools];
      next[i] = { ...next[i], ...patch };
      this.hashuFallbackPools = next;
    },
    add() {
      if (this.hashuFallbackPools.length >= MAX_FALLBACK_POOLS) return;
      this.hashuFallbackPools = [...this.hashuFallbackPools, emptySavedPool()];
    },
    remove(i: number) {
      this.hashuFallbackPools = this.hashuFallbackPools.filter(
        (_, j) => j !== i
      );
    },
  },
});
</script>
