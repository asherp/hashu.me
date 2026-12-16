import { defineStore } from "pinia";
import { StoredMint, useMintsStore } from "./mints";
import { useUiStore } from "./ui";
import { useP2PKStore } from "./p2pk";
import { useWalletStore } from "./wallet";
import token from "src/js/token";
import { useTokensStore } from "./tokens";
import {
  notifyError,
  notifySuccess,
  notify,
  notifyWarning,
} from "../js/notify";
import { getDecodedTokenBinary, getEncodedToken } from "@cashu/cashu-ts";
import { useSwapStore } from "./swap";
import { MineMovedError, RECEIVE_AFTER_MOVE_KEY, page } from "src/js/mint-move";
import {
  looksLikeWords,
  requestFromWords,
  tokenFromWords,
} from "src/js/glossia";

export const useReceiveTokensStore = defineStore("receiveTokensStore", {
  state: () => ({
    showReceiveTokens: false,
    watchClipboardPaste: false,
    receiveData: {
      tokensBase64: "",
      p2pkPrivateKey: "",
    },
    // hashu.me: the Glossia words a voucher was pasted or scanned as, kept
    // so the receive dialog shows the words instead of the cashuB string.
    receiveWords: { token: "", words: "" },
    scanningCard: false,
  }),
  actions: {
    decodeToken: function (encodedToken: string) {
      let decodedToken = undefined;
      try {
        decodedToken = token.decodeMeta(encodedToken);
      } catch (error) {}
      return decodedToken;
    },
    knowThisMintOfTokenJson: function (tokenJson: {
      mint: string;
      proofs: unknown[];
    }) {
      const mintStore = useMintsStore();
      return mintStore.mints
        .map((m) => m.url)
        .includes(token.getMint(tokenJson));
    },
    /**
     * Add the mine a token names. hashu.me: when that mine is saved under
     * its onion, the wallet moves it to this domain by reloading, and the
     * token is offered again after the reload.
     */
    addMintOfToken: async function (url: string, encodedToken: string) {
      try {
        await useMintsStore().addMint({ url });
      } catch (e) {
        if (!(e instanceof MineMovedError)) throw e;
        sessionStorage.setItem(RECEIVE_AFTER_MOVE_KEY, encodedToken);
        page.reload();
        // The reload takes over: stop here quietly.
        await new Promise(() => {});
      }
    },
    receiveToken: async function (encodedToken: string) {
      const mintStore = useMintsStore();
      const walletStore = useWalletStore();
      const receiveStore = useReceiveTokensStore();
      const uiStore = useUiStore();
      console.log("### receive tokens", receiveStore.receiveData.tokensBase64);

      if (receiveStore.receiveData.tokensBase64.length == 0) {
        throw new Error("no tokens provided.");
      }

      // get the private key for the token we want to receive if it is locked with P2PK
      receiveStore.receiveData.p2pkPrivateKey =
        await useP2PKStore().getPrivateKeyForP2PKEncodedToken(
          receiveStore.receiveData.tokensBase64
        );

      const tokenJson = await token.decodeFull(
        receiveStore.receiveData.tokensBase64
      );
      if (tokenJson == undefined) {
        throw new Error("no tokens provided.");
      }
      // check if we have all mints
      if (!this.knowThisMintOfTokenJson(tokenJson)) {
        // add the mint
        await this.addMintOfToken(
          token.getMint(tokenJson),
          receiveStore.receiveData.tokensBase64
        );
      }
      // redeem the token
      await walletStore.redeem();
      receiveStore.showReceiveTokens = false;
      uiStore.closeDialogs();
    },
    receiveIfDecodes: async function () {
      try {
        const decodedToken = this.decodeToken(this.receiveData.tokensBase64);
        if (decodedToken) {
          await this.receiveToken(this.receiveData.tokensBase64);
          return true;
        }
      } catch (error) {
        console.error(error);
        return false;
      }
    },
    meltTokenToMint: async function (encodedToken: string, mint: StoredMint) {
      const receiveStore = useReceiveTokensStore();
      const mintStore = useMintsStore();
      const uiStore = useUiStore();
      const tokenJson = await token.decodeFull(encodedToken);
      if (tokenJson == undefined) {
        throw new Error("no tokens provided.");
      }
      // check if we have all mints
      if (!this.knowThisMintOfTokenJson(tokenJson)) {
        // add the mint
        await this.addMintOfToken(token.getMint(tokenJson), encodedToken);
      }
      await useSwapStore().meltProofsToMint(tokenJson, mint);
      receiveStore.showReceiveTokens = false;
      uiStore.closeDialogs();
    },
    pasteToParseDialog: async function (verbose = false) {
      let text = await useUiStore().pasteFromClipboard();
      // hashu.me: a voucher pasted as Glossia words.
      if (!this.decodeToken(text) && looksLikeWords(text)) {
        const fromWords = await tokenFromWords(text);
        if (fromWords) {
          this.receiveWords = { token: fromWords.token, words: text.trim() };
          text = fromWords.token;
        }
      }
      // hashu.me: a payment request (or one written as words) pasted here
      // is paid, not received.
      if (text && !this.decodeToken(text)) {
        const fromReq = /^creq[ab]/i.test(text.trim())
          ? { request: text.trim() }
          : await requestFromWords(text);
        if (fromReq) {
          this.showReceiveTokens = false;
          await useWalletStore().decodeRequest(fromReq.request);
          return false;
        }
      }
      if (this.decodeToken(text)) {
        const tokensStore = useTokensStore();
        const historyToken = tokensStore.tokenAlreadyInHistory(text);

        if (
          historyToken &&
          (historyToken.amount > 0 || historyToken.status === "paid")
        ) {
          if (verbose) notify("Voucher already in history.");
          return false;
        }
        this.receiveData.tokensBase64 = text;
        return true;
      } else {
        // notifyWarning("Invalid token");
        return false;
      }
    },
    toggleScanner: function () {
      const receiveStore = useReceiveTokensStore();
      const tokenStore = useTokensStore();
      const uiStore = useUiStore();
      if (this.scanningCard === false) {
        try {
          this.ndef = new window.NDEFReader();
          this.controller = new AbortController();
          const signal = this.controller.signal;
          this.ndef
            .scan({ signal })
            .then(() => {
              console.log("> Scan started");

              this.ndef.addEventListener("readingerror", () => {
                console.error("Cannot read data from the NFC tag.");
                notifyError("Cannot read data from the NFC tag.");
                this.controller.abort();
                this.scanningCard = false;
              });

              this.ndef.addEventListener(
                "reading",
                ({ message, serialNumber }) => {
                  try {
                    const record = message.records[0];
                    const recordType = record.recordType;
                    let tokenStr = "";
                    switch (recordType) {
                      case "text": {
                        const text = new TextDecoder().decode(record.data);
                        if (!text.startsWith("cashu")) {
                          throw new Error(
                            "text does not contain a cashu token"
                          );
                        }
                        tokenStr = text;
                        break;
                      }
                      case "url": {
                        const url = new TextDecoder().decode(record.data);
                        const i = url.indexOf("#token=cashu");
                        if (i === -1) {
                          throw new Error("URL does not contain a cashu token");
                        }
                        tokenStr = url.substring(i + 7);
                        break;
                      }
                      case "mime": {
                        if (record.mediaType !== "application/octet-stream") {
                          throw new Error("binary data expected");
                        }
                        const data = new Uint8Array(record.data.buffer);
                        const prefix = String.fromCharCode(...data.slice(0, 4));
                        if (prefix !== "craw") {
                          throw new Error(
                            "binary data does not contain a cashu token"
                          );
                        }
                        const token = getDecodedTokenBinary(data);
                        tokenStr = getEncodedToken(token);
                        break;
                      }
                      default:
                        throw new Error(`unsupported recordType ${recordType}`);
                    }
                    const historyToken =
                      tokenStore.tokenAlreadyInHistory(tokenStr);
                    if (!historyToken || historyToken.status === "pending") {
                      receiveStore.receiveData.tokensBase64 = tokenStr;
                      receiveStore.showReceiveTokens = true;
                      uiStore.closeDialogs();
                    } else {
                      notify("Voucher already in history.");
                    }
                  } catch (err) {
                    console.error(`Something went wrong! ${err}`);
                    notifyError(`Something went wrong! ${err}`);
                  }
                  this.controller.abort();
                  this.scanningCard = false;
                }
              );
              this.scanningCard = true;
            })
            .catch((error) => {
              console.error(`Scan error: ${error.message}`);
              notifyError(`Scan error: ${error.message}`);
            });
        } catch (error) {
          console.error(`NFC error: ${error.message}`);
          notifyError(`NFC error: ${error.message}`);
        }
      } else {
        this.controller.abort();
        this.scanningCard = false;
      }
    },
  },
});
