<!--
  Hashu.me's own wallet terms. Shown on the first onboarding screen (Terms
  of Service sheet) and at /terms (Settings > About > Terms). The drafting
  copy is the "Wallet terms" tab of the Hashu terms doc; keep them in step.
  Bracketed text is still to be decided.
-->
<template>
  <div class="wallet-terms" data-testid="wallet-terms">
    <h2 class="wallet-terms-title">Hashu.me Wallet Terms of Use</h2>
    <p class="wallet-terms-updated">
      <strong>Draft.</strong> Last updated {{ lastUpdated }}.
    </p>
    <h3>1. What the wallet is</h3>
    <p>
      The Hashu.me wallet at app.hashu.io is free, open-source software
      published by Pembroke Creative, LLC, a Texas limited liability company
      ("we"). It runs entirely in your browser, has no accounts, and needs no
      sign-up. By using it, you agree to these terms.
    </p>
    <p>
      Hashu.me started as a fork of the open-source Cashu.me wallet. It is not
      made, endorsed, or supported by Cashu.me or its developers.
    </p>
    <h3>2. The wallet is not a seller</h3>
    <p>
      <strong
        >The wallet sells nothing, takes no payments, and holds nothing for
        you.</strong
      >
      When you buy, redeem, pause, stop, swap, or claim through the wallet, you
      are dealing with the mine, mint, or pool you chose, under its own terms.
      The wallet only sends the requests you make, or the ones you set it to
      make for you.
    </p>
    <ul>
      <li>
        <strong>Hashu's own mine</strong> is at mine.hashu.io (mint.hashu.io is
        an older address for the same mine). Its Hashrate Service and Supplier
        Terms are at
        <a href="https://mine.hashu.io/terms/" target="_blank" rel="noopener"
          >mine.hashu.io/terms/</a
        >.
      </li>
      <li>
        <strong>Supplier mines</strong> at names like alice.hashu.io sell hashes
        from independent miners, who are the sellers of their vouchers.
      </li>
      <li>
        <strong>Other mines and mints</strong> are run by others. We do not
        check, endorse, or control them.
      </li>
    </ul>
    <h3>3. Hash vouchers</h3>
    <p>
      The wallet's main job is to hold Chaumian hash vouchers: Cashu tokens
      counted in TiH (2<sup>40</sup> SHA-256 hashes). A voucher can only be
      redeemed for hashing, pointed at the pool and worker you choose. It is not
      money, not bitcoin, and not a claim on bitcoin. Hashu never pays out sats
      for vouchers.
    </p>
    <p>
      The wallet can show the same hashes in other units, such as PiH,
      TH/s-hours, or watt-hours and joules. Those are display conversions, using
      figures the mine states (such as its J/TH); the voucher is always the
      hashes. A mine's stated figures may be wrong or out of date.
    </p>
    <h3>4. Epochs and expired vouchers</h3>
    <p>
      A mine may date its vouchers to an epoch. Once an epoch ends, the wallet
      no longer counts that epoch's vouchers as redeemable. What an ended-epoch
      voucher is still worth is set by the mine's terms: for Hashu's mine, it
      can be swapped 1:1 for current-epoch vouchers, or exchanged for a share of
      the ehash the mine earned by mining those hashes into a pool.
    </p>
    <p>
      The wallet's "Expired epochs" setting (Decide later, Auto-claim ehash, or
      Auto roll forward 1:1) only decides which of those requests the wallet
      sends for you, and when. Results depend on the mine and the pool.
    </p>
    <h3>5. Hashpool, pools, and sat mints</h3>
    <ul>
      <li>
        <strong>Hashpool.</strong> The wallet adds Hashpool's mint
        (mint.hashpool.dev) and a Hashpool pool card by default; you can remove
        them. Hashpool is run by others. Its ehash, and any conversion of ehash
        to sats ("Convert to sats", "Auto-convert to sats"), is between you and
        Hashpool. Hashu does not issue ehash for Hashpool, and does not pay
        sats.
      </li>
      <li>
        <strong>Pool cards</strong> read public statistics from pools such as
        OCEAN, Braiins Pool, and Rigly, using the worker names, accounts, and
        payout addresses you enter. Pools are run by others.
      </li>
      <li>
        <strong>Sat mints.</strong> The wallet can also hold ordinary Cashu
        tokens from any mint you add. Those mints are run by others.
      </li>
      <li>
        <strong>Automatic features.</strong> Auto mine, auto-convert, and
        auto-claim act on your settings, only while the app is open, and may
        fail or run late.
      </li>
    </ul>
    <p>
      If a mine, mint, or pool shuts down or refuses to honour its tokens, the
      wallet cannot recover them.
    </p>
    <h3>6. Your keys, your vouchers</h3>
    <ul>
      <li>
        <strong>Back up your wallet.</strong> Vouchers, the seed phrase,
        history, shares the wallet keeps for your redemptions, pool settings,
        and messages to mines are stored in your browser, not on our servers.
        Clearing site data, losing the device, or losing the seed phrase can
        lose your vouchers for good.
      </li>
      <li>
        <strong>Vouchers are bearer items.</strong> Anyone with your seed phrase
        or a copy of a voucher can spend it.
      </li>
      <li>
        <strong>We cannot help recover them.</strong> We never see your seed
        phrase or tokens, so we cannot restore, freeze, or replace anything you
        lose.
      </li>
    </ul>
    <h3>7. Privacy</h3>
    <ul>
      <li>
        <strong>Who the wallet talks to.</strong> The mines and mints you add
        (including Hashpool's), the pools whose cards you add, Nostr relays (for
        mine profiles and messages), Coinbase for the bitcoin price, and
        mempool.space for on-chain lookups. Each of them can see your IP address
        and what you ask it for, including any bitcoin address the wallet looks
        up. The wallet's Nostr key is derived from your seed phrase.
      </li>
      <li>
        <strong>What we see.</strong> The server that delivers the app sees your
        IP address while it sends you the app's files, but keeps no log of
        visits. The wallet has no analytics or ad trackers. Notifications are
        made on your device; nothing is sent to us.
      </li>
      <li>
        <strong>The mine's records</strong> (redemptions, shares, messages) are
        covered by that mine's terms, not these.
      </li>
    </ul>
    <h3>8. Acceptable use</h3>
    <p>
      Use the wallet only where it is legal for you, and not if you are on a US
      or UN sanctions list. Do not use it to forge, replay, or double-spend
      tokens, or to attack a mine, mint, or pool.
    </p>
    <h3>9. No warranty and limited liability</h3>
    <p>
      The wallet is experimental and provided "as is" and "as available",
      without warranties of any kind. To the extent the law allows, we are not
      liable for lost tokens or vouchers, a mine's, mint's, or pool's failure,
      bugs, automatic features that run or fail to run, or any indirect or
      consequential loss. Because the wallet is free, our total liability for
      any claim is limited to [US$50].
    </p>
    <h3>10. Licence, changes, and disputes</h3>
    <p>
      The wallet's code is open source under the MIT license, which keeps
      Cashu.me's original copyright notice. You may run your own copy; these
      terms do not cover copies others host. We may update these terms by
      posting a new version with a new date. Texas law, and the dispute and
      arbitration terms in section 10 of Hashu's Hashrate Service and Supplier
      Terms, apply to these terms too.
    </p>
    <h3>11. Contact</h3>
    <p>
      Questions about these terms, and arbitration opt-outs: terms@hashu.io.
      Security reports: security@hashu.io. Everything else: hello@hashu.io. Last
      updated [DATE] (draft).
    </p>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";

/** Date these terms last changed; shown at the top. */
export const WALLET_TERMS_UPDATED = "[DATE]";

export default defineComponent({
  name: "WalletTermsText",
  setup() {
    return { lastUpdated: WALLET_TERMS_UPDATED };
  },
});
</script>

<style scoped>
.wallet-terms {
  text-align: left;
}
.wallet-terms-title {
  font-size: 1.1rem;
  font-weight: bold;
  line-height: 1.4;
  margin: 0 0 4px;
}
.wallet-terms h3 {
  font-size: 0.95rem;
  font-weight: bold;
  line-height: 1.4;
  margin: 16px 0 6px;
}
.wallet-terms p,
.wallet-terms li {
  font-size: 0.82rem;
  line-height: 1.5;
  color: #c6c6c6;
}
.wallet-terms ul {
  padding-left: 18px;
  margin: 0 0 8px;
}
.wallet-terms li {
  margin-bottom: 6px;
}
.wallet-terms a {
  color: inherit;
  text-decoration: underline;
}
</style>
