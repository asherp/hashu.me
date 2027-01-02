# Changelog

What wallet users see in Settings > About > What's new. One entry per PR,
newest first: `- #<PR> <headline>`, then up to three indented `  - <detail>`
bullets. Keep it short and user-facing. Versions come from git; a merge
with no entry here shows its PR title instead.

- #341 Hashpool redemptions skip the new-key wait
  - The mine mines to its own Hashpool key and passes the ehash on

## 2027.01.02.2

- #379 Mine card: no ETA
- #374 Operator app: Energy card shows a rig's own `jth=` / `w=` figure
  - Greyed in the box; a typed figure wins
- #378 Operator app: price grid fits 12 columns on phones; every cell rent plus own rigs' hashes at hashprice; Sells column (each size's price), targets past Finish within faded; Finish within slider (1 min to 24 h); base rigs note says best value; Prices tab grid shows what customers pay, Rentals grid what it costs; own rigs at the mine's rig price

## 2027.01.02.1

- #376 Operator app: rental cost by order size and finish time
  - On Rentals, from the mine's live listing

## 2027.01.01.9

- #373 Checkout link opens the invoice in set-up wallets
  - Shows the mine's terms first if they're due
- #372 Operator app: set how soon rentals finish each redemption

## 2027.01.01.8

- #370 Buy from a mine's website in the wallet
  - New buyers skip setup until after buying
  - "Finish setup" backs up the seed and picks a pool
- #369 Mines show available hashrate; ETA counts rigs they'd rent
- #368 Operator app: renting card counts rentals placed auto / manual
- #367 Operator app: price from what Automatic renting would rent
  - Mines that price by order size show "from" the cheapest price, and a row per size on mine details
  - Buying charges each amount its size's price

## 2027.01.01.7

- #365 Redeem no longer warns about the mine's rental ending

## 2027.01.01.6

- #363 Operator app: running rentals say if they're connected

## 2027.01.01.5

- #361 Operator app: renting card can go back to the mine's password
- #360 Operator app: rentals say who placed them, Auto or Manual
- #359 Buy screen amounts follow Auto scale; unit button removed

## 2027.01.01.4

- #357 Operator app: Sales shows hashprice, last 24 h and all time

## 2027.01.01.3

- #355 Operator app: For sale counts the rental budget with Auto purchase on
- #353 Back on Settings no longer returns to Units
- #352 Operator app: renting card says base rigs are optional

## 2027.01.01.1

- #345 First buy or redemption at a mine asks you to agree to its Terms of Service
- #348 Operator app: automatic renting sets a daily budget
  - Half keeps base rigs running, each twice the one before
  - Says when waiting redemptions need a bigger budget
- #349 Share timeline no longer jumps back when the finish time moves

## 2026.12.31.3

- #344 History shows unpaid invoices as Unpaid or Expired
- #343 Pool picker shows Hashpool by name only

## 2026.12.31.2

- #334 Redeem sheet warns that Hashpool doesn't pay a new key's first 5 min
- #340 Waiting redemptions show only when they start
  - No "about" in time estimates
- #339 Operator app: Rentals tab
  - MiningRigRentals (with automatic renting) and NiceHash sections
  - Rent shows the cost, a second tap rents
- #338 Sindarin shows as Elvish (Sindarin) in Vouchers as words
- #337 Auto mine waits while a redemption is running
- #336 Redeem sheet: Change pool sits between Pause and Stop
  - No Close button or "keeps mining" note
  - Stop confirm: Continue or Stop

## 2026.12.31.1

- #333 Pending voucher: swipe between QR code and words
  - Tap a dot to switch; Copy copies what shows
  - Pick the words' language in Settings > Language
- #330 Redeem ETAs follow how the mine shares rigs
  - Running redemptions show the mine's finish time
- #332 Glossia 0.8 (voucher words unchanged)
- #325 Operator app: rigs named by their MRR rental
  - Shows measured of rented TH/s
- #331 Assumed efficiency: only the efficiency shows \*
  - Amounts and power no longer marked
- #329 Hashpool ehash is collected whichever tab is open
  - Refresh and a finished redemption collect too
- #328 Auto mine switch sits in the mine box on the buy screen
- #326 Auto mine switch on the buy screen
  - On before paying: the purchase mines to your Primary pool

## 2026.12.30.4

- #324 Operator app: each connection on the hashrate chart; spans up to 30 days
  - Rentals sharing a worker show as mrr, mrr #2…
- #323 Speed button shows only when replaying
  - Hidden at Live, where it looked like a hashrate boost
- #322 Energy units assume 17 J/TH where a mine states none
  - Marked \*; change or clear it in Units
- #321 Operator app: Sales has its own tab
  - "Sales on" switch moved there
