import {
  UNIT_TIH,
  UNIT_TIH_LABEL,
  displayUnitLabel,
  isDisplayUnit,
} from "src/js/hashu";
import { defineStore } from "pinia";
import { useLocalStorage } from "@vueuse/core";
import { useWorkersStore } from "./workers";
import { notifyError, notifySuccess } from "src/js/notify";
import {
  Mint,
  MintKeys,
  Proof,
  SerializedBlindedSignature,
  MintKeyset,
  GetInfoResponse,
} from "@cashu/cashu-ts";
import { useUiStore } from "./ui";
import { ref, watch } from "vue";
import { useProofsStore } from "./proofs";
import { useEpochsStore } from "./epochs";
import { i18n } from "src/boot/i18n";
import { useSettingsStore } from "./settings";
import { useNostrMintBackupStore } from "./nostrMintBackup";
import { bytesToHex } from "@noble/hashes/utils"; // already an installed dependency
import { PaymentMethod } from "src/stores/walletTypes";
import { sumProofAmounts } from "src/js/proofs";
import { primarySatUnit } from "src/js/sat-units";
import { HASHPOOL_MINT_URL } from "src/js/pool-accounts";
import {
  normalizeMintUrl,
  proposedPrimary,
  queueMintMove,
  verifyMintMove,
  verifyOnionAlias,
  clearnetUrls,
  MineMovedError,
} from "src/js/mint-move";
import { isOnionUrl } from "src/js/mine-routes";

// hashu.me: saved mines whose move was looked at this session.
const moveChecked = new Set<string>();
const onionChecks = new Map<string, Promise<string | null>>();
/** Forget which mines were checked for a move (tests). */
export function forgetMoveChecks() {
  moveChecked.clear();
  onionChecks.clear();
}

export type StoredMint = {
  url: string;
  keys: MintKeys[];
  keysets: MintKeyset[];
  nickname?: string;
  info?: GetInfoResponse;
  errored?: boolean;
  motdDismissed?: boolean;
  multinutSelected?: boolean;
  lastInfoUpdated?: string;
  lastKeysetsUpdated?: string;
  // initialize api: new Mint(url) on activation
};

export class MintClass {
  mint: StoredMint;
  constructor(mint: StoredMint) {
    this.mint = mint;
  }
  get api() {
    return new Mint(this.mint.url);
  }
  get proofs() {
    const proofsStore = useProofsStore();
    return proofsStore.proofs.filter((p) =>
      this.mint.keysets.map((k) => k.id).includes(p.id)
    );
  }
  get allBalances() {
    // return an object with all balances for each unit
    const balances: Record<string, number> = {};
    this.units.forEach((unit) => {
      balances[unit] = this.unitBalance(unit);
    });
    return balances;
  }

  get keysets() {
    return this.mint.keysets.filter((k) => k.active);
  }

  get units() {
    // hashu.me: list a unit only if the wallet holds something in it or the
    // mint still issues it. mint.hashu.io keeps its pre-cutover "thh"
    // keyset marked active but no longer mints or melts THH, so "issues it"
    // means an active keyset AND a NUT-04/05 method for the unit (when the
    // mint publishes its methods at all).
    const nuts = this.mint.info?.nuts;
    const methodUnits = new Set(
      [...(nuts?.[4]?.methods ?? []), ...(nuts?.[5]?.methods ?? [])]
        .map((m) => m?.unit)
        .filter(Boolean)
    );
    return this.mint.keysets
      .map((k) => k.unit)
      .filter((value, index, self) => self.indexOf(value) === index)
      .filter(
        (unit) =>
          this.unitBalance(unit) > 0 ||
          (this.mint.keysets.some((k) => k.unit === unit && k.active) &&
            (methodUnits.size === 0 || methodUnits.has(unit)))
      );
  }

  unitKeysets(unit: string): MintKeyset[] {
    return this.mint.keysets.filter((k) => k.unit === unit);
  }

  unitProofs(unit: string): WalletProof[] {
    const proofsStore = useProofsStore();
    const unitKeysets = this.unitKeysets(unit);
    return useEpochsStore().spendable(
      proofsStore.proofs.filter(
        (p) => unitKeysets.map((k) => k.id).includes(p.id) && !p.reserved
      )
    );
  }

