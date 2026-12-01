# Stock Cashu.me against a Hashu mine

Hashu vouchers are ordinary Cashu tokens, so wallets that aren't ours will hold them. These tests run **upstream Cashu.me** ([cashubtc/cashu.me](https://github.com/cashubtc/cashu.me), unmodified) against the same real Hashu mine as `specs/hashu-mine.spec.ts`. Epochs are on, as on the live mine. The tests catch it when a change to Hashu breaks how a stock wallet adds the mine, buys, receives and sends hashes, or how it fails on what Hashu doesn't offer.

| Check                   | Expected in stock Cashu.me                                                                    |
| ----------------------- | --------------------------------------------------------------------------------------------- |
| Add the mine            | Named by its NUT-06 name; balance `TIH 0.00` (a three-letter unit is formatted as a currency) |
| Buy under the minimum   | The mine's reason (`between 1024 and …`)                                                      |
| Buy over Lightning      | Balance `TIH 2,048.00`                                                                        |
| Receive a token         | Swapped and counted                                                                           |
| Send                    | Ecash only: the mine declares no bolt11 melt, so no Lightning option                          |
| Pay a Lightning invoice | "None of your mints support BOLT11 invoices", nothing spent                                   |
| Future-epoch voucher    | Refused and kept; received once its epoch starts                                              |
| Epoch change            | Old-epoch vouchers still count and send; old-epoch tokens convert 1:1                         |

Known defect, kept as a `test.fail`: the refusal of a future-epoch voucher reads as cashu-ts's internal `StaleKeysetError`. The mine should say when the epoch starts.

## Run

```bash
git clone https://github.com/cashubtc/cashu.me upstream-cashu-me
git -C upstream-cashu-me checkout "$(cat test/e2e/stock/cashu-me.ref)"
(cd upstream-cashu-me && npm ci && npm run build)
E2E_HASHU_EPOCHS=true npm run test:e2e -- --config playwright.stock.config.ts
```

`E2E_HASHU_EPOCHS=true` starts the compose mine with epochs on. Its chain tip is `test/e2e/hashu/chain-tip.mjs`, which `run.mjs` starts, and the tests move the tip to rotate an epoch. The rotation takes about a minute, because the mine reads the tip once a minute.

CI: `.github/workflows/stock-cashu-me.yml` runs on every pull request and push against the pinned commit in `cashu-me.ref`. A nightly run also tests upstream main, and that run only reports.