- #318 Redeem time: at least the mine's 5 min run
  - Small amounts no longer show seconds

## 2026.12.30.3

- #319 Hashpool card: ehash per key, TiH sent per worker
  - Totals and all-time ehash per key on its details

## 2026.12.30.2

- #316 Operator app lists sales
  - Last 24 h take vs rentals' daily cost
- #314 Redeem to pool says it keeps mining if you close it.

## 2026.12.30.1

- #313 Buy shows when to redeem
  - Near an epoch's end, the next epoch is bought
- #312 Operator app: price hashes from rental cost + markup.

## 2026.12.29.2

- #310 Operator app: Back up now.

## 2026.12.29.1

- #308 Operator app shows the last backup.
  - Alerts when a backup failed or none in 36 hours.
- #307 Worker name help is behind a ? on Redeem to pool.
  - Worker password and Pool setup guide left Redeem to pool.
  - The card's password still goes along; the guide is under Add pool.
- #306 Redeem to pool follows your pool cards.
  - Worker comes from the pool's card; backups follow card order.
  - The ended-epochs note is gone.

## 2026.12.28.2

- #301 Settings > Sounds: volume for share notes and chimes.
  - "In other apps" is now "Play over other apps".
- #302 Tap Stop to see when you can stop.
  - "Shares in this wallet" is now "Shares".
- #303 With Auto scale on, pool amounts use the unit that fits them.
- #300 Settings > Sounds: pick an instrument for share notes.
  - Tone, Marimba, Bell, Kalimba, Pluck, Glass, Drop, Chip or Pad.
- #299 Replay speed is off while the timeline is at Live.

## 2026.12.28.1

- #297 Dragging the timeline plays one chime too, not every note.
- #295 A jump on the timeline plays one chime of the shares it skipped.
  - In your chime style; backwards going back, so rising falls.
  - Settings > Sounds: spacing between notes and between chime notes.
  - Starts with the first share to arrive; a tap on a phone jumps too.
- #296 Replay speed carries over to every redemption.
- #294 After the browser clears the wallet, hashes come back from your seed on their own.
  - The History copy also keeps your luckiest shares, as many as fit.
- #293 Warns when the wallet can't save, as when the phone is full.
- #292 History comes back on its own after the browser clears it.
  - The wallet keeps a second copy of History outside its database.
  - Automatic backup adds the file's History back before rewriting it.
  - It says when it stopped saving, so you can choose the file again.
- #291 The data-cleared warning says when it happened.
  - And whether storage was protected then.
- #290 Replay works again after opening another redemption.
- #289 A replay that plays to the end chimes too.
- #288 Replay speed button: 1×, 2×, 4× … 64×.

## 2026.12.27.1

- #285 Jumping or dragging to the end plays the notes, then the chime.
  - After a jump or drag, playback waits for the shares and notes to finish.
  - Every share's note plays, 60 ms apart and full length.
- #286 Redeem shows the amount as bits while you pick it.
- #283 Share notes play as a quick run when you jump on the timeline.
  - Dragging back plays them in reverse.
  - A finished redemption chimes when opened or jumped to its end.
- #282 Share timeline stays at the end of a finished redemption.
- #281 A finished redemption plays its luckiest shares as a chime.
  - Settings > Sounds: Rising, Lucky sequence or Unique luckiest.
- #280 Sounds has its own row in Settings.

## 2026.12.26.2

- #278 Add pool asks for a worker and password.

  - API token moved to the pool card's settings.

- #276 Share notes only for shares you see cross.
  - Settings > Pools: keep playing in other apps (on by default).

## 2026.12.26.1

- #273 Shares play notes as they land.
  - Speaker button by the share timeline; off by default.
  - Harder hashes play higher, on one scale for every rig.

## 2026.12.25.3

- #271 Delete wallet asks whether to back up first.
  - Password optional.
- #270 Backup files leave your seed out.
  - Add it behind a password if you want.
  - Automatic backup to a file you pick (Chrome, Edge).

## 2026.12.25.2

- #267 Restore with seed brings back redemptions.
- #266 Wallet backup includes shares.
  - Restore from file brings them back.
  - Mined shares is now Export shares.
- #265 History fills the screen.
  - More rows per page, less empty space.

## 2026.12.25.1

- #263 Warns when the browser cleared the wallet's data.
  - Settings > Backup & Restore shows if storage is protected.
- #262 Restore from file in Settings > Backup & Restore.
  - Pick history, settings or mined shares.
  - Adds what's missing; your hashes stay.

## 2026.12.24.1

- #259 Pools a mine doesn't redeem to are left out of the pool list.
  - Another pool: message the mine. Wallet terms updated to match.

## 2026.12.21.1