  unitBalance(unit: string) {
    const proofs = this.unitProofs(unit);
    return sumProofAmounts(proofs);
  }
}

// App-local proof type with number amount (strategy b) and wallet metadata.
// Uses Omit to override Proof.amount (Amount) with number.
export type WalletProof = Omit<Proof, "amount"> & {
  amount: number;
  reserved: boolean;
  quote?: string;
};

export type Balances = {
  [unit: string]: number;
};

type BlindSignatureAudit = {
  signature: SerializedBlindedSignature;
  amount: number;
  secret: Uint8Array;
  id: string;
  r: string;
};

/** The one running addDefaultPoolMint, if any. */
let defaultPoolMintTry: Promise<boolean> | null = null;

export const useMintsStore = defineStore("mints", {
  state: () => {
    const t = i18n.global.t;
    const activeProofs = ref<WalletProof[]>([]);
    const activeUnit = useLocalStorage<string>("cashu.activeUnit", UNIT_TIH);
    const activeMintUrl = useLocalStorage<string>("cashu.activeMintUrl", "");
    const addMintData = ref({
      url: "",
      nickname: "",
    });
    const mints = useLocalStorage("cashu.mints", [] as StoredMint[]);
    // hashu.me: set once Hashpool's mint was added by default (or was
    // already there), so a wallet that removes it doesn't get it back.
    const hashpoolDefaultAdded = useLocalStorage<boolean>(
      "hashu.defaults.hashpoolMint",
      false
    );
    const showAddMintDialog = ref(false);
    const addMintBlocking = ref(false);
    const showRemoveMintDialog = ref(false);
    const showMintInfoDialog = ref(false);
    const showEditMintDialog = ref(false);

    const uiStoreGlobal: any = useUiStore();
    const settingsStoreGlobal: any = useSettingsStore();

    // Watch for changes in activeMintUrl and activeUnit
    watch([activeMintUrl, activeUnit], async () => {
      const proofsStore = useProofsStore();
      console.log(
        `watcher: activeMintUrl: ${activeMintUrl.value}, activeUnit: ${activeUnit.value}`
      );
      await proofsStore.updateActiveProofs();
    });

    return {
      t,
      activeProofs,
      activeUnit,
      activeMintUrl,
      addMintData,
      mints,
      hashpoolDefaultAdded,
      showAddMintDialog,
      addMintBlocking,
      showRemoveMintDialog,
      showMintInfoDialog,
      showEditMintDialog,
      uiStoreGlobal,
      settingsStoreGlobal,
    };
  },
  getters: {
    multiMints({ activeUnit }): StoredMint[] {
      return this.mints.filter((m) => {
        try {
          const version = m.info?.version;
          if (!version) return false;

          const regex = /^(Nutshell)\/(\d+)\.(\d+)\.(\d+)/; // Regex to match "Nutshell/version"
          const match = version.match(regex);
          if (!match || match[1] !== "Nutshell") return false;
          if (parseInt(match[2]) === 0 && parseInt(match[3]) < 17) return false; // If < 0.17.* then not viable

          const nut15 = m.info?.nuts[15];
          const viableMint = nut15?.methods.find(
            (m) => m.method === PaymentMethod.Bolt11 && m.unit === activeUnit
          );
          const balance = new MintClass(m).unitBalance(activeUnit);
          if (nut15 && viableMint && balance > 0) return true;
          else return false;
        } catch (e) {
          console.error(`${e}`);
          return false;
        }
      });
    },
    totalUnitBalance({ activeUnit }): number {
      const proofsStore = useProofsStore();
      const allUnitKeysets = this.mints
        .map((m) => m.keysets)
        .flat()
        .filter((k) => k.unit === activeUnit);
      const proofs = useEpochsStore().spendable(
        proofsStore.proofs
          .filter((p) => allUnitKeysets.map((k) => k.id).includes(p.id))
          .filter((p) => !p.reserved)
      );
      const balance = sumProofAmounts(proofs);
      this.uiStoreGlobal.lastBalanceCached = balance;
      return balance;
    },
    /**
     * hashu.me: TiH the wallet can spend now across every Hashu mint,
     * whichever mint and unit are active. Auto scale picks its unit from
     * this, so hashes keep one unit while a sat mint is active.
     */
    totalTihBalance(): number {
      const ids = new Set(
        this.mints
          .flatMap((m) => m.keysets ?? [])
          .filter((k) => k.unit === UNIT_TIH)
          .map((k) => k.id)
      );
      return sumProofAmounts(
        useEpochsStore().spendable(
          useProofsStore().proofs.filter((p) => ids.has(p.id) && !p.reserved)
        )
      );
    },
    activeBalance(): number {
      return sumProofAmounts(this.activeProofs.flat());
    },
    activeKeysets({ activeMintUrl, activeUnit }): MintKeyset[] {
      const unitKeysets = this.mints
        .find((m) => m.url === activeMintUrl)
        ?.keysets?.filter((k) => k.unit === activeUnit);
      if (!unitKeysets) {
        return [];
      }
      return unitKeysets;
    },
    activeKeys({ activeMintUrl, activeUnit }): MintKeys[] {
      const unitKeys = this.mints
        .find((m) => m.url === activeMintUrl)
        ?.keys?.filter((k) => k.unit === activeUnit);
      if (!unitKeys) {
        return [];
      }
      return unitKeys;
    },
    activeInfo({ activeMintUrl }): GetInfoResponse {
      return (
        this.mints.find((m) => m.url === activeMintUrl)?.info ||
        ({} as GetInfoResponse)
      );
    },
    activeUnitLabel({ activeUnit }): string {
      if (activeUnit == "sat") {
        return this.settingsStoreGlobal.moneyUnit === "bip177" ? "₿" : "SAT";
      } else if (activeUnit == "usd") {
        return "USD";
      } else if (activeUnit == "eur") {
        return "EUR";
      } else if (activeUnit == "msat") {
        return "mSAT";
      } else if (activeUnit == UNIT_TIH) {
        const unit = this.settingsStoreGlobal.hashuUnit;
        return isDisplayUnit(unit) ? displayUnitLabel(unit) : UNIT_TIH_LABEL;
      } else {
        return activeUnit;
      }
    },
    activeUnitCurrencyMultiplyer({ activeUnit }): number {
      if (activeUnit == "usd") {
        return 100;
      } else if (activeUnit == "eur") {
        return 100;
      } else {
        return 1;
      }
    },
    allMintKeysets(): MintKeyset[] {
      return this.mints.flatMap((m: StoredMint) => m.keysets ?? []);
    },
  },
  actions: {
    activeMint() {
      const mint = this.mints.find((m) => m.url === this.activeMintUrl);
      if (mint) {
        return new MintClass(mint);
      } else {
        if (this.mints.length) {
          console.error(
            "No active mine. This should not happen. switching to first one."
          );
          this.activateMintUrl(this.mints[0].url, false, true);
          return new MintClass(this.mints[0]);
        }
        throw new Error("No active mine");
      }
    },
    mintUnitProofs(mint: StoredMint, unit: string): WalletProof[] {
      const proofsStore = useProofsStore();
      const unitKeysets = mint.keysets.filter((k) => k.unit === unit);
      return useEpochsStore().spendable(
        proofsStore.proofs.filter(
          (p) => unitKeysets.map((k) => k.id).includes(p.id) && !p.reserved
        )
      );
    },
    mintUnitKeysets(mint: StoredMint, unit: string): MintKeyset[] {
      return mint.keysets.filter((k) => k.unit === unit);
    },
    toggleUnit: function () {
      const units = this.activeMint().units;
      this.activeUnit =
        units[(units.indexOf(this.activeUnit) + 1) % units.length];
      return this.activeUnit;
    },
    toggleActiveUnitForMint(mint: StoredMint) {
      // method to set the active unit to one that is supported by `mint`
      const mintClass = new MintClass(mint);
      if (
        !this.activeUnit ||
        mintClass.allBalances[this.activeUnit] == undefined
      ) {
        // Hashes first, then sats, before whatever unit the mint lists
        // first (a sat/usd/eur Cashu mint opens on sats).
        // (sat or msat, whichever holds more, at a mine with both).
        const units = mintClass.units;
        const sats = primarySatUnit(units, (u) => mintClass.unitBalance(u));
        this.activeUnit = units.includes(UNIT_TIH)
          ? UNIT_TIH
          : sats ?? units[0];
      }
    },
    updateMint(oldMint: StoredMint, newMint: StoredMint) {
      const index = this.mints.findIndex((m) => m.url === oldMint.url);
      this.mints[index] = newMint;
    },
    updateMintMultinutSelection(mintUrl: string, selected: boolean) {
      const mint = this.mints.find((m) => m.url === mintUrl);
      if (mint) {
        mint.multinutSelected = selected;
      }
    },
    getKeysForKeyset: async function (keyset_id: string): Promise<MintKeys> {
      const mint = this.mints.find((m) => m.url === this.activeMintUrl);
      if (mint) {
        const keys = mint.keys?.find((k) => k.id === keyset_id);
        if (keys) {
          return keys;
        } else {
          throw new Error("Keys not found");
        }
      } else {
        throw new Error("Mine not found");
      }
    },
    addMint: async function (
      addMintData: { url: string; nickname?: string },
      verbose = false
    ): Promise<StoredMint> {
      let url = addMintData.url;
      this.addMintBlocking = true;
      try {
        // sanitize url
        const sanitizeUrl = (url: string): string => {
          let cleanedUrl = url.trim().replace(/\/+$/, "");
          if (!/^[a-z]+:\/\//.test(cleanedUrl)) {
            // Check for any protocol followed by "://"
            cleanedUrl = "https://" + cleanedUrl;
          }
          return cleanedUrl;
        };
        url = sanitizeUrl(url);
        // hashu.me: a mine added by its onion is saved under the clearnet
        // address its tokens name; the onion stays its route.
        if (isOnionUrl(url)) url = (await verifyOnionAlias(url)) ?? url;
        // hashu.me: a saved onion mine that is this domain moves here
        // (applied by a reload) instead of clashing with it.
        const target = normalizeMintUrl(url);
        const onionTwin = this.mints.find(
          (m) =>
            isOnionUrl(m.url) &&
            clearnetUrls((m.info as any)?.urls).includes(target)
        );
        if (onionTwin && (await verifyOnionAlias(onionTwin.url)) === target) {
          queueMintMove({ from: normalizeMintUrl(onionTwin.url), to: target });
          throw new MineMovedError(target);
        }

        const mintToAdd: StoredMint = {
          url: url,
          keys: [],
          keysets: [],
          nickname: addMintData.nickname,
        };

        // we have no mints at all
        if (this.mints.length === 0) {
          this.mints = [mintToAdd];
        } else if (this.mints.filter((m) => m.url === url).length === 0) {
          // we don't have this mint yet
          // add mint to this.mints so it can be activated in
          this.mints.push(mintToAdd);
        } else {
          // we already have this mint
          if (verbose) {
            notifySuccess(this.t("wallet.mint.notifications.already_added"));
          }
          return mintToAdd;
        }
        await this.activateMint(mintToAdd, false, true);
        if (verbose) {
          await notifySuccess(this.t("wallet.mint.notifications.added"));
        }

        // Trigger Nostr backup if enabled
        this.triggerNostrBackup();

        return mintToAdd;
      } catch (error) {
        // activation failed, we remove the mint again from local storage
        this.mints = this.mints.filter((m) => m.url !== url);
        throw error;
      } finally {
        this.showAddMintDialog = false;
        this.addMintBlocking = false;
      }
    },
    /**
     * hashu.me: every wallet starts with Hashpool's ehash mint (under
     * Mints), which also brings its stratum's card (under Pools). Added
     * once, quietly: it doesn't become the active mint, and a wallet that
     * removes it keeps it removed. If the mint can't be reached it is left
     * out and tried again on the next start.
     */
    addDefaultPoolMint: function (): Promise<boolean> {
      // Onboarding and the wallet page may both ask; they share one try.
      if (!defaultPoolMintTry) {
        defaultPoolMintTry = this.tryAddDefaultPoolMint().finally(() => {
          defaultPoolMintTry = null;
        });
      }
      return defaultPoolMintTry;
    },
    tryAddDefaultPoolMint: async function (): Promise<boolean> {
      if (this.hashpoolDefaultAdded) return false;
      const url = HASHPOOL_MINT_URL;
      if (this.mints.some((m) => m.url === url)) {
        this.hashpoolDefaultAdded = true;
        return false;
      }
      const mint = { url, keys: [], keysets: [] } as StoredMint;
      try {
        // Reachable first, so an offline wallet never lists it, even
        // briefly; keys are stored on the listed mint.
        mint.info = await this.fetchMintInfo(mint);
        mint.lastInfoUpdated = new Date().toISOString();
        this.mints.push(mint);
        await this.fetchMintKeys(mint);
      } catch (error) {
        console.warn("Could not add Hashpool's mint", error);
        this.mints = this.mints.filter((m) => m.url !== url);
        return false;
      }
      this.hashpoolDefaultAdded = true;
      this.triggerNostrBackup();
      // A wallet with no pool yet redeems to Hashpool.
      try {
        const { useHashpoolMinerStore } = await import("./hashpoolMiner");
        await useHashpoolMinerStore().useAsMainPool(url);
      } catch (error) {
        console.warn("Could not make Hashpool the main pool", error);
      }
      return true;
    },
    activateMintUrl: async function (
      url: string,
      verbose = false,
      force = false,
      unit: string | undefined = undefined
    ) {
      const mint = this.mints.filter((m) => m.url === url)[0];
      if (mint) {
        await this.activateMint(mint, verbose, force);
        if (unit) {
          await this.activateUnit(unit, verbose);
        }
      } else {
        notifyError(
          this.t("wallet.mint.notifications.not_found"),
          this.t("wallet.mint.notifications.activation_failed")
        );
      }
    },
    selectMintUrl: function (
      url: string,
      unit: string | undefined = undefined
    ) {
      const mint = this.mints.find((m) => m.url === url);
      if (!mint) {
        return false;
      }
      this.activeMintUrl = mint.url;
      if (unit) {
        const mintClass = new MintClass(mint);
        if (mintClass.units.includes(unit)) {
          this.activeUnit = unit;
        }
      } else {
        this.toggleActiveUnitForMint(mint);
      }
      useWorkersStore().clearAllWorkers();
      return true;
    },
    activateUnit: async function (unit: string, verbose = false) {
      if (unit === this.activeUnit) {
        return;
      }
      const uIStore = useUiStore();
      await uIStore.lockMutex();
      const mint = this.mints.find((m) => m.url === this.activeMintUrl);
      if (!mint) {
        notifyError(
          this.t("wallet.mint.notifications.no_active_mint"),
          this.t("wallet.mint.notifications.unit_activation_failed")
        );
        return;
      }
      const mintClass = new MintClass(mint);
      if (mintClass.units.includes(unit)) {
        this.activeUnit = unit;
      } else {
        notifyError(
          this.t("wallet.mint.notifications.unit_not_supported"),
          this.t("wallet.mint.notifications.unit_activation_failed")
        );
      }
      await uIStore.unlockMutex();
      const worker = useWorkersStore();
      worker.clearAllWorkers();
    },
    updateMintInfoAndKeys: async function (mint: StoredMint) {
      const newMintInfo = await this.fetchMintInfo(mint);
      this.triggerMintInfoMotdChanged(newMintInfo, mint);
      mint = await this.fetchMintKeys(mint);

      const mintToUpdate = this.mints.filter((m) => m.url === mint.url)[0];
      mintToUpdate.errored = false;
      return mint;
    },
    activateMint: async function (
      mint: StoredMint,
      verbose = false,
      force = false
    ) {
      if (mint.url === this.activeMintUrl && !force) {
        return;
      }
      const workers = useWorkersStore();
      const uIStore = useUiStore();
      // we need to stop workers because they will reset the activeMint again
      workers.clearAllWorkers();

      // create new mint.api instance because we can't store it in local storage
      const previousUrl = this.activeMintUrl;
      await uIStore.lockMutex();
      try {
        mint = await this.updateMintInfoAndKeys(mint);
        this.toggleActiveUnitForMint(mint);
        if (verbose) {
          await notifySuccess(this.t("wallet.mint.notifications.activated"));
        }
        this.activeMintUrl = mint.url;
        console.log("### activateMint: Mint activated: ", this.activeMintUrl);
      } catch (error: any) {
        // restore previous values because the activation errored
        // this.activeMintUrl = previousUrl;
        let err_msg = this.t("wallet.mint.notifications.could_not_connect");
        if (error.message.length) {
          err_msg = err_msg + ` ${error.message}.`;
        }
        await notifyError(
          err_msg,
          this.t("wallet.mint.notifications.activation_failed")
        );
        this.mints.filter((m) => m.url === mint.url)[0].errored = true;
        throw error;
      } finally {
        await uIStore.unlockMutex();
      }
    },
    checkMintInfoMotdChanged(newMintInfo: GetInfoResponse, mint: StoredMint) {
      // if mint doesn't have info yet, we don't need to trigger the motd change
      if (!this.mints.find((m) => m.url === mint.url)?.info) {
        return false;
      }
      const motd = newMintInfo.motd;
      if (motd !== this.mints.filter((m) => m.url === mint.url)[0].info?.motd) {
        return true;
      }
      return false;
    },
    triggerMintInfoMotdChanged(
      newMintInfo: GetInfoResponse,
      mint: StoredMint,
      navigate = true
    ) {
      if (!this.checkMintInfoMotdChanged(newMintInfo, mint)) {
        return;
      }
      // set motd_viewed to false
      this.mints.filter((m) => m.url === mint.url)[0].motdDismissed = false;

      // Navigate to mint details page with mint URL as query parameter
      if (navigate) {
        window.location.href = `/mintdetails?mintUrl=${encodeURIComponent(
          mint.url
        )}`;
      }
    },
    /**
     * hashu.me: when the saved mine at `url` lists another address first,
     * check the move (src/js/mint-move.ts) against the info saved before,
     * and queue it for the next start. Once per mine and session. With
     * `notify`, says so (the startup check reloads instead).
     */
    checkMintMove: async function (
      url: string,
      before: any,
      now: any,
      fetcher: typeof fetch = fetch,
      notify = true
    ): Promise<string | null> {
      // Saved by its onion: move to the clearnet address tokens name.
      // A check already running is shared, so the start-up check waits
      // for the one the info refresh began.
      if (isOnionUrl(url)) {
        let check = onionChecks.get(url);
        if (!check) {
          check = verifyOnionAlias(url, fetcher).then((to) => {
            if (to) queueMintMove({ from: normalizeMintUrl(url), to });
            return to;
          });
          onionChecks.set(url, check);
        }
        return check;
      }
      if (moveChecked.has(url)) return null;
      if (!before) return null;
      if (proposedPrimary(url, now) === null) return null;
      moveChecked.add(url);
      const to = await verifyMintMove(url, before, fetcher);
      if (!to) return null;
      if (queueMintMove({ from: normalizeMintUrl(url), to }) && notify) {
        await notifySuccess(
          this.t("wallet.mint.notifications.moved", {
            from: url.replace(/^https?:\/\//, ""),
            to: to.replace(/^https?:\/\//, ""),
          })
        );
      }
      return to;
    },
    fetchMintInfo: async function (mint: StoredMint) {
      try {
        const mintClass = new MintClass(mint);
        const data = await mintClass.api.getInfo();

        // if we have this mint in localstorage, update it
        const storedMint = this.mints.find((m) => m.url === mint.url);
        if (storedMint) {
          const before = storedMint.info;
          storedMint.info = data;
          storedMint.lastInfoUpdated = new Date().toISOString();
          // hashu.me: a mine listing a new address first may have moved.
          void this.checkMintMove(storedMint.url, before, data);
        }
        return data;
      } catch (error: any) {
        console.error(error);
        try {
          // notifyApiError(error, this.t("wallet.mint.notifications.could_not_get_info"));
        } catch {}
        throw error;
      }
    },
    checkForMintKeysetIdCollisions: async function (
      mintToAdd: StoredMint,
      keysets: MintKeyset[]
    ) {
      // check if there are any keysets with the same id in another mint
      const allKeysets = this.mints
        .filter((m) => m.url !== mintToAdd.url) // exclude the mint we are adding
        .map((m) => m.keysets)
        .flat();
      const collisions = keysets.filter((k) =>
        allKeysets.map((k) => k.id).includes(k.id)
      );
      // perform the same check for the integer representation of the keyset id
      function keysetIdToBigInt(id: string): bigint {
        if (/^[0-9a-fA-F]+$/.test(id)) {
          return BigInt(`0x${id}`) % BigInt(2 ** 31 - 1);
        } else {
          const bin = atob(id);
          const hex = bytesToHex(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
          return BigInt(`0x${hex}`) % BigInt(2 ** 31 - 1);
        }
      }
      const allKeysetsIdsBigInt = allKeysets.map((k) => keysetIdToBigInt(k.id));
      const hasCollisions = keysets.some((k) =>
        allKeysetsIdsBigInt.includes(keysetIdToBigInt(k.id))
      );
      if (hasCollisions) {
        const errorMessage = this.t(
          "wallet.mint.notifications.mint_validation_error"
        );
        throw new Error(errorMessage);
      }
      return true;
    },
    fetchMintKeys: async function (mint: StoredMint): Promise<StoredMint> {
      try {
        const mintClass = new MintClass(mint);
        const keysets = await this.fetchMintKeysets(mint);
        // if we do not have any keys yet, fetch them
        if (mint.keys.length === 0 || mint.keys.length == undefined) {
          const keys = await mintClass.api.getKeys();
          // store keys in mint and update local storage
          this.mints.filter((m) => m.url === mint.url)[0].keys = keys.keysets;
        }
        // reload mint from local storage
        mint = this.mints.filter((m) => m.url === mint.url)[0];

        // for each keyset we do not have keys for, fetch keys
        for (const keyset of keysets) {
          if (!mint.keys.find((k) => k.id === keyset.id)) {
            const keys = await mintClass.api.getKeys(keyset.id);
            // store keys in mint and update local storage
            this.mints
              .filter((m) => m.url === mint.url)[0]
              .keys.push(keys.keysets[0]);
          }
        }

        this.mints.filter((m) => m.url === mint.url)[0].lastKeysetsUpdated =
          new Date().toISOString();
        // return the mint with keys set
        return this.mints.filter((m) => m.url === mint.url)[0];
      } catch (error: any) {
        console.error(error);
        try {
          // notifyApiError(error, this.t("wallet.mint.notifications.could_not_get_keys"));
        } catch {}
        throw error;
      }
    },
    fetchMintKeysets: async function (mint: StoredMint) {
      // fetches and stores keysets for a mint
      try {
        const mintClass = new MintClass(mint);
        const data = await mintClass.api.getKeySets();
        const keysets = data.keysets;
        if (keysets.length > 0) {
          // check for keyset id collisions with other mints
          await this.checkForMintKeysetIdCollisions(mint, keysets);
          // store keysets in mint and update local storage
          // merge new keysets with existing ones instead of overwriting
          const storedMint = this.mints.find((m) => m.url === mint.url);
          if (storedMint) {
            const existingKeysets = storedMint.keysets || [];
            const mergedKeysets = [...existingKeysets];

            // Add or update keysets
            for (const newKeyset of keysets) {
              const existingIndex = mergedKeysets.findIndex(
                (k) => k.id === newKeyset.id
              );
              if (existingIndex !== -1) {
                // Update existing keyset
                mergedKeysets[existingIndex] = newKeyset;
              } else {
                // Add new keyset
                mergedKeysets.push(newKeyset);
              }
            }

            storedMint.keysets = mergedKeysets;
          }
        }
        return keysets;
      } catch (error: any) {
        console.error(error);
        throw error;
      }
    },
    removeMint: async function (url: string) {
      this.mints = this.mints.filter((m) => m.url !== url);
      // Only removing the active mint moves the wallet to another one
      // (the first); removing any other mint keeps the active one.
      if (url === this.activeMintUrl) {
        this.activeMintUrl = "";
        if (this.mints.length > 0) {
          await this.activateMint(this.mints[0], false);
        }
      }
      notifySuccess(this.t("wallet.mint.notifications.removed"));

      // Trigger Nostr backup if enabled
      this.triggerNostrBackup();
    },
    assertMintError: function (
      response: Record<string, unknown>,
      verbose = true
    ) {
      if (response.error != null) {
        if (verbose) {
          notifyError(
            String(response.error),
            this.t("wallet.mint.notifications.error")
          );
        }
        throw new Error(`Mint error: ${response.error}`);
      }
    },

    // Trigger Nostr backup when mints change
    triggerNostrBackup: async function () {
      try {
        const nostrMintBackupStore = useNostrMintBackupStore();

        if (nostrMintBackupStore.enabled && nostrMintBackupStore.needsBackup) {
          setTimeout(async () => {
            try {
              await nostrMintBackupStore.backupMintsToNostr();
            } catch (error) {
              console.error("Failed to backup mints to Nostr:", error);
            }
          }, 1000);
        }
      } catch (error) {
        console.error("Failed to trigger Nostr backup:", error);
      }
    },
  },
});
