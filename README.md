<div align="center">
  <img src="icon-round.png" alt="Hashu logo" width="120" />

# Hashu.me

**A mining wallet.**

[![Build](https://github.com/asherp/hashu.me/actions/workflows/build.yaml/badge.svg)](https://github.com/asherp/hashu.me/actions/workflows/build.yaml)
[![Tests](https://github.com/asherp/hashu.me/actions/workflows/test.yml/badge.svg)](https://github.com/asherp/hashu.me/actions/workflows/test.yml)
[![Coverage](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/asherp/hashu.me/badges/coverage.json)](https://github.com/asherp/hashu.me/actions/workflows/test.yml)
[![Wallet E2E](https://github.com/asherp/hashu.me/actions/workflows/wallet-e2e.yml/badge.svg)](https://github.com/asherp/hashu.me/actions/workflows/wallet-e2e.yml)
[![Stock Cashu.me](https://github.com/asherp/hashu.me/actions/workflows/stock-cashu-me.yml/badge.svg)](https://github.com/asherp/hashu.me/actions/workflows/stock-cashu-me.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE.md)

[Live wallet](https://app.hashu.io) &middot; [Hashu mine](https://github.com/asherp/hashu) &middot; [Upstream Cashu.me](https://github.com/cashubtc/cashu.me)

</div>

---

## About

Hashu.me is a Cashu wallet that connects mines, pools, and mints. A [Hashu](https://github.com/asherp/hashu) mine sells vouchers redeemable for live hashrate. When redeemed, the Hashu mine's proxy redirects hashrate to your pool of choice.

The default pool is [Hashpool](https://github.com/vnprc/hashpool), which needs no sign-up and pays out daily.

Hashu.me is a fork of [Cashu.me](https://github.com/cashubtc/cashu.me), the open-source Cashu web wallet. Everything Cashu.me does still works: sat mints, Lightning, Nostr, P2PK, seed backup and the rest. Hashu.me adds hashes, mines, pools and an operator app on top. It also adds resiliency through test coverage, including the multi-unit UX needed for hashrate accounting. It runs at [app.hashu.io](https://app.hashu.io).

In the UI a Hashu server is called a **mine**. "Mint" stays the Cashu technical term, and the Mints section is for ordinary sat mints.

## What Hashu.me adds

### Hashes and units

- **Chaumian hash vouchers** in the unit TiH, with TiH as the default unit for a Hashu mine
- **Units page** (Settings > Units): show amounts as TiH, PiH, EiH, THh, PHh, THd or PHd, with Auto scale on by default, a converter and rig examples
- **Prices** in msat/PiH from the mine
- **Icons and labels**: the Hashu cup for hashes, a pickaxe for redemptions and mining, a bolt for Lightning; History rows say Mined, Purchased, Received, Sent or Paid

### Buying hashes

- **Lightning**: an amount slider in your display unit, a 1 PiH minimum, sats on the invoice and the mine's supply for sale
- **On-chain bitcoin**: buy TiH with an on-chain payment when the mine offers it
- **Sats from a Hashpool mine**: a one-way buy of hashes with sats held at another mine

### Redeeming to pools

- **Redeem to the mine's listed pools** over Stratum: pick a saved pool, set the amount with a slider, see the ETA, and test the pool before paying. Unencrypted pools get a warning, and Braiins is reached over TLS
- **Redemption tracking**: progress, hashes by pool, and what happened when a redemption finished
- **Control a redemption**: stop, pause, resume, or move it to another pool
- **Fallback pools** for when the main pool is down
- **Pool cards** for OCEAN, public-pool and Braiins, showing the TiH sent to each pool
- **Burger menu** with TiH sent to each pool, and settings behind a gear

<p>
  <img src="docs/screenshots/redeem.png" alt="Redeem to pool" width="200" />
  <img src="docs/screenshots/redeem-waiting.png" alt="Redemption waiting for shares" width="200" />
  <img src="docs/screenshots/redeem-live.png" alt="Redemption delivering shares" width="200" />
</p>

#### Proof of work

The wallet checks the shares the mine produced for each redemption and stores them as proofs: shares held, luckiest share, and an audit that passes or fails.

Each mine's details page has a Reliability section: work delivered, redemptions finished, and a link to the mine's hourly record of its hardest shares, timestamped on Bitcoin with OpenTimestamps.

<p>
  <img src="docs/screenshots/redeem-audit.png" alt="Finished redemption with share audit" width="200" />
</p>

### Accounts

- An **Accounts** tab with three sections, **Mines**, **Pools** and **Mints**, each with its own Add and Discover
- Mines are named by their domain (e.g. `mine.hashu.io`), with the self-reported name only as a secondary label, so a mine can't pass itself off as another
- A mine card with a Message button, ETA, and a per-epoch breakdown
- **Sat and msat combined**: when one mint holds both, they show as one sats balance, exact to the msat, with fiat; Send spends from whichever holds more

<p>
  <img src="docs/screenshots/mines.png" alt="Mines tab" width="200" />
  <img src="docs/screenshots/pools.png" alt="Pools tab" width="200" />
</p>

### Epochs

- **Epoch keysets**: balances broken down by epoch, with an epoch picker when buying (current epoch by default)
- **Future-epoch vouchers**: send and receive them in the wallet, which keeps each voucher's keyset on receive

### Hashpool integration

- Show [Hashpool](https://github.com/vnprc/hashpool) ehash balances as mining shares, per epoch
- Mine into a Hashpool mine from the wallet and collect the shares
- Redeem Hashu vouchers to a Hashpool mine, with the shares coming back to this wallet
- Convert ehash to sats at the pool, with auto collect and auto convert settings

Hashu itself never pays out sats. Sats leave through the pool.

### Messages and sharing

- **Mine messages** over Nostr DMs (NIP-17): receive hashes a mine sends, with "Already claimed" for ones already received
- **Glossia words**: show a voucher or payment request as Glossia words

### Hashu Operator (second app)

The same repo also builds **Hashu Operator**, a separate PWA for mine operators and supplier mines. It has its own routes (`src/operator/`), manifest and output folder, and is served on its own origin, so operator sign-ins never share storage with the wallet's vouchers.

It covers fixed price or market price plus markup, adding workers, a hashrate chart per rig, and copying the mine URL and Stratum address.

```bash
npm run dev:operator      # http(s)://localhost:8081
npm run build:operator    # dist/operator
```

Operator mines sign in with the mine's operator user and password (`POST <mine>/operator/api/session`, a bearer token); supplier mines with their dashboard key. The hashu caddy image serves it at `HASHU_OPERATOR_APP_DOMAIN`.

## Testing beyond upstream

Hashu.me tests more than upstream Cashu.me does:

- **Measured unit test coverage**: CI measures line coverage with Vitest on every push and pull request, publishes it as the Coverage badge above, and fails a pull request that lowers it. Wallet coverage is about 55% today.
- **End-to-end tests against a real Hashu mine**: the Playwright suite runs the wallet against a Hashu mine in Docker (`test/e2e/specs/hashu-mine.spec.ts`), including an epochs job. CI shards the browser suite and tests the built app.
- **Stock Cashu.me compatibility**: a CI job runs unmodified upstream Cashu.me against a Hashu mine with epochs on, so a Hashu change can't silently break how other Cashu wallets hold, buy and send hashes. A nightly run also checks upstream main. See [test/e2e/stock/README.md](test/e2e/stock/README.md).

## Quick start with Docker

```bash
git clone https://github.com/asherp/hashu.me.git
cd hashu.me
docker compose up -d
```

Access the wallet at http://localhost:3000, or serve it behind a reverse proxy (see [Self-hosting](#self-hosting-behind-a-reverse-proxy)). In production, the hashu caddy image bakes in Hashu.me main and serves it at app.hashu.io.

## Development

**Requirements:** Node.js >= 22.4 and npm.

```bash
npm install
npm run dev
```

### Common commands

| Command                  | Description                                                          |
| ------------------------ | -------------------------------------------------------------------- |
| `npm run dev`            | Start the dev server (hot reloading, error reporting)                |
| `npm run dev:operator`   | Start the Hashu Operator dev server                                  |
| `npm run build:operator` | Hashu Operator production build, output in `dist/operator`           |
| `npm run build:pwa`      | Production PWA build, output in `dist/pwa`                           |
| `npm run build`          | SPA production build                                                 |
| `npm run build:electron` | Desktop app build                                                    |
| `npm test`               | Run unit tests with Vitest (watch mode)                              |
| `npm run test:ci`        | Run unit tests once (CI mode)                                        |
| `npm run test:coverage`  | Unit tests once, with line coverage                                  |
| `npm run test:e2e`       | End-to-end tests: boots a Hashu mine and test mints, runs Playwright |
| `npm run lint`           | Lint with ESLint                                                     |
| `npm run format`         | Format all files with Prettier                                       |
| `npm run checkformat`    | Check Prettier formatting without writing                            |
| `npm run i18n:check`     | Verify non-English translations are in sync with the English source  |

### Testing

Unit tests use [Vitest](https://vitest.dev/). To run a single test file:

```bash
npx vitest src/path/to/test.ts
```

End-to-end tests use [Playwright](https://playwright.dev/) against a local test stack started via Docker Compose: a real Hashu mine plus the upstream CDK test mints with a Lightning backend. See [test/e2e/README.md](test/e2e/README.md) for sharding, built-app runs and videos, and [test/e2e/stock/README.md](test/e2e/stock/README.md) for the stock Cashu.me checks.

```bash
# Full run: brings the stack up, runs the tests, tears it down
npm run test:e2e

# Or manage the stack yourself and run Playwright directly
npm run test:e2e:stack:up
npm run test:e2e:playwright
npm run test:e2e:stack:down
```

## Mobile & desktop

Like upstream, Hashu.me can ship as native apps via [Capacitor](https://capacitorjs.com/) (Android & iOS) and Electron (desktop).

```bash
# Build the web assets, then sync them into the native projects
npm run build:pwa
npx cap copy
npx cap sync

# Open the native projects
npx cap open android
npx cap open ios
```

Regenerate app icons and splash screens after changing `icon.png`:

```bash
npx capacitor-assets generate
```

For the desktop app: `make electron` starts an Electron dev build, `npm run build:electron` produces a production build.

## Project structure

```
src/
  components/   Vue components (dialogs, mine management, pools, QR, ...)
  pages/        Route pages (wallet, restore, mint details, settings)
  stores/       Pinia stores — the core business logic (wallet, mints, proofs, ...)
  boot/         Quasar boot files (app initialization)
  i18n/         Translations (en-US is the source of truth)
  js/           Shared helpers (hash units, account kinds, sat units, ...)
  operator/     Hashu Operator app (routes, pages, components)
src-pwa/        Service worker & PWA manifest
src-electron/   Electron main/preload scripts
public-operator/ Hashu Operator icons and manifest assets
glossia-wasm/   Glossia word encoder (WebAssembly)
test/e2e/       Playwright e2e tests, Docker test stack, stock Cashu.me checks
```

See [AGENTS.md](AGENTS.md) for architecture details and coding conventions.

## Self-hosting behind a reverse proxy

The app is a single-page application using Vue Router in history mode, so your web server needs a fallback to `index.html` to allow page refreshes. It should also send proper headers for the service worker. Example `Caddyfile`:

```
# CORS snippet by https://kalnytskyi.com/posts/setup-cors-caddy-2/
(cors) {
  @cors_preflight method OPTIONS
  @cors header Origin {args.0}

  handle @cors_preflight {
    header Access-Control-Allow-Origin "{args.0}"
    header Access-Control-Allow-Methods "GET, POST, PUT, PATCH, DELETE"
    header Access-Control-Allow-Headers "Content-Type"
    header Access-Control-Max-Age "3600"
    respond "" 204
  }

  handle @cors {
    header Access-Control-Allow-Origin "{args.0}"
    header Access-Control-Expose-Headers "Link"
  }
}

host.com {
    import cors *
    encode gzip

    header /service-worker.js {
            Service-Worker-Allowed "/"
            Cache-Control "no-cache"
    }

    # SPA root
    root * /usr/share/caddy/hashu.me/

    # quasar vue router fallback history mode
    try_files {path} /index.html

    file_server
}
```

Background: [Vue Router history mode](https://router.vuejs.org/guide/essentials/history-mode.html#HTML5-Mode).

## Contributing

Contributions are welcome! Before opening a pull request:

1. Run `npm run format` and `npm run lint`.
2. Make sure `npm run test:ci` passes, and add tests with your change so coverage doesn't drop.
3. If you touched UI text, update translations and run `npm run i18n:check`.

Translations live in `src/i18n/`. English (`en-US`) is the source of truth — the `i18n:check` script verifies that other languages stay in sync.

Changes that aren't Hashu-specific are better sent upstream to [cashubtc/cashu.me](https://github.com/cashubtc/cashu.me).

## Security

To report a vulnerability, email **security@hashu.io**. See [SECURITY.md](SECURITY.md).

## Credits and license

Hashu.me is built on [Cashu.me](https://github.com/cashubtc/cashu.me) by the Cashu developers. Thanks to them and to everyone who contributed upstream.

[MIT](LICENSE.md) &copy; Cashu. The upstream copyright and license notice in [LICENSE.md](LICENSE.md) are kept as is.