- #246 Redeem says "Miners offline" instead of "Unit unsupported".
- #255 No Live chip once delivery is done.
- #257 New wallets start with Hashpool as the pool (no sign up, daily payouts).
  - Pool step now comes after mines.

## 2026.12.20.3

- #253 Menu items open after an update (pool card Settings).
- #252 Prices auto scale up to at least 1 (617 sats/EiH, not 0.588 msat/TiH).

## 2026.12.20.2

- #250 Words dialog: one line, no underline note.
- #245 Set an assumed efficiency in Units for mines that state none.
  - Figures from it get an asterisk; tap the efficiency chip to see why.

## 2026.12.20.1

- #244 Small sat estimates show decimals (≈ 4.54 sat).
- #243 Pausing keeps the timeline at now; the finish moves later.
- #242 Send has a slider; its steps keep vouchers short.
- #241 Voucher words are plain text, no underlines.
  - Sent vouchers use the fewest proofs: shorter words and QR.

## 2026.12.19.1

- #239 Share timeline is always there; drag it to replay.
  - Live greys out in the past; tap it for now.

## 2026.12.18.1

- #237 Replay works while the redemption is still running.
  - The timeline runs to its estimated finish.
- #236 Luckiest share has a ? that says how often one turns up.
- #235 Dragging the replay sends every share you pass, as you drag.
  - Forward: across in order; back: they fly back.
- #234 Units: pick Binary, Decimal or Energy.
  - Speeds follow the system.
  - Each keeps its own unit and Auto scale.
- #233 Swipe right from the left edge to open the menu.
  - Units moved into the menu.

## 2026.12.17.1

- #230 Pool cards show their place in the order: 1 where redemptions go, then backups.
  - Replaces the Primary and Backup chips.
- #231 Audit has a ? that says why it passed or failed.
- #225 Replay a redemption's shares.
  - Replay under the share bar plays them in real time.
  - Drag the timeline to any moment; dragged back, shares fly back.
  - Shares get one Audit row: Passed or Failed; tap for details.
- #229 Burger menu stays on screen when you scroll.
- #228 Tap the version in the menu for What's new.
  - The commit under it links GitHub.
- #227 Hashpool's Payouts option is "Sync Hashpool shares".
  - Sync icon; the sheet it opens has the same title.
- #226 Mines buttons are Receive and Send again.
  - Receive: Receive hashes, Buy with Lightning.
  - Send: Mine to pool, Transfer hashes.
- #224 Operator app shows the mine's version.
  - Overview > Mine > Version, tap to copy.

## 2026.12.16.5

- #222 Acquire and Expend, build age, version in errors, faster share bits.
  - Mines buttons are Acquire (Receive hashes, Buy with Lightning) and Expend (Mine to pool, Transfer hashes).
  - Share bits step 70 ms per digit; only digits that change take a step, and the delivered side adds digit by digit as each share lands.
  - Version shows build age ("Built 3 h ago"), not the date.
  - Errors show the wallet version.
  - Receiving from a mine saved by its .onion moves it to its domain, then reopens the token.

## 2026.12.16.4

- #218 Mines added by .onion take their tokens.
  - Saved under the mine's own domain; the onion stays the route.
  - Wallets that saved the onion switch over on start.

## 2026.12.16.3

- #216 Details for each change.
  - Bullets say what changed.
  - Each change links to its PR.

## 2026.12.16.2

- #215 Hashpool swaps in History.
  - Convert to sats shows as Swap.
  - Swap for hashrate shows as Swap, not Received.
  - Shows what was given up.

## 2026.12.15.4

- #213 Plainer What's new.

## 2026.12.15.3

- #212 What's new after each update.
  - Badge in the header after an update.
  - Also in Settings > About.
  - New changes are marked New.

## 2026.12.15.2

- #211 Swap confirm names the pool.
  - "matching the work done at Hashpool", not its mint address.

## 2026.12.15.1

- #210 See when a backup pool gets your redemption.
  - Redeem sheet, mine card and chip show the pool doing the work.
  - The notice gives the mine's reason.

## 2026.12.14.11

- #209 Expired epochs pay ehash.
  - No more 1:1 roll forward for sealed epochs.
  - Claims take what the ehash covers; the rest keeps being mined.
  - Wallet terms updated.

## 2026.12.14.9

- #207 Shorter Swap for hashrate confirm.
  - Swap confirm is one line.
  - New mining key confirm cut to three sentences.

## 2026.12.14.8

- #204 Wallet terms.
  - Hashu.me's own terms replace Cashu.me's.
  - In onboarding and Settings > About > Terms.

## 2026.12.14.7

- #205 Simpler Redeem sheet. Luckiest share.
  - Less text while a redemption is open.
  - Hardest share is now Luckiest share: how often one that hard turns up.

## 2026.12.14.6

- #202 Calendar version numbers.
  - Versions read YYYY.MM.DD.N.

## 2026.12.14.5

- #206 Pool settings live on pool cards.
  - Top card is your primary pool, the next ones are backups.
  - Settings > Pool keeps payout xpub, unencrypted pools and Hashpool.

## 2026.12.14.4

- #203 Card settings from each card's ⋮ menu.
  - ⋮ opens Settings or Details.
  - Expired epochs choice per mine.
  - Workers and Hashpool auto-convert moved to card settings.

## 2026.12.14.3

- #201 Moved mines are found at start.
  - No need to open a mine first.

## 2026.12.14.2

- #200 Ended epochs no longer count toward balance or Redeem.
  - Balances show only what you can redeem.
  - Max is a button.
  - Swap to current epoch.

## 2026.12.14.1

- #194 Saved mines follow their new address.
  - mint.hashu.io moves to mine.hashu.io with balance and history.
  - Only when the mine's signed listing says so.

## 2026.12.13.4

- #199 Claim ehash or roll forward expired epochs.
  - Buttons under each expired epoch.
  - Expired epochs choice: Decide later or Auto-claim ehash.

## 2026.12.13.3

- #198 Expired vouchers convert when no ehash is left.
  - Being mined: wait for the ehash.
  - Released epochs: claim the ehash first.

## 2026.12.12.15

- #195 Hashpool: Convert to sats, Swap for hashrate.
  - Auto-convert to sats runs whenever the app is open.
  - Clearer button names.

## 2026.12.12.13

- #192 Hashprice per TiH and hashcost in sats/kWh.
  - Hashcost = hashprice ÷ the mine's stated efficiency.
  - Power on its own row in mine details.

## 2026.12.12.12

- #191 Mine efficiency chip.
  - J/TiH or J/TH, as the operator states it.

## 2026.12.12.11

- #190 Epoch rows show when they end or begin.
  - "Current epoch, ends in 5 hours".
  - "Begins Dec 15".

## 2026.12.12.10

- #189 Cleaner pool cards.
  - Accepted amount right-aligned, no border.

## 2026.12.12.9

- #188 Energy amounts scale to fit.
  - 4.42 MJ, not 4,422 kJ.

## 2026.12.12.7

- #186 Energy figures hold while rigs are idle.
  - Keeps the mine's last stated J/TH.
  - "0 MJ of 0.552 MJ delivered".

## 2026.12.12.6

- #185 Energy units: Wh, J and W.
  - Wh and J as hash units, W as speed units.
  - Converted at the mine's stated J/TH; hashes when none.

## 2026.12.12.4

- #183 Reorder pool cards with an up arrow.
  - Replaces drag. The top card is Primary.

## 2026.12.12.3

- #182 Live chip on the Redeem sheet.
  - Shows while shares stream live. Tap to learn more.

## 2026.12.12.2

- #180 Pools tab shows what the pool holds.
  - Lifetime accepted work moves to the second page.

## 2026.12.12.1

- #181 Open redemptions on the mine card.
  - Shown without expanding the card.
  - "Redeeming 20 PiH at Braiins Pool" under the balance.
  - Message moved next to the mine name.

## 2026.12.11.9

- #179 Auto mine toggle moved left.

## 2026.12.11.8

- #178 Stop turns off Auto mine; lost change restored.
  - Stopping keeps the change in your wallet.
  - Change the mine left out is recovered.

## 2026.12.11.7

- #177 Future epochs count down.
  - Date, then hours, then 10-minute steps.

## 2026.12.11.5

- #175 Reach mines over Tor.
  - Tor Browser uses a mine's .onion address.
  - Same card and balance.

## 2026.12.11.4

- #158 Buttons fit each tab.
  - Mines: Buy and Mine.
  - Pools: shares, mining and payouts.

## 2026.12.11.3

- #170 Fresh payout address for each new worker.
  - From your payout xpub, never reused.

## 2026.12.11.2

- #173 Auto mine. Block unencrypted pools.
  - Auto mine redeems current-epoch hashes to your primary pool.
  - Settings > Pool: Allow, Warn or Block unencrypted pools.

## 2026.12.11.1

- #172 Shares land without delay.

## 2026.12.10.3

- #174 Sent to pools moved into Accounting.
  - Backup shows when you last backed up.

## 2026.12.10.2

- #171 Finished redemptions name the pool.
  - "Mined 3.94 PiH at Braiins Pool".

## 2026.12.10.1

- #167 Add and remove workers on pool cards.
  - Rigly: add a payout address.
  - Hashpool: New mining key.
- #165 Accounting page.
  - Realized price per pool in the menu.
- #169 Share bar updates at once.
