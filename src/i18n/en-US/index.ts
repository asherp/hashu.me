export default {
  global: {
    copy_to_clipboard: {
      success: "Copied to clipboard!",
    },
    actions: {
      add_mint: {
        label: "Add mine",
      },
      cancel: {
        label: "Cancel",
      },
      copy: {
        label: "Copy",
      },
      close: {
        label: "Close",
      },
      enter: {
        label: "Enter",
      },
      lock: {
        label: "Lock",
      },
      paste: {
        label: "Paste",
      },
      receive: {
        label: "Receive",
      },
      scan: {
        label: "Scan",
      },
      send: {
        label: "Send",
      },
      pay: {
        label: "Pay",
      },
      swap: {
        label: "Swap",
      },
      update: {
        label: "Update",
      },
    },
    inputs: {
      mint_url: {
        label: "Mine URL",
      },
    },
  },
  common: {
    fee: "Fee",
  },
  MultinutPicker: {
    payment: "Multinut payment",
    selectMints: "Select one or multiple mines to execute a payment from.",
    totalSelectedBalance: "Total Selected Balance",
    multiMintPay: "Multi-Mine Pay",
    balanceNotEnough: "Multi-mine balance not enough to satisfy this invoice",
    failed: "Failed to process: {error}",
    paid: "Paid {amount} via Lightning",
  },
  wallet: {
    notifications: {
      balance_too_low: "Balance is too low",
      received: "Received {amount}",
      fee: " (fee: {fee})",
      could_not_request_mint: "Could not request vouchers",
      invoice_still_pending: "Invoice still pending",
      vouchers_held_by_mint:
        "The mine is holding {amount} of your vouchers for a redemption that is still running. They are set aside until it ends, so try again with the rest.",
      paid_lightning: "Paid {amount} via Lightning",
      payment_pending_refresh: "Payment pending. Refresh invoice manually.",
      sent: "Sent {amount}",
      mined: "Mined {amount}",
      mined_at: "Mined {amount} at {pool}",
      token_still_pending: "Voucher still pending",
      received_lightning: "Received {amount} via Lightning",
      lightning_payment_failed: "Lightning payment failed",
      failed_to_decode_invoice: "Failed to decode invoice",
      unsupported_legacy_qr: "Unsupported Legacy QR code",
      legacy_qr_not_supported:
        "This Legacy QR code is not from a supported merchant",
      invalid_lnurl: "Invalid LNURL",
      lnurl_error: "LNURL Error",
      no_amount: "No amount",
      no_lnurl_data: "No LNURL data",
      lnurl_wrong_amount:
        "The recipient's invoice is not for the amount you entered. Nothing was paid.",
      no_price_data: "No price data.",
      please_try_again: "Please try again.",
      trying_again: "Trying again...",
      no_bolt12_mint: "None of your mines support BOLT12 offers",
      no_bolt11_mint: "None of your mines support BOLT11 invoices",
    },
    mint: {
      notifications: {
        already_added: "Mine already added",
        added: "Mine added",
        not_found: "Mine not found",
        activation_failed: "Mine activation failed",
        no_active_mint: "No active mine",
        unit_activation_failed: "Unit activation failed",
        unit_not_supported: "Unit not supported by mine",
        activated: "Mine activated",
        moved:
          "{from} has moved to {to}. Your hashes and history move with it the next time the wallet opens.",
        moved_done:
          "{from} has moved to {to}. Your hashes and history moved with it.",
        could_not_connect: "Could not connect to mine",
        could_not_get_info: "Could not get mine info",
        could_not_get_keys: "Could not get mine keys",
        could_not_get_keysets: "Could not get mine keysets",
        mint_validation_error: "Mine validation error",
        removed: "Mine removed",
        error: "Mine error",
      },
    },
  },
  MainHeader: {
    menu: {
      settings: {
        title: "Settings",
        settings: {
          title: "Settings",
          caption: "Wallet configuration",
        },
      },
      terms: {
        title: "Terms",
        terms: {
          title: "Terms",
          caption: "Terms of Service",
        },
      },
      links: {
        title: "Links",
        cashuSpace: {
          title: "Cashu.space",
          caption: "cashu.space",
        },
        github: {
          title: "Github",
          caption: "github.com/cashubtc",
        },
        telegram: {
          title: "Telegram",
          caption: "t.me/CashuMe",
        },
        twitter: {
          title: "Twitter",
          caption: "{'@'}CashuBTC",
        },
        donate: {
          title: "Donate",
          caption: "Support Cashu",
        },
      },
    },
    offline: {
      warning: {
        text: "Offline",
      },
    },
    reload: {
      warning: {
        text: "Reload in { countdown }",
      },
    },
    staging: {
      warning: {
        text: "Staging – don't use with real funds!",
      },
    },
    dev: {
      text: "Dev",
    },
  },
  FullscreenHeader: {
    actions: {
      back: {
        label: "Wallet",
      },
    },
  },
  Settings: {
    menu: {
      title: "Settings",
      backup: {
        title: "Backup & Restore",
        caption: "Seed phrase and vouchers recovery",
      },
      pool: {
        title: "Pool",
        caption: "Payout xpub, unencrypted pools, Hashpool",
      },
      lightning_address: {
        title: "Lightning Address",
        caption: "Receive payments to your Lightning address",
      },
      nostr: {
        title: "Nostr",
        caption: "Keys, relays, and Web of Trust",
      },
      payment_requests: {
        title: "Payment Requests",
        caption: "Receive vouchers payments via nostr",
      },
      nwc: {
        title: "Nostr Wallet Connect",
        caption: "Use your wallet from other apps",
      },
      hardware: {
        title: "Hardware",
        caption: "NFC card settings",
      },
      p2pk: {
        title: "P2PK",
        caption: "Receive vouchers locked to your keys",
      },
      privacy: {
        title: "Privacy",
        caption: "Network checks and Bitcoin price",
      },
      experimental: {
        title: "Experimental",
        caption: "Try new features early",
      },
      units: {
        title: "Units",
        caption: "Hash unit and monetary unit",
      },
      notifications: {
        title: "Notifications",
        caption: "Hashes received, redemptions finished",
      },
      sounds: {
        title: "Sounds",
        caption: "Audio cues for shares",
      },
      appearance: {
        title: "Appearance",
        caption: "Theme and keyboard",
      },
      language: {
        title: "Language",
        caption: "Choose your language",
      },
      advanced: {
        title: "Advanced",
        caption: "Developer tools and wallet reset",
      },
      about: {
        title: "About",
        caption: "Version, terms and links",
      },
    },
    plain_pools: {
      title: "Unencrypted pools",
      description:
        "Plain stratum+tcp links can be hijacked on the way to the pool.",
      options: { allow: "Allow", warn: "Warn", block: "Block" },
      help: {
        allow: "Redeem to unencrypted pools without a warning.",
        warn: "Show a warning, then redeem. Auto mine goes ahead.",
        block:
          "Tap Redeem anyway to go ahead. Auto mine waits for you to redeem by hand.",
      },
    },
    share_sounds: {
      toggle: "Play notes",
      background: "Play over other apps",
      spacing: "Spacing",
      note_gap: "Between notes",
      chime_step: "Between chime notes",
      ms: "{ms} ms",
      volume: "Volume",
      percent: "{pct}%",
      instrument: "Instrument",
      voice_tone: "Tone",
      voice_marimba: "Marimba",
      voice_bell: "Bell",
      voice_kalimba: "Kalimba",
      voice_pluck: "Pluck",
      voice_glass: "Glass",
      voice_drop: "Drop",
      voice_chip: "Chip",
      voice_pad: "Pad",
      chime: "Finishing chime",
      chime_rising: "Rising",
      chime_rising_caption: "One per note, low to high",
      chime_found: "Lucky sequence",
      chime_found_caption: "Luckiest five, in the order found",
      chime_unique: "Unique luckiest",
      chime_unique_caption: "One per note, in the order found",
      preview: "Play",
      sample: "Sample: a Hashu redemption until you have your own.",
    },
    hashpool: {
      title: "Hashpool mines",
      description:
        "Ehash is what a Hashpool mine pays your miner's shares in, one unit per day, credited to this wallet's key. Paid days are worth the same whenever you convert them.",
      auto_collect: {
        toggle: "Collect ehash automatically",
        description:
          "When you open a Hashpool mine, at most every 10 minutes. Otherwise tap Collect ehash in Pools > Hashpool > Mine.",
      },
      auto_convert: {
        toggle: "Auto-convert to sats",
        description:
          "Paid ehash becomes sats (msat ecash) at the pool's mint as soon as its day is paid. Otherwise tap Convert to sats on the pool card.",
      },
    },
    pool: {
      title: "Your pool",
      description:
        "Redeem to pool sends hashrate to this pool and worker. Change it any time; each redemption uses what's saved here.",
      cards: {
        label: "Primary and backup pools",
        caption:
          "Set on the Pools tab: the top pool card is primary, the next ones are its backups",
      },
    },
    language: {
      title: "Language",
      description: "Please choose your preferred language from the list below.",
    },
    words_language: {
      title: "Vouchers as words",
      description: "Hashu reads them in any of these.",
    },
    sections: {
      backup_restore: "BACKUP & RESTORE",
      lightning_address: "LIGHTNING ADDRESS",
      nostr_keys: "NOSTR KEYS",
      nostr: {
        title: "NOSTR",
        relays: {
          expand_label: "Click to edit relays",
          add: {
            title: "Add relay",
            description:
              "Your wallet uses these relays for nostr operations such as payment requests, nostr wallet connect, and backups.",
          },
          list: {
            title: "Relays",
            description: "Your wallet will connect to these relays.",
            copy_tooltip: "Copy relay",
            remove_tooltip: "Remove relay",
          },
        },
      },
      payment_requests: "PAYMENT REQUESTS",
      nostr_wallet_connect: "NOSTR WALLET CONNECT",
      hardware_features: "HARDWARE FEATURES",
      p2pk_features: "P2PK FEATURES",
      privacy: "PRIVACY",
      experimental: "EXPERIMENTAL",
      appearance: "APPEARANCE",
    },
    backup_restore: {
      backup_seed: {
        title: "Backup seed phrase",
        description:
          "Your seed phrase can restore your wallet. Keep it safe and private.",
        seed_phrase_label: "Seed phrase",
      },
      restore_ecash: {
        title: "Restore vouchers",
        description:
          "The restore wizard lets you recover lost vouchers from a mnemonic seed phrase. The seed phrase of your current wallet will remain unaffected, the wizard will only allow you to restore vouchers from another seed phrase.",
        button: "Restore",
      },
      storage: {
        title: "Storage",
        description:
          "Whether this browser keeps the wallet's data when space runs low.",
        protected: "Protected",
        not_protected: "Not protected",
        unknown: "Can't tell",
        not_protected_caption:
          "The browser may clear history and vouchers. Install the app, and back up often.",
        ask: "Ask again",
        lost_at: "Last cleared by the browser: {when}",
      },
      restore_file: {
        title: "Restore from file",
        description:
          "Bring back history, settings or shares from a backup file. Adds what's missing; keeps your current hashes.",
        choose: "Choose file",
        history: "History",
        history_caption:
          "{redemptions} redemptions, {other} other rows. Only missing ones are added.",
        settings: "Settings",
        settings_caption:
          "Replaces current settings. Seed and keys stay; mines are merged.",
        shares: "Shares",
        shares_caption: "{shares} shares, {redemptions} redemptions",
        no_vouchers:
          "Vouchers come back with Restore vouchers, not from a file.",
        restore: "Restore",
        done: "Restored {n} items",
        unrecognized: "Not a wallet backup or shares file",
        password: "Password",
        unlock: "Open",
        wrong_seed: "Made with another seed. Restore that seed first.",
        wrong_password: "Wrong password",
        newer: "Made by a newer wallet. Update first.",
      },
      backup_file: {
        title: "Backup file",
        description:
          "History, settings and shares. Your seed stays out unless you add a password.",
        download: "Download",
        download_caption: "Opens only with your seed",
        with_seed: "Include seed",
        with_seed_caption: "Locked with a password",
        password: "Password",
        confirm: "Password again",
        mismatch: "Passwords differ",
        auto: "Automatic backup",
        auto_caption: "Updates a file you pick after History changes",
        auto_unsupported: "This browser can't save on its own",
        auto_never: "Not saved yet",
        auto_last: "Saved {when} to {name}",
        auto_permission: "Allow saving again",
        auto_other: "That file is another backup. Choose a new file.",
        auto_lost: "Stopped: choose the file again",
        choose: "Choose file",
        allow: "Allow",
        off: "Turn off",
      },
    },
    lightning_address: {
      title: "Lightning address",
      description: "Receive payments to your Lightning address.",
      enable: {
        toggle: "Enable",
        description: "Lightning address with npub.cash",
      },
      address: {
        copy_tooltip: "Copy Lightning address",
      },
      show_on_receive: {
        toggle: "Show when receiving",
        description: "Show address and QR code.",
      },
      automatic_claim: {
        toggle: "Claim automatically",
        description: "Receive incoming payments automatically.",
      },
      mint: {
        label: "npub.cash mine",
        choose_title: "Choose mine for npub.cash",
        choose_placeholder: "Select a mine...",
      },
    },
    nostr_profile: {
      title: "Your Nostr profile",
      description:
        "The name and picture people see when this wallet messages a mine or appears on Nostr.",
      edit: "Edit profile",
      create: "Set up profile",
      none: "No profile yet",
      loading: "Looking for your profile…",
      signer_note:
        "This identity is linked from your {signer}. Saving changes your profile everywhere you use it on Nostr.",
      signer_approve: "Your signer will ask you to approve.",
      signer_extension: "signing extension",
      signer_nsec: "nsec",
      signer_bunker: "bunker",
      save: "Save",
      cancel: "Cancel",
      saved: "Profile published to {count} relays",
      unchanged: "Nothing changed",
      fields: {
        name: "Username",
        display_name: "Display name",
        picture: "Picture URL",
        about: "About",
        nip05: "Nostr address (NIP-05)",
        lud16: "Lightning address",
      },
      hints: {
        picture: "An https link to an image",
        nip05: "name{'@'}domain, verified by that domain",
        lud16: "Where people can zap you",
      },
      errors: {
        url: "Use an https:// link",
        identifier: "Use the name{'@'}domain format",
        relays_unreachable:
          "Couldn't reach your relays, so nothing was saved. Check your relays and try again.",
        signer_mismatch:
          "Your signer signed with a different key than this identity, so nothing was published.",
        publish_failed: "No relay accepted the profile. Try again.",
        generic: "Could not publish your profile",
      },
    },
    nostr_keys: {
      title: "Your nostr keys",
      description:
        "Your nostr keys will be used to determine your Lightning address.",
      wallet_seed: {
        title: "Wallet seed phrase",
        description: "Generate nostr key pair from wallet seed",
        copy_nsec: "Copy nsec",
      },
      nsec_bunker: {
        title: "Nsec Bunker",
        description: "Use a NIP-46 bunker",
        delete_tooltip: "Delete connection",
      },
      use_nsec: {
        title: "Use your nsec",
        description: "This method is dangerous and not recommended",
        delete_tooltip: "Delete nsec",
      },
      signing_extension: {
        title: "Signing extension",
        description: "Use a NIP-07 signing extension",
        not_found: "No NIP-07 signing extension found",
      },
    },
    notifications: {
      title: "Notifications",
      description:
        "System notifications while the wallet runs in the background. In front, the wallet shows its own message instead. Once your phone or browser stops the wallet, they wait until you open it again.",
      enable_toggle: "Show notifications",
      received: {
        toggle: "Hashes received",
        description: "Hashes sent to you in a message, or a purchase paid.",
      },
      redemption: {
        toggle: "Redemption finished",
        description: "A pool got all the hashes of a redemption.",
      },
      blocked:
        "Notifications are blocked for this site. Allow them in your browser's site settings, then turn this on.",
      ios_install:
        "On iPhone and iPad, add the wallet to your Home Screen first (Share, then Add to Home Screen) and open it from there.",
      unsupported: "This browser can't show notifications.",
    },
    payment_requests: {
      title: "Payment requests",
      description:
        "Payment requests allow you to receive payments via nostr. If you enable this, your wallet will subscribe to your nostr relays.",
      enable_toggle: "Enable Payment Requests",
      claim_automatically: {
        toggle: "Claim automatically",
        description: "Receive incoming payments automatically.",
      },
    },
    nostr_wallet_connect: {
      title: "Nostr Wallet Connect (NWC)",
      description: "Use NWC to control your wallet from any other application.",
      enable_toggle: "Enable NWC",
      payments_note:
        "You can only use NWC for payments from your Bitcoin balance. Payments will be made from your active mine.",
      connection: {
        copy_tooltip: "Copy connection string",
        qr_tooltip: "Show QR code",
        allowance_label: "Allowance left (sat)",
      },
    },
    hardware_features: {
      webnfc: {
        title: "WebNFC",
        description: "Choose the encoding for writing to NFC cards",
        text: {
          title: "Text",
          description: "Store voucher in plain text",
        },
        weburl: {
          title: "URL",
          description: "Store URL to this wallet with voucher",
        },
        binary: {
          title: "Binary",
          description: "Store vouchers as binary data",
        },
        quick_access: {
          toggle: "Quick access to NFC",
          description:
            "Quickly scan NFC cards in the Receive Vouchers menu. This option adds an NFC button the Receive Vouchers menu.",
        },
      },
    },
    p2pk_features: {
      title: "P2PK",
      description:
        "Generate a key pair to receive P2PK-locked vouchers. Warning: This feature is experimental. Only use with small amounts. If you lose your private keys, nobody will be able to unlock the vouchers locked to it anymore.",
      generate_button: "Generate key",
      import_button: "Import nsec",
      quick_access: {
        toggle: "Quick access to lock",
        description:
          "Use this to quickly show your P2PK locking key in the receive vouchers menu.",
      },
      keys_expansion: {
        label: "Click to browse {count} keys",
        used_badge: "used",
      },
    },
    privacy: {
      title: "Privacy",
      description: "These settings affect your privacy.",
      onion_routes: {
        toggle: "Prefer onion address when available",
        description:
          "When a mine lists a Tor .onion address and this browser can reach it (Tor Browser can, others can't), the wallet talks to the mine over the onion instead of clearnet. Same mine, same balance. Off: always clearnet.",
      },
      check_incoming: {
        toggle: "Check incoming invoice",
        description:
          "If enabled, the wallet will check the latest invoice in the background. This increases the wallet's responsiveness which makes fingerprinting easier. You can manually check unpaid invoices in the Invoices tab.",
      },
      check_startup: {
        toggle: "Check pending invoices on startup",
        description:
          "If enabled, the wallet will check pending invoices on startup.",
      },
      check_all: {
        toggle: "Check all invoices",
        description:
          "If enabled, the wallet will periodically check unpaid invoices in the background for up to two weeks. This increases the wallet's online activity which makes fingerprinting easier. You can manually check unpaid invoices in the Invoices tab.",
      },
      check_sent: {
        toggle: "Check sent vouchers",
        description:
          "If enabled, the wallet will use periodic background checks to determine if sent tokens have been redeemed. This increases the wallet's online activity which makes fingerprinting easier.",
      },
      websockets: {
        toggle: "Use WebSockets",
        description:
          "If enabled, the wallet will use long-lived WebSocket connections to receive updates on paid invoices and spent tokens from mines. This increases the wallet's responsiveness but also makes fingerprinting easier.",
      },
      bitcoin_price: {
        toggle: "Get exchange rate from Coinbase",
        description:
          "If enabled, the current Bitcoin exchange rate will be fetched from coinbase.com and your converted balance will be displayed.",
        currency: {
          title: "Fiat Currency",
          description: "Choose the fiat currency for Bitcoin price display.",
        },
      },
    },
    experimental: {
      title: "Experimental",
      description: "These features are experimental.",
      receive_swaps: {
        toggle: "Receive swaps",
        badge: "Beta",
        description:
          "Option to swap received Vouchers to your active mine in the Receive Vouchers dialog.",
      },
      auto_paste: {
        toggle: "Paste Vouchers automatically",
        description:
          "Automatically paste vouchers in your clipboard when you press Receive, then Vouchers, then Paste. Automatic pasting can cause UI glitches in iOS, turn it off if you experience issues.",
      },
      auditor: {
        toggle: "Enable auditor",
        badge: "Beta",
        description:
          "If enabled, the wallet will display auditor information in the mine details dialog. The auditor is a third party service that monitors the reliability of mines.",
        url_label: "Auditor URL",
        api_url_label: "Auditor API URL",
      },
      multinut: {
        toggle: "Enable Multinut",
        description:
          "If enabled, the wallet will use Multinut to pay invoices from multiple mines at once.",
      },
      nostr_mint_backup: {
        toggle: "Backup mine list on Nostr",
        description:
          "If enabled, your mine list will be automatically backed up to Nostr relays using your configured Nostr keys. This allows you to restore your mine list across devices.",
        notifications: {
          enabled: "Nostr mine backup enabled",
          disabled: "Nostr mine backup disabled",
          failed: "Failed to enable Nostr mine backup",
        },
      },
    },
    appearance: {
      keyboard: {
        title: "On-screen keyboard",
        description: "Use the numeric keyboard for entering amounts.",
        toggle: "Use numeric keyboard",
        toggle_description:
          "If enabled, the numeric keyboard will be used for entering amounts.",
      },
      theme: {
        title: "Appearance",
        description: "Change how your wallet looks.",
        tooltips: {
          hashu: "hashu",
          mono: "mono",
          cyber: "cyber",
          freedom: "freedom",
          nostr: "nostr",
          bitcoin: "bitcoin",
          mint: "mine",
          nut: "nut",
          blu: "blu",
          flamingo: "flamingo",
        },
      },
      bip177: {
        title: "Bitcoin symbol",
        description: "Use ₿ symbol instead of sats.",
        toggle: "Use ₿ symbol",
      },
      money_unit: {
        title: "Monetary unit",
        description:
          "Unit for showing bitcoin amounts and prices. Prices read as this unit per hash unit, like 46 sats/THd.",
        units: {
          sat: "sats",
          bip177: "₿ (BIP-177, one ₿ unit is a sat)",
          btc: "BTC",
          msat: "msat (thousandths of a sat)",
          usd: "US dollars ($)",
        },
        usd_source:
          "Dollar amounts use the BTC price from Coinbase (Privacy > Get exchange rate from Coinbase). Prices use the mine's own USDT price when it sells for USDT.",
      },
      hashu_unit: {
        title: "Hash unit",
        description:
          "Unit for showing hash voucher amounts. Vouchers are counted in TiH (2^40 hashes); this only changes how amounts are shown.",
        auto_scale: {
          toggle: "Auto scale",
          description:
            "Sizes amounts and speeds to fit, e.g. PHd instead of 1,200 THd.",
        },
        units: {
          TiH: "TiH: tebihash, 2^40 hashes",
          PiH: "PiH: pebihash, 1,024 TiH",
          EiH: "EiH: exbihash, 1,048,576 TiH",
          ZiH: "ZiH: zebihash, 1,024 EiH (a block's work is hundreds of ZiH)",
          THH: "THh: terahash-hour, 1 TH/s for an hour (≈ 3,274 TiH)",
          PHH: "PHh: petahash-hour, 1 PH/s for an hour (1,000 THh)",
          EHH: "EHh: exahash-hour, 1 EH/s for an hour (1,000 PHh)",
          THD: "THd: terahash-day, 1 TH/s for a day (24 THh)",
          PHD: "PHd: petahash-day, 1 PH/s for a day (1,000 THd)",
          EHD: "EHd: exahash-day, 1 EH/s for a day (1,000 PHd)",
          THSD: "TH/s/Day: the same as THd, written as hashrate markets quote it",
          PHSD: "PH/s/Day: the same as PHd, written as Luxor quotes hashprice",
          EHSD: "EH/s/Day: the same as EHd",
          EHASH: "ehash: Hashpool's share unit",
          WH: "Wh: watt-hours of energy at the mine's rigs",
          KWH: "kWh: kilowatt-hours (1,000 Wh)",
          MWH: "MWh: megawatt-hours (1,000 kWh)",
          GWH: "GWh: gigawatt-hours (1,000 MWh)",
          J: "J: joules of energy at the mine's rigs",
          KJ: "kJ: kilojoules (1,000 J)",
          MJ: "MJ: megajoules (1,000 kJ)",
          GJ: "GJ: gigajoules (1,000 MJ)",
          TJ: "TJ: terajoules (1,000 GJ)",
        },
        energy_rate:
          "At {mine}: 1 PiH = {amount} ({efficiency}, as its operator states it)",
        energy_rate_assumed:
          "At {mine}: 1 PiH = {amount} (assumed {efficiency})",
        energy_unknown:
          "Shown where a mine states its rigs' efficiency (J/TH); elsewhere amounts show in hashes",
        assumed: {
          label: "Assumed efficiency",
          hint: "Used where a mine states none. Marked *",
        },
        ehash_at: "ehash at {pool}",
        ehash_rate: "Today 1 ehash = {tih} here (the pool sets this per day)",
        ehash_not_known:
          "Today's size isn't known yet (or the day is flat), so amounts show in TiH",
        ehash_unknown:
          "Add an ehash pool such as Hashpool to use this. Each pool sets its own size, read from its mine.",
      },
      unit_system: {
        title: "Unit system",
        speed: "Speeds in {unit}",
        binary: { label: "Binary", caption: "TiH, PiH · TiH/s" },
        decimal: { label: "Decimal", caption: "THh, THd · TH/s" },
        energy: { label: "Energy", caption: "Wh, J · W" },
      },
    },
    web_of_trust: {
      title: "Web of trust",
      known_pubkeys: "Known pubkeys: {wotCount}",
      continue_crawl: "Continue crawl",
      crawl_odell: "Crawl ODELL'S WEB OF TRUST",
      crawl_wot: "Crawl web of trust",
      pause: "Pause",
      reset: "Reset",
      progress: "{crawlProcessed} / {crawlTotal}",
    },
    npub_cash: {
      copy_lightning_address: "Copy Lightning address",
    },
    multinut: {
      use_multinut: "Use Multinut",
    },
    advanced: {
      title: "Advanced",
      developer: {
        title: "Developer settings",
        description:
          "The following settings are for development and debugging.",
        new_seed: {
          button: "Generate new seed phrase",
          description:
            "This will generate a new seed phrase. You must send your entire balance to yourself in order to be able to restore it with a new seed.",
          confirm_question:
            "Are you sure you want to generate a new seed phrase?",
          cancel: "Cancel",
          confirm: "Confirm",
        },
        remove_spent: {
          button: "Remove spent proofs",
          description:
            "Check if the vouchers from your active mines are spent and remove the spent ones from your wallet. Only use this if your wallet is stuck.",
        },
        debug_console: {
          button: "Toggle Debug Console",
          description:
            "Open the Javascript debug terminal. Never paste anything into this terminal that you don't understand. A thief might try to trick you into pasting malicious code here.",
        },
        export_proofs: {
          button: "Export active proofs",
          description:
            "Copy your entire balance from the active mine as a Cashu token into your clipboard. This will only export the tokens from the selected mine and unit. For a full export, select a different mine and unit and export again.",
        },
        keyset_counters: {
          title: "Increment keyset counters",
          description:
            'Click the keyset ID to increment the derivation path counters for the keysets in your wallet. This is useful if you see the "outputs have already been signed" error.',
          counter: "counter: {count}",
        },
        unset_reserved: {
          button: "Unset all reserved vouchers",
          description:
            'This wallet marks pending outgoing vouchers as reserved (and subtracts it from your balance) to prevent double-spend attempts. This button will unset all reserved tokens so they can be used again. If you do this, your wallet might include spent proofs. Press the "Remove spent proofs" button to get rid of them.',
        },
        show_onboarding: {
          button: "Show onboarding",
          description: "Show the onboarding screen again.",
        },
        reset_wallet: {
          button: "Reset wallet data",
          description:
            "Reset your wallet data. Warning: This will delete everything! Make sure you create a backup first.",
          confirm_question: "Are you sure you want to delete your wallet data?",
          cancel: "Cancel",
          confirm: "Delete wallet",
          backup_first: "Back up first?",
          password: "Password (optional)",
          no_password:
            "Without a password, anyone with this file can take everything in this wallet.",
          skip: "Delete without backup",
          backup: "Back up and delete",
        },
        export_wallet: {
          button: "Export wallet data",
          description:
            "Download a dump of your wallet. You can restore your wallet from this file in the welcome screen of a new wallet. This file will be out of sync if you keep using your wallet after exporting it.",
        },
        import_wallet: {
          button: "Import wallet backup",
          description:
            "Restore your wallet from a previously exported backup file. This will replace your current wallet data with the backup.",
          confirm_question:
            "Are you sure you want to restore your wallet data?",
          cancel: "Cancel",
          confirm: "IMPORT WALLET BACKUP",
        },
      },
    },
  },
  NoMintWarnBanner: {
    title: "Connect a mine",
    subtitle:
      "You haven't connected a Hashu mine yet. Add https://mine.hashu.io in the settings or receive vouchers from a mine to get started.",
    actions: {
      add_mint: {
        label: "@:global.actions.add_mint.label",
      },
      add_cashu_mint: {
        label: "Or connect a Cashu mint",
      },
      receive: {
        label: "Receive Hashes",
      },
    },
  },
  WalletPage: {
    actions: {
      send: {
        label: "@:global.actions.send.label",
      },
      receive: {
        label: "@:global.actions.receive.label",
      },
    },
    tabs: {
      history: {
        label: "History",
      },
      invoices: {
        label: "Invoices",
      },
      redemptions: {
        label: "Redemptions",
      },
      mines: {
        label: "Mines",
      },
      pools: {
        label: "Pools",
      },
      mints: {
        label: "Mints",
      },
    },
    install: {
      text: "Install",
      tooltip: "Install Cashu",
    },
  },
  AlreadyRunning: {
    title: "Nope.",
    text: "Another tab is already running. Close this tab and try again.",
    actions: {
      retry: {
        label: "Retry",
      },
    },
  },
  ErrorNotFound: {
    title: "404",
    text: "Oops. Nothing here…",
    actions: {
      home: {
        label: "Go back home",
      },
    },
  },
  Epochs: {
    epoch: "Epoch {epoch}",
    pixels:
      "{amount} held in this epoch ({tih} TiH; pixels are its bits, highest first)",
    perpetual: "Perpetual",
    when: {
      hour: "in 1 hour",
      hours: "in {n} hours",
      minutes: "in {n} min",
    },
    status: {
      current: "Current epoch, ends {date}",
      current_soon: "Current epoch, ends {when}",
      future: "Begins {date}",
      future_soon: "Begins {when}",
      on_sale: "On sale, starts {date}. Tap, then Receive to buy",
      on_sale_soon: "On sale, starts {when}. Tap, then Receive to buy",
      expired: "Expired. Swap to the current epoch",
      mining: "Expired. Being mined into {pool} for its holders",
      claimable: "Expired. Mined into {pool}: claim about {ehash} ehash",
      claimable_auto:
        "Expired. Mined into {pool}: claiming about {ehash} ehash automatically",
      claimable_full: "Expired. Mined into {pool}: claim {ehash} ehash",
      claimable_full_auto:
        "Expired. Mined into {pool}: claiming {ehash} ehash automatically",
      claimable_part:
        "Expired. Mined into {pool}: claim {ehash} ehash now, {rest} still being mined",
      claimable_part_auto:
        "Expired. Mined into {pool}: claiming {ehash} ehash automatically, {rest} still being mined",
      perpetual: "Not dated to an epoch",
    },
    claim: {
      action: "Claim ehash",
      done: "Claimed {ehash} ehash for epoch {epoch}",
      failed: "Could not claim",
    },
    convert: {
      action: "Swap to current epoch",
      done: "Converted {amount} to epoch {epoch}",
      done_next:
        "Converted {amount} to epoch {epoch} (epoch {current} is sold out)",
      failed: "Could not convert",
    },
    mode: {
      label: "Expired epochs",
      option: {
        later: "Decide later",
        ehash: "Auto-claim ehash",
      },
    },
    buy: {
      action: "Buy a future epoch",
    },
    send: {
      action: "Send",
      title: "Send epoch {epoch} hashes",
      hint: "The token stays dated to epoch {epoch} ({date}). Until then only a Hashu wallet can receive it.",
      amount: "Amount in {unit} (up to {max})",
      confirm: "Create token",
      failed: "Could not send",
      lock: "Lock to receiver (optional)",
      lock_placeholder: "P2PK key or npub",
      lock_on:
        "Only the receiver can claim it, so the send is final now, even before the epoch starts.",
      lock_off:
        "Unlocked: anyone with the token can claim it, and it isn't final until someone does.",
      lock_invalid: "Not a valid public key or npub",
      empty: "No hashes held in epoch {epoch} yet. Receive buys some.",
    },
    picker: {
      label: "Difficulty epoch",
      now: "Current epoch {epoch}",
      range: "{start} – {end}",
      left: "{free} available",
      future_note:
        "These vouchers can be spent or redeemed from about {date}, when the epoch starts.",
      future_range: "Redeem from about {date} to {end}.",
      redeem_by: "Redeem by about {date}.",
      closed: "Sales closed",
      reopen: "Sales reopen about {date}, when the next epoch starts.",
    },
  },
  BalanceView: {
    redeeming: {
      one: "Redeeming {amount} at {pool}",
      many: "Redeeming {amount} at {count} pools",
    },
    epoch: "Epoch {epoch}, spendable from about {date}",
    tih_value: "≈ {amount} sat | ≈ {amount} sats",
    tih_price: "Hashprice {price} · 1 PiH = {msat} msat",
    shares_tooltip:
      "Ehash from a Hashpool mine, earned by mining. Each day has its own unit. It converts to the mine's sat-backed ecash once the pool's payout for that day lands.",
    mintUrl: {
      label: "Mine",
      kind: {
        mines: "Mine",
        pools: "Pool",
        mints: "Mint",
      },
    },
    mintBalance: {
      label: "Balance",
    },
    total: {
      label: "All accounts",
    },
    empty: {
      mines: "No mines yet",
      mints: "No mints yet",
    },
    pool: {
      none: "No pool cards yet",
      pending: "Pending at {pool}",
      accepted: "Lifetime work accepted by {pool}",
      unreadable: "Pending at {pool} · can't be read here",
      unreported: "Pending at {pool} · not reported",
      tooltip: {
        "pending-sats":
          "What the pool credited you and hasn't paid out yet, as the pool reports it. Not spendable until it pays.",
        "pending-ehash":
          "Ehash this wallet holds for work at this pool that hasn't converted to sats yet. It converts once the pool's payout for that day lands; the sats then show on its mint under Mints.",
        unreadable:
          "This pool doesn't let a browser read your account, so the wallet can't show what it owes you.",
        unreported:
          "This pool doesn't report a pending balance the wallet can read, so there's nothing to show here.",
        accepted:
          "All the hashes the pool has accepted from this wallet's redemptions, ever (older redemptions without the mine's report count what they were charged). Work already done, not a balance held at the pool.",
      },
    },
    mintError: {
      label: "Mine error",
    },
    pending: {
      label: "Pending",
      tooltip: "Check all pending vouchers",
    },
  },
  CheckoutPage: {
    title: "Buy hashes",
    continue: "Continue",
    terms_before: "By continuing, you agree to the",
    terms_link: "Terms of Service",
    bad_link: "This checkout link names no mine.",
    open_wallet: "Open wallet",
    failed: "Could not open the mine",
  },
  FinishSetupBanner: {
    title: "Back up your wallet",
    caption: "Save your seed phrase and pick a pool.",
    action: "Finish setup",
  },
  WelcomePage: {
    actions: {
      previous: {
        label: "Previous",
      },
      next: {
        label: "Next",
      },
    },
  },
  WelcomeSlide1: {
    title: "Welcome to app.hashu.io",
    text: "app.hashu.io is a free and open-source wallet for Chaumian hash vouchers. Each voucher is a claim on hashes (TiH, 2^40 hashes) that you can point at any mining pool.",
    actions: {
      more: {
        label: "Click to learn more",
      },
    },
    p1: {
      text: "Hashu vouchers are built on Cashu, a free and open-source Chaumian token protocol. You can learn more about it at { link }.",
      link: {
        text: "cashu.space",
      },
    },
    p2: {
      text: "Vouchers are issued by Hashu mines, which sell hashrate from their miners. Connect to the mines you trust; mine.hashu.io and Hashpool's mint.hashpool.dev are added by default.",
    },
    p3: {
      text: "This wallet stores vouchers that only you have access to. If you delete your browser data without a seed phrase backup, you will lose your vouchers.",
    },
    p4: {
      text: "This wallet is in beta. We hold no responsibility for people losing access to their vouchers. Use at your own risk! This code is open-source and licensed under the MIT license.",
    },
  },
  WelcomeSlide2: {
    title: "Install PWA",
    alt: {
      pwa_example: "PWA Installation Example",
    },
    installing: "Installing…",
    instruction: {
      intro: {
        text: "For the best experience, use this wallet with your device's native web browser to install it as a Progressive Web App.",
      },
      android: {
        title: "Android (Chrome)",
        step1: {
          item: "1. { icon } { text }",
          text: "Tap the menu (top right)",
        },
        step2: {
          item: "2. { icon } { text }",
          text: "Press { buttonText }",
          buttonText: "@:AndroidPWAPrompt.buttonText",
        },
      },
      ios: {
        title: "iOS (Safari)",
        step1: {
          item: "1. { icon } { text }",
          text: "Tap share (bottom)",
        },
        step2: {
          item: "2. { icon } { text }",
          text: "Press { buttonText }",
          buttonText: "@:iOSPWAPrompt.buttonText",
        },
      },
      outro: {
        text: "Once you installed this app on your device, close this browser window and use the app from your home screen.",
      },
    },
    pwa: {
      success: {
        title: "Success!",
        text: "You are using Cashu as a PWA. Close any other open browser windows and use the app from your home screen.",
        nextSteps:
          "You can now close this browser tab and open the app from your home screen.",
      },
    },
  },
  iOSPWAPrompt: {
    text: "Tap { icon } and { buttonText }",
    buttonText: "Add to Home Screen",
  },
  AndroidPWAPrompt: {
    text: "Tap { icon } and { buttonText }",
    buttonText: "Add to Home Screen",
  },
  WelcomeSlide3: {
    title: "Your Seed Phrase",
    text: "Store your seed phrase in a password manager or on paper. Your seed phrase is the only way to recover your funds if you lose access to this device.",
    inputs: {
      seed_phrase: {
        label: "Seed Phrase",
        caption: "You can see your seed phrase in the settings.",
      },
      checkbox: {
        label: "I have written it down",
      },
    },
  },
  WelcomeSlide4: {
    title: "Terms",
    actions: {
      more: {
        label: "Read Terms of Service",
      },
    },
    inputs: {
      checkbox: {
        label: "I've read and accept these terms and conditions",
      },
    },
  },
  WelcomeSlideChoice: {
    title: "Set up your wallet",
    text: "Do you want to recover from a seed phrase or create a new wallet?",
    options: {
      new: {
        title: "Create new wallet",
        subtitle: "Generate a new seed and add mines.",
      },
      recover: {
        title: "Recover wallet",
        subtitle: "Enter your seed phrase, restore mines and vouchers.",
      },
    },
  },
  WelcomePoolSetup: {
    title: "Choose your pool",
    text: "Redeemed hashes go to your pool, which pays you. Hashpool is the default: no sign up, daily payouts. Change it here or later in Settings > Pool.",
  },
  WelcomeMintSetup: {
    title: "Add mines",
    text: "Mines issue hash vouchers and route hashrate to your pool when you redeem them. Hashu's own mine is added for you; you can add other Hashu mines below.",
    sections: {
      your_mints: "Connected mines",
    },
    restoring: "Restoring mines…",
    placeholder: {
      mint_url: "https://",
    },
  },
  WelcomeRecoverSeed: {
    title: "Enter your seed phrase",
    text: "Paste or type your 12 word seed phrase to recover.",
    inputs: {
      word: "Word { index }",
    },
    actions: {
      paste_all: "Paste all",
    },
    disclaimer:
      "Your seed phrase is only used locally to derive your wallet keys.",
  },
  WelcomeRestoreEcash: {
    title: "Restore your vouchers",
    text: "Scan for unspent proofs on your configured mines and add them to your wallet.",
  },
  MintRatings: {
    title: "Mine Reviews",
    reviews: "reviews",
    ratings: "Ratings",
    no_reviews: "No reviews found",
    your_review: "Your review",
    no_reviews_to_display: "No reviews to display.",
    no_rating: "No rating",
    out_of: "out of",
    rows: "Reviews",
    sort: "Sort",
    sort_options: {
      newest: "Newest",
      oldest: "Oldest",
      highest: "Highest",
      lowest: "Lowest",
    },
    actions: {
      write_review: "Write a review",
    },
    empty_state_subtitle:
      "Help by leaving a review. Share your experience with this mine and help others by leaving a review.",
  },
  CreateMintReview: {
    title: "Review Mine",
    publishing_as: "Publishing as",
    inputs: {
      rating: { label: "Rating" },
      review: { label: "Review (optional)" },
    },
    actions: {
      publish: { label: "Submit Review", in_progress: "Submitting…" },
    },
  },
  RestoreView: {
    seed_phrase: {
      label: "Restore from Seed Phrase",
      caption:
        "Enter your seed phrase to restore your wallet. Before you restore, make sure you have added all the mines that you have used before.",
      inputs: {
        seed_phrase: {
          label: "Seed phrase",
          caption: "You can see your seed phrase in the settings.",
        },
      },
      use_own: {
        label: "Use this wallet's seed",
      },
    },
    information: {
      label: "Information",
      caption:
        "The wizard will only restore vouchers from another seed phrase, you will not be able to use this seed phrase or change the seed phrase of the wallet that you're currently using. This means that restored vouchers will not be protected by your current seed phrase as long as you don't send the vouchers to yourself once.",
    },
    restore_mints: {
      label: "Restore Mines",
      caption:
        'Select the mine to restore. You can add more mines in the main screen under "Accounts" and restore them here.',
    },
    actions: {
      paste: {
        error: "Failed to read clipboard contents.",
      },
      validate: {
        error: "Mnemonic is not a valid BIP39 seed phrase.",
      },
      select_all: {
        label: "Select All",
      },
      deselect_all: {
        label: "Deselect All",
      },
      restore: {
        label: "Restore",
        in_progress: "Restoring mine …",
        error: "Error restoring mine: { error }",
      },
      restore_all_mints: {
        label: "Restore All Mines",
        in_progress: "Restoring mine { index } of { length } …",
        success: "Restore finished successfully",
        error: "Error restoring mines: { error }",
      },
      restore_selected_mints: {
        label: "Restore Selected Mines ({count})",
        in_progress: "Restoring mine { index } of { length } …",
        success: "Successfully restored {count} mine(s)",
        error: "Error restoring selected mines: { error }",
      },
    },
    nostr_mints: {
      label: "Restore Mines from Nostr",
      caption:
        "Search for mine backups stored on Nostr relays using your seed phrase. This will help you discover mines you previously used.",
      search_button: "Search for Mine Backups",
      select_all: "Select All",
      deselect_all: "Deselect All",
      backed_up: "Backed up",
      already_added: "Already Added",
      add_selected: "Add Selected ({count})",
      no_backups_found: "No mine backups found",
      no_backups_hint:
        "Make sure Nostr mine backup is enabled in settings to automatically backup your mine list.",
      invalid_mnemonic: "Please enter a valid seed phrase before searching.",
      search_error: "Failed to search for mine backups.",
      add_error: "Failed to add selected mines.",
    },
  },
  HashpoolShares: {
    empty: "No ehash yet.",
    convert: "Convert to sats",
    converted: "Converted to {amount}.",
    swap: "Swap for hashrate",
    swap_title: "Swap for hashrate?",
    swap_message:
      "{ehash} ehash from {day} buys {tih} at {mine}, matching the work done at {pool}.",
    swap_ok: "Swap",
    swapped: "Got {tih} at {mine}.",
    swap_below_min: "Needs at least {min} to swap at {mine}.",
    swap_stock: "Only {tih} for sale at {mine} now.",
    stage: {
      mining: "Mining now",
      waiting: "Waiting for payout",
      paid: "Paid",
      unknown: "Epoch not listed by the mine",
    },
    autoswap: {
      label: "Auto-convert to sats",
      caption: "Paid ehash becomes sats at the pool's mint",
    },
  },
  PoolAccounts: {
    menu: "Pool card options",
    open_details: "Pool card details",
    open: "Open at the pool",
    refresh: "Refresh now",
    remove: "Remove card",
    token_account: "Braiins account",
    no_activity: "The pool has no shares from this address yet.",
    pending: "Pending",
    pending_tooltip:
      "Ehash this wallet holds for work at this pool, not converted to sats yet. Paid days convert to sats on the Hashpool mint under Mints.",
    sent: "Accepted",
    sent_tooltip:
      "TiH the pool accepted from your redemptions, as the mines reported it (older redemptions without that report count what they were charged), from this wallet's own records.",
    counted: "Pool counted",
    counted_worker: "worker {worker}",
    counted_account: "all workers",
    counted_tooltip: {
      tides:
        "Shares OCEAN counts for {who} in its TIDES payout window, as TiH (1 TiH = 256 difficulty-1 shares).",
      "24h":
        "Shares public-pool counted for {who} in the last 24 hours, as TiH (1 TiH = 256 difficulty-1 shares).",
      days: "Shares Braiins counted for {who} over the last {n} days, as TiH (1 TiH = 256 difficulty-1 shares).",
      all: "Every share solo.ckpool.org has counted for your Block Party worker, as TiH (1 TiH = 256 difficulty-1 shares).",
    },
    party: "Party {rate} · {n} miners",
    party_tooltip:
      "Everyone mining in Rigly's Block Party now, last 5 minutes, from Rigly's list.",
    party_share: "{pct} ≈ {sats} if a block is found",
    party_share_tooltip:
      "Your part of the party's recent hashrate, and the reward Rigly would send you for a block found now. Rigly decides the final split.",
    worker_tooltip: "Hashrate the pool sees on worker {worker} now.",
    rate_tooltip: "Hashrate the pool sees on all workers, last 5 minutes.",
    workers: "{n} worker | {n} workers",
    earned_tooltip: {
      ocean: "Sats earned at OCEAN in the last 30 days.",
      "public-pool": "Sats earned.",
      braiins: "Sats earned at Braiins today.",
    },
    balance: "Balance",
    best: "Best",
    best_tooltip:
      "Work it takes on average to find a share this hard (difficulty {d}). A solo pool pays only if a share beats the network difficulty.",
    last_share: "{ago} ago",
    more_workers: "and {n} more",
    workers_edit: {
      add: "Add worker",
      new_key: "New mining key",
      label: "Worker name",
      address_label: "Payout address",
      cancel: "Cancel",
      remove: "Remove worker {worker}",
      errors: {
        empty: "Enter a worker name",
        spaces: "No spaces",
        pool: "Unknown pool",
        address: "Not a Bitcoin address",
      },
    },
    default: {
      badge: "Primary",
      tooltip:
        "Redemptions go to this pool and the checked worker. Move another card to the top with its up arrow to change it.",
      set: "Redemptions now go to {pool} as {worker}",
      pick_worker: "Send redemptions to worker {worker}",
      active: "A redemption is still sending hashes here",
    },
    order: {
      up: "Move up. The top card is where redemptions go; the next ones are its backups.",
      backup: "Backup {n}",
      backup_tooltip:
        "If the pool above can't be reached or refuses the work, redemptions go here instead. Use the up arrows to change the order.",
      unused: "Not used: redemptions try the top card and {n} backups.",
    },
    auto: {
      sent_tooltip:
        "TiH the pool accepted from your redemptions, as the mines reported it, from this wallet's own records.",
      workers_more: "{worker} and {n} more",
      setup: "Show {pool} stats",
      hide: "Hide card",
    },
    errors: {
      network:
        "Couldn't reach the pool. It may block requests from this browser.",
      auth: "The pool refused the token. Check it in your Braiins access profile.",
      http: "The pool answered with an error.",
      format: "The pool answered in a format this wallet doesn't read.",
      blocked:
        "Braiins doesn't let browser wallets read its stats, so they can't show here. Sent is from this wallet's own records.",
    },
    open_pool: "Open {pool}",
    details: {
      sent_title: "Sent from this wallet",
      key_ehash: "{amount} earned",
      stats_title: "What the pool reports",
      account_title: "Account",
      redemptions: "{n} redemption | {n} redemptions",
      delivering: "still delivering",
      hashrate: "Hashrate",
      worker_rate: "Worker {worker}",
      earned: "Earned",
      paid: "Paid out",
      paid_note:
        "{n} payout to this address, as {pool} reports it. Not checked on chain. | {n} payouts to this address, as {pool} reports them. Not checked on chain.",
      party: "Party",
      party_value: "{rate} · {n} miners",
      party_share: "Your share",
      last_share: "Last share",
      pool: "Pool",
      address: "Payout address",
      account: "Account",
      token_only: "Read-only token",
      worker: "Worker label",
      workers: "Workers",
      pool_url: "Pool URL",
      checked: "Last checked",
      copy_address: "Copy payout address",
      missing: "This pool card was removed.",
    },
    add: {
      description: "Where your redeemed hashes go.",
      worker: "Worker",
      address: "Payout address",
      password: "Password (optional)",
      submit: "Add {pool}",
    },
    stats: {
      title: "Pool stats",
      save: "Save",
    },
    form: {
      description:
        "Watch a mining pool to see your redeemed hashrate arrive there.",
      address: "BTC payout address",
      address_hint: "The address in your worker name (address.label).",
      address_hint_rigly:
        "The payout address you mine to in the Block Party, the part after Rigly's address and the dot.",
      token: "Read-only API token",
      token_hint:
        "In Braiins Pool, open Settings > Access Profiles, make a profile with only monitoring rights, allow web API access and generate a token.",
      worker: "Worker label to highlight",
      add: "Add {pool} card",
      privacy: {
        ocean:
          "Your wallet asks OCEAN directly. OCEAN already shows this address's stats publicly.",
        "public-pool":
          "Your wallet asks public-pool.io directly. It already shows this address's stats publicly.",
        braiins:
          "The token stays on this device and goes only to Braiins, never through a mine. Braiins blocks browser wallets, so this card may show only what this wallet sent there.",
        rigly:
          "Your wallet asks Rigly directly. Rigly already lists every party worker publicly.",
      },
      errors: {
        provider: "Pick a pool.",
        address: "That doesn't look like a BTC address.",
        token: "That token is too short.",
        duplicate: "You already have a card for this.",
      },
    },
  },
  AutoMine: {
    no_pool: "Set a Primary pool and worker first",
    started: "Auto mining {amount}",
    started_plain: "Auto mining {amount} to an unencrypted pool",
    held_plain:
      "Auto mine is waiting: your pool isn't encrypted. Tap Redeem to go ahead, or change Unencrypted pools in Settings > Pool.",
    held_failed: "Auto mine is waiting: pool test failed ({error}).",
    held_refused: "Auto mine is waiting: the mine refused your pool ({error}).",
  },
  MintSettings: {
    onion_chip: ".onion",
    onion_tooltip:
      "Connected over this mine's Tor .onion address, not clearnet",
    groups: {
      mines: "Mines",
      pools: "Pools",
      mints: "Mints",
      empty: {
        mines:
          "No mines yet. A mine sells hash vouchers you redeem for hashrate.",
        pools: "No pools yet. A pool pays ehash for the shares you mine.",
        mints: "No mints yet. A mint holds sats or other Cashu units.",
      },
    },
    add_account: {
      mines: {
        add: "Add mine",
        discover: "Discover mines",
        description: "Enter the URL of a Hashu mine. It sells hash vouchers.",
      },
      pools: {
        add: "Add pool",
        discover: "Discover pools",
        description:
          "Enter the URL of a pool's mint, such as Hashpool. It pays ehash for the shares you mine.",
        hashpool_hint:
          "Its ehash balance shows under Mints; its card with the hashes you send shows here.",
        custom: "Custom",
        pick: "Pool",
        custom_hint:
          "Any pool's stratum URL, such as stratum+tcp://pool.example:3333. Its card shows the hashes you send there. A pool's mint URL (https://) adds that mint.",
        invalid_stratum:
          "Not a stratum URL. Use stratum+tcp://host:port or stratum+ssl://host:port.",
      },
      mints: {
        add: "Add mint",
        discover: "Discover mints",
        description:
          "Enter the URL of a Cashu mint. It holds sats or other units.",
      },
    },
    discover_kind: {
      mines: {
        title: "Discover mines",
        found: "Found { length } mines",
        none: "No mines found among the recommendations yet.",
      },
      pools: {
        title: "Discover pools",
        found: "Found { length } pools",
        none: "No pools found among the recommendations yet.",
      },
      mints: {
        title: "Discover mints",
        found: "Found { length } mints",
        none: "No mints found among the recommendations yet.",
      },
    },
    shares_tooltip: "Ehash, all days together. Tap the card for each day.",
    redeem: {
      label: "Redeem",
      tooltip: "Redeem this mine's vouchers as hashrate to your pool",
    },
    auto_mine: {
      label: "Auto mine",
      tooltip:
        "Mine this epoch's hashes to your Primary pool as soon as they reach the floor",
    },
    message: {
      label: "Message",
      tooltip: "Send this mine a private message over Nostr",
    },
    eta_label: "ETA",
    eta_tooltip:
      "About how long redeeming your whole balance here would take at this hashrate, after redemptions already queued.",
    future_epoch_tooltip:
      "Dated to epoch {epoch}: held, and spendable from about {date}",
    price_tooltip:
      "The mine's hashprice: what vouchers cost here. THd is 1 TH/s for a day.",
    price_from: "from {price}",
    price_tiered_tooltip:
      "The mine's cheapest hashprice. Small orders can cost more. THd is 1 TH/s for a day.",
    hashrate_tooltip:
      "Hashrate this mine's rigs are delivering right now, measured over the last few minutes. Redemptions share it.",
    hashrate_available: "{ rate } ({ available } available)",
    hashrate_available_tooltip:
      "Available: what the mine would also rent with its budget.",
    efficiency_tooltip:
      "Energy per hash of this mine's rigs, as its operator states it (not measured by the mine).",
    efficiency_assumed:
      "This mine states no efficiency. Set an assumed efficiency in",
    efficiency_units: "Units →",
    hashcost_tooltip:
      "Hashcost: the hashprice divided by the rigs' stated efficiency, what the mine charges per kWh its rigs use.",
    add: {
      title: "Add mine",
      description:
        "Enter the URL of a Hashu mine to connect to it. Mines sell hashrate as vouchers you redeem at your pool. This wallet is not affiliated with any mine.",
      inputs: {
        nickname: {
          placeholder: "Nickname (e.g. Testnet)",
        },
      },
      actions: {
        add_mint: {
          label: "@:global.actions.add_mint.label",
          error_invalid_url: "Invalid URL",
        },
        scan: {
          label: "Scan QR Code",
        },
      },
    },
    add_cashu: {
      title: "Add Cashu mint",
      description:
        "Also use a regular Cashu mint, for sats or another unit? Connect it here and its balance sits next to your hashes. This wallet is not affiliated with any mint.",
      actions: {
        add: {
          label: "Add mint",
        },
      },
    },
    discover: {
      title: "Discover mines",
      overline: "Discover",
      caption: "Discover mines other users have recommended on nostr.",
      actions: {
        discover: {
          label: "Discover mines",
          in_progress: "Loading…",
          error_no_mints: "No mines found",
          success: "Found { length } mines",
        },
      },
      recommendations: {
        overline: "Found { length } mines",
        caption:
          "These mines were recommended by other Nostr users. Be careful and do your own research before using a mine.",
        actions: {
          browse: {
            label: "Click to browse mines",
          },
        },
      },
    },
    swap: {
      title: "Swap",
      overline: "Multimint Swaps",
      actions: {
        receove_to_trusted_mint: {
          label: "Receive to trusted mine",
        },
        swap: {
          label: "@:global.actions.swap.label",
          in_progress: "@:MintSettings.swap.actions.swap.label",
        },
      },
      caption:
        "Swap funds between mines via Lightning. Note: Leave room for potential Lightning fees. If the incoming payment does not succeed, check the invoice manually.",
      inputs: {
        from: {
          label: "From",
        },
        to: {
          label: "To",
        },
        amount: {
          label: "Amount ({ ticker })",
        },
      },
    },
    error_badge: "Error",
    reviews_text: "reviews",
    no_reviews_yet: "No reviews yet",
    discover_mints_button: "Discover mines",
  },
  QrcodeReader: {
    progress: {
      text: "{ percentage }{ addon }",
      percentage: "{ percentage }%",
      keep_scanning_text: " - Keep scanning",
    },
    actions: {
      paste: {
        label: "@:global.actions.paste.label",
      },
      close: {
        label: "@:global.actions.close.label",
      },
      words: {
        label: "Read words",
      },
    },
    words: {
      loading: "Loading the word reader…",
      reading: "Reading words { percentage }%",
      not_found:
        "Couldn't read a voucher from that ({ count } words seen). Fill the frame with the whole paragraph, hold it flat and try again.",
      failed: "The word reader couldn't start: { error }",
    },
  },
  InvoiceDetailDialog: {
    title: "Receive Lightning",
    buy_title: "Buy with Lightning",
    create_invoice_title: "Create Invoice",
    inputs: {
      amount: {
        label: "Amount ({ ticker }) *",
      },
    },
    actions: {
      close: {
        label: "@:global.actions.close.label",
      },
      create: {
        label: "Create Invoice",
        label_blocked: "Creating invoice…",
        in_progress: "Creating",
      },
    },
    invoice: {
      caption: "Lightning invoice",
      status_paid_text: "Paid!",
      actions: {
        close: {
          label: "@:global.actions.close.label",
        },
        copy: {
          label: "@:global.actions.copy.label",
        },
      },
    },
  },
  SendDialog: {
    title: "Send",
    actions: {
      ecash: {
        label: "Transfer hashes",
        other_label: "Ecash",
        shares_label: "Ehash",
        error_no_mints: "No mines available",
      },
      lightning: {
        label: "Lightning",
        error_no_mints: "No mines available",
      },
      hashrate: {
        label: "Mine to pool",
      },
      buy_hashes: {
        label: "Buy hashes",
        caption: "Pay a Hashu mine from these sats",
      },
    },
  },
  HashpoolMinerDialog: {
    title: "Mine to this pool",
    intro:
      "Type these into your miner's pool settings (a Bitaxe: Settings > Pool). {mine} pays every share in ehash, credited to this wallet's key, and the wallet collects it. Convert paid days to ecash from the mine card, or turn that on automatically in Settings > Pool.",
    host: "Stratum host",
    port: "Port",
    user: "Username",
    password: "Password",
    copy: "Copy {what}",
    worker: "Worker name",
    worker_hint: "Tells your miners apart. Shares go to the same wallet.",
    same_words:
      "The username comes from your seed words, the same way the Hashpool wallet makes it, so the same words find this ehash in either wallet.",
    collect: "Collect ehash",
    collected: "Collected {amount}.",
    nothing_new: "No new ehash yet.",
    converted: "Turned paid days into {amount}.",
    rotated_key:
      "Mining to this wallet's key {n} from your seed words. Collecting also checks your earlier keys. Hashpool's own wallet only finds key 1.",
    new_key: "New mining key",
    new_key_confirm:
      "A fresh username keeps {mine} from linking your shares. Update your miners. The new key earns nothing for its first 5 minutes.",
    new_key_ok: "Switch key",
    new_key_done: "New mining key. Update the username in your miners.",
  },
  PoolMineDialog: {
    title: "Mine to this pool",
    intro:
      "Type these into your miner's pool settings (a Bitaxe: Settings > Pool) to mine at {pool} yourself. The pool pays the username, as it does for hashes you redeem there.",
    url: "Pool URL",
    no_url: "This card doesn't know the pool's stratum address.",
    no_user:
      "Use your {pool} username or payout address, as the pool asks for it.",
    tls: "This pool takes miners over TLS. If your miner can't, use the pool's plain stratum port.",
    v2: "This is a Stratum V2 address: your miner, or a translator proxy in front of it, has to speak Stratum V2.",
    not_counted:
      "Hashes your own miner sends go straight to the pool. This wallet counts only the hashes it redeems there.",
    no_pool: "Add a pool first.",
    no_mine: "Add a Hashu mine to redeem hashes from.",
  },
  PoolSheets: {
    receive_title: "Receive at {pool}",
    send_title: "Send from {pool}",
    ehash_receive: {
      label: "Shares",
      caption: "Paste or scan a share token ({pool}'s ehash)",
    },
    ehash_send: {
      label: "Shares",
      caption: "Send shares as a token ({pool}'s ehash)",
    },
    miner: {
      label: "Point a miner here",
      caption: "Stratum settings for your own miner",
    },
    redeem: {
      label: "Redeem hashes here",
      caption: "Send hashes from a Hashu mine to {pool}",
    },
    payouts: {
      label: "Payouts",
      caption: "What {pool} pays, and where",
    },
    sync: {
      label: "Sync {pool} shares",
      caption: "Fetches {pool} mining shares denominated in ehash",
    },
    swap: {
      label: "Swap shares for hashes",
      caption: "Trade shares for hash vouchers at a Hashu mine",
    },
    send_empty:
      "Nothing to send from {pool}: it pays your address or account directly, outside this wallet.",
    no_ehash: "No shares to send.",
  },
  PoolSwapDialog: {
    title: "Swap shares for hashes",
    intro:
      "A Hashu mine that takes {pool}'s shares (its ehash) sells hash vouchers for them, at the work each day's shares stand for. Pick a day.",
    no_mine:
      "None of your Hashu mines takes {pool}'s shares yet. A mine's operator turns it on.",
  },
  PoolPayoutsDialog: {
    title: "Payouts from {pool}",
    intro:
      "{pool} pays the address or account below directly, on its own schedule. Hashu never pays sats: what you get here is what the pool pays for the hashes sent to it.",
    paid_to: "Paid to",
    no_user:
      "This card doesn't know where {pool} pays you yet. Redeem hashes there, or add the pool's stats, and it will.",
    details: "See what {pool} reports",
    hashpool: {
      title: "Sync {pool} shares",
      intro:
        "{pool} pays every share in ehash, credited to this wallet's key. Collect it here; the paid days show on the card.",
    },
  },
  BuyHashesDialog: {
    title: "Buy hashes",
    intro:
      "Spend sats held at this mine on hash vouchers from a Hashu mine. This mine pays the Hashu mine's Lightning invoice. Hashes can't be turned back into sats here.",
    intro_ecash:
      "Spend sats held at this mine on hash vouchers from a Hashu mine. The sats go to it as ecash, with no Lightning fee. Hashes can't be turned back into sats here.",
    from: "From",
    to: "Buy at",
    spend: "Spend",
    max: "Max",
    estimate: "About {amount} before the Lightning fee",
    estimate_ecash: "About {amount}",
    you_get: "You get",
    you_pay: "You pay",
    at_most: "at most {sats} sat",
    fee_note:
      "Includes this mine's Lightning fee reserve. Whatever it doesn't use comes back as change.",
    convert_note:
      "Paid from whole sats: this mine's msat payments reserve too little for the Lightning fee to the Hashu mine, so {sats} sat of your msat become whole sats first.",
    exact: "{sats} sat",
    ecash_note: "Sent as ecash: no Lightning fee.",
    convert_note_ecash: "{sats} sat of your msat become whole sats first.",
    review: "Review",
    back: "Back",
    buy: "Buy",
    close: "Close",
    done: "Bought {amount}.",
  },
  PayoutXpub: {
    title: "Payout addresses",
    description:
      "Paste an extended public key and each pool that pays to a BTC address gets its own fresh address.",
    input: {
      label: "xpub, ypub or zpub",
      hint: "From your Bitcoin wallet's account settings. Watch-only: this wallet can't spend from it.",
    },
    type: {
      label: "Address type",
      p2wpkh: "Native SegWit (bc1q…)",
      "p2sh-p2wpkh": "Nested SegWit (3…)",
      p2pkh: "Legacy (1…)",
    },
    errors: {
      private:
        "That's a private key. Paste the public one (xpub, ypub or zpub) instead, and keep this one secret.",
      multisig: "Multisig keys aren't supported. Use a single-key wallet.",
      prefix: "Paste a key that starts with xpub, ypub or zpub.",
      invalid: "That key doesn't check out. Copy it again from your wallet.",
    },
    testnet:
      "Testnet key: its addresses start with tb1, m, n or 2, which mainnet pools won't pay.",
    separate_account:
      "Use a separate account in your Bitcoin wallet for pool payouts, so these addresses never collide with ones your wallet hands out.",
    path: "Receive addresses at {path}, in order: pool payouts show up in your Bitcoin wallet.",
    gap: "More than {n} addresses: raise your wallet's gap limit to see payouts to the later ones.",
    given: "Given out",
    none: "None yet. A pool gets its address when you pick it for redemptions or add its card.",
    index: "#{n}",
    clear: "Remove key",
    from_xpub: "From your xpub, address #{n}.",
    use: "Use an address from your xpub",
    copied: "Address copied",
  },
  FallbackPools: {
    title: "Backup pools",
    description:
      "Where hashrate goes if your pool is down. Tried in order, up to three.",
    text: "If your pool can't be reached or refuses the work, the mine's miners switch to the next backup and keep filling the same redemption. They go back to your pool once it answers again.",
    item: "Backup { n }",
    add: "Add a backup pool",
    remove: "Remove",
    summary: "Backup pools ({ n })",
    summary_none: "Add a backup pool (optional)",
    unsupported:
      "This mine doesn't take backup pools yet, so this redemption uses only your main pool.",
    on_backup: "{ pool } isn't taking work. Mining at backup { backup }.",
    on_backup_why:
      "{ pool } isn't taking work ({ why }). Mining at backup { backup }.",
  },
  RedemptionShares: {
    title: "Shares",
    count_of: "{held} of {total}",
    audit: "Audit",
    passed: "Passed",
    failed: "Failed",
    none_yet: "None yet",
    checking: "Checking",
    best: "Luckiest share",
    best_help: "Average work to find a share this lucky.",
    best_help_every:
      "Average work to find a share this lucky. At this redemption's average speed until then ({ rate }), about 1 every { time }.",
    below_target: "Shares below target",
    status: {
      syncing: "Fetching shares from the mine…",
      empty: "No shares yet. They arrive as the rigs mine.",
      verified:
        "Every share checked: they prove { work } of work, and their root matches the mine's.",
      mismatch:
        "The shares don't add up to the root the mine reports. Export them from the menu and contact the mine.",
      bad_share:
        "Share {seq} from the mine doesn't meet its target. Export the shares from the menu and contact the mine.",
    },
  },
  HelpChip: {
    label: "What's this?",
  },
  LiveSharesChip: {
    label: "Live",
    explain: "Each share arrives as it's mined and is checked here.",
    present: "Back to now",
  },
  RedeemPoolDialog: {
    title: "Redeem to pool",
    held_by_mint:
      "{amount} more is held by the mine for a redemption still running. It comes back, or is used up, when that ends.",
    started_closed:
      "Redemption started. Follow it in the Redemptions tab; its change comes back when it ends.",
    from: "From",
    details: {
      pool: "Pool",
      worker: "Worker",
      amount: "Committed",
      charged: "Charged",
      change: "Change back",
      started: "Started",
      finished: "Finished",
      by_pool: "Hashes by pool",
      pools_count: "{ count } pools",
    },
    balance: "{ balance } available",
    text: "Point hashrate at your pool. Only the hashes delivered are deducted from your balance. The rest comes back as change for future redemption.",
    hashpool_note:
      "Hashes go to { mine } under this wallet's key. They come back here as ehash, which converts to sat-backed ecash once the day is paid.",
    inputs: {
      pool: {
        label: "Pool",
        unlisted:
          "This mine doesn't redeem to {host}. Message the mine to add it.",
        new_key: "New key: Hashpool doesn't pay for its first 5 min.",
      },
      other_pool: "Other pool",
      hashpool_pool: "Hashpool",
      pool_url: {
        label: "Pool URL",
        hint: "stratum+ssl://host:port",
        invalid:
          "Use stratum+tcp://host:port, stratum+ssl://host:port, or stratum2+tcp://host/key for Stratum V2",
      },
      worker: {
        label: "Worker name",
        address_label: "Your BTC payout address",
        prefix_note:
          "Sent to the pool as {prefix}.<your address>. Rigly shares a block the party finds by each worker's work.",
        invalid_address:
          "Type only your BTC payout address here, with no .label.",
        history: "Used at this pool before",
        remove: "Remove from this list",
      },
      password: { label: "Worker password (optional)" },
      amount: {
        label: "Amount ({ unit })",
        min: "At least { min }",
        too_much: "More than your balance ({ balance })",
      },
    },
    guide: "Pool setup guide",
    errors: {
      offline: "Miners offline",
      refused: "Mine refused it",
    },
    estimate: {
      time: "Estimated time to redeem: { time } at the mine's current { rate }, if nobody else redeems.",
      time_available:
        "Estimated time to redeem: { time } at the mine's current { rate } plus rigs it would rent, if nobody else redeems.",
      queue:
        "It shares the rigs with { queue } still owed to open redemptions.",
      short: {
        rigs_busy: "All rigs busy · starts in { time }",
      },
    },
    actions: {
      redeem: { label: "Redeem" },
      offline: { label: "Miners offline" },
      close: { label: "Close" },
      pause: { label: "Pause" },
      resume: { label: "Resume" },
      stop: { label: "Stop" },
      confirm_stop: { label: "Stop" },
      cancel: { label: "Continue" },
      change_pool: { label: "Change pool" },
      cancel_change: { label: "Cancel" },
      apply_pool: { label: "Send hashes here" },
      checking_pool: { label: "Testing your pool…" },
      redeem_anyway: { label: "Redeem anyway" },
    },
    pool_check: {
      ok_tls: "Pool connected over TLS and accepted your worker.",
      ok_sv2: "Pool connected over Stratum V2 and accepted your worker.",
      ok_plain: "Pool connected and accepted your worker.",
      failed: "Pool test failed: { error }.",
      plain:
        "This connection is not encrypted (plain stratum+tcp). Anyone on the network path can pose as the pool and take your shares. Use the pool's stratum+ssl:// or Stratum V2 address if it has one.",
      anyway: "Choose Redeem anyway to go ahead.",
      short: {
        tls: "Connected · encrypted (TLS)",
        sv2: "Connected · encrypted (Stratum V2)",
        plain: "Connected · not encrypted",
        failed: "Pool test failed",
      },
    },
    controls: {
      stop_auto_mine:
        "Stopping also turns off Auto mine at {mine}, so the change stays in your wallet.",
      auto_mine_off:
        "Auto mine is off at {mine}. Turn it back on from the mine card.",
      stop_preview:
        "Stopping now charges { charge } and returns { change } to your wallet.",
      stop_after_floor:
        "You can stop once { floor } is delivered. You can pause any time.",
      stop_after_floor_paused: "You can stop once { floor } is delivered.",
      stop_nothing_back:
        "Stopping now would return nothing, so it isn't offered.",
      paused:
        "Paused by you. No hashrate is going to your pool. Resume when you're ready; nothing is charged while paused.",
      paused_operator:
        "Paused by the mine operator. No hashrate is going to your pool until they resume it, and nothing is charged meanwhile. You can stop now and get the rest back.",
      failed: "The mine didn't accept that: { error }",
      change_pool:
        "Send the rest of this redemption to another pool. What's delivered so far stays counted, and nothing extra is charged. This also becomes your saved pool.",
      unsupported:
        "This mine doesn't offer stop or pause yet. Redemptions from it run to the end.",
    },
    status: {
      settled: "Redemption finished.",
      delivered: "Delivered { delivered } to { pool }.",
      stopped_change:
        "Stopped after delivering { delivered } to { pool }. { change } came back to your wallet.",
      rate: "{ rate } · { time } left",
      waiting: "Waiting for the first shares…",
      rig_wait:
        "Waiting for a rig. Every rig is busy with earlier redemptions; one should start on this in { time }.",
      rig_wait_unknown:
        "Waiting for a rig. Every rig is busy with earlier redemptions; this starts once one frees up.",
      no_progress:
        "Progress isn't available from this mine. The wallet checks the redemption in the background and adds the change when it ends.",
    },
  },
  SendTokenDialog: {
    title: "Send Hashes",
    other_title: "Send Ecash",
    title_ecash_text: "Hashes",
    badge_offline_text: "Offline",
    inputs: {
      amount: {
        label: "Amount ({ ticker }) *",
        invalid_too_much_error_text: "Too much",
      },
      p2pk_pubkey: {
        label: "Receiver public key",
        label_invalid: "Receiver public key",
      },
    },
    actions: {
      close: {
        label: "@:global.actions.close.label",
      },
      close_card_scanner: {
        label: "@:global.actions.close.label",
      },
      copy_emoji: {
        label: "🥜",
        tooltip_text: "Copy Emoji",
      },
      copy_tokens: {
        label: "@:global.actions.copy.label",
      },
      copy_link: {
        tooltip_text: "Copy link",
      },
      share: {
        tooltip_text: "Share vouchers",
      },
      lock: {
        label: "@:global.actions.lock.label",
      },
      paste_p2pk_pubkey: {
        tooltip_text: "@:global.actions.paste.label",
      },
      pay: {
        label: "@:global.actions.pay.label",
      },
      send: {
        label: "@:global.actions.send.label",
        in_progress: "Sending…",
      },
      delete: {
        tooltip_text: "Delete from history",
      },
      write_tokens_to_card: {
        tooltips: {
          ndef_supported_text: "Flash to NFC card",
          ndef_unsupported_text: "NDEF unsupported",
        },
      },
    },
    errors: {
      amount_required: "Enter an amount first.",
      serialization_failed: "Could not prepare the voucher.",
      mint_not_allowed_by_request:
        "The selected mine is not accepted by this payment request.",
    },
  },
  SendPaymentRequest: {
    actions: {
      pay: {
        label: "Pay",
      },
      pay_via: {
        label: "Pay via {transport}",
      },
    },
    info: {
      pay_to: "Pay to {target}",
      invalid_url: "Invalid URL",
    },
  },
  PaymentRequestInfo: {
    title_with_transport: "Payment request via {transport}",
    title: "Payment request",
    subtitle: "Pay to {target}",
    subtitle_fallback: "Payment request",
    invalid_url: "Invalid URL",
  },
  ReceiveDialog: {
    title: "Receive",
    actions: {
      ecash: {
        label: "Receive hashes",
        other_label: "Ecash",
        shares_label: "Ehash",
        error_no_mints: "No mines available",
      },
      lightning: {
        label: "Lightning",
        buy_label: "Buy with Lightning",
        error_no_mints:
          "You need to connect to a mine to receive via Lightning",
      },
    },
  },
  ReceiveEcashDrawer: {
    title: "Receive Hashes",
    actions: {
      paste: {
        label: "@:global.actions.paste.label",
      },
      scan: {
        label: "@:global.actions.scan.label",
      },
      photo: {
        label: "Read words from a photo",
      },
      request: {
        label: "Request",
      },
      lock: {
        label: "@:global.actions.lock.label",
      },
      nfc: {
        label: "NFC",
        scanning_text: "Scanning…",
      },
    },
  },
  DisplayTokenComponent: {
    words: {
      show: "Show as words",
      title: "Voucher as words",
      text: "Anyone with these words may redeem the voucher.",
      copy: "Copy words",
    },
  },
  ReceiveTokenDialog: {
    words: {
      invalid:
        "These words don't read as a voucher. Check that the whole paragraph was copied.",
      repaired: "Read the voucher from words ({ count } fixed).",
    },
    title: "Receive Hashes",
    title_ecash_text: "Hashes",
    inputs: {
      tokens_base64: {
        label: "Paste voucher",
      },
    },
    errors: {
      invalid_token: {
        label: "Invalid voucher",
      },
      p2pk_lock_mismatch: {
        label:
          "Unable to receive. This token's P2PK lock doesn't match your public key.",
      },
    },
    unknown_mint_info_text:
      "Unknown mine. It will be added after you receive this token.",
    swap_section: {
      title: "Swap",
      source_label: "From",
      destination_label: "To",
      fee_info: "This swap will incur Lightning network fees.",
    },
    actions: {
      paste: {
        label: "@:global.actions.paste.label",
      },
      close: {
        label: "@:global.actions.close.label",
      },
      scan: {
        label: "@:global.actions.scan.label",
      },
      receive: {
        label: "@:global.actions.receive.label",
        label_known_mint: "@:ReceiveTokenDialog.actions.receive.label",
        label_adding_mint: "Adding mine…",
      },
      swap: {
        label: "Receive to trusted mine",
        tooltip_text: "Swap to a trusted mine",
        caption: "Swap { value }",
        processing: "Processing swap...",
        failed: "Swap failed",
      },
      cancel_swap: {
        label: "@:global.actions.cancel.label",
        tooltip_text: "Cancel swap",
      },
      confirm_swap: {
        label: "@:ReceiveTokenDialog.actions.swap.label",
        tooltip_text: "@:ReceiveTokenDialog.actions.swap.tooltip_text",
        in_progress: "@:ReceiveTokenDialog.actions.confirm_swap.label",
      },
      receive_to_selected_mint: {
        label: "Receive to selected mine",
      },
      later: {
        label: "Receive later",
        tooltip_text: "Add to history to receive later",
        already_in_history_success_text: "Vouchers already in History",
        added_to_history_success_text: "Vouchers added to History",
      },
      nfc: {
        label: "NFC",
        tooltips: {
          ndef_supported_text: "Read from NFC card",
          ndef_unsupported_text: "NDEF unsupported",
        },
      },
    },
  },
  P2PKDialog: {
    p2pk: {
      caption: "P2PK Key",
      description: "Receive vouchers locked to this key",
      used_warning_text:
        "Warning: This key was used before. Use a new key for better privacy.",
    },
    actions: {
      copy: {
        label: "@:global.actions.copy.label",
      },
      close: {
        label: "@:global.actions.close.label",
      },
      new_key: {
        label: "Generate new key",
      },
    },
  },
  PaymentRequestDialog: {
    words: {
      title: "Request as words",
      text: "Paste them in a Hashu wallet to pay the request.",
    },
    payment_request: {
      caption: "Payment Request",
      description: "Receive payments via Nostr",
    },
    received_total: "Received total",
    no_payments_yet: "No payments yet",
    actions: {
      copy: {
        label: "@:global.actions.copy.label",
      },
      close: {
        label: "@:global.actions.close.label",
      },
      new_request: {
        label: "New request",
      },
      add_amount: {
        label: "Add amount",
      },
      use_active_mint: {
        label: "Any mine",
      },
    },
    inputs: {
      amount: {
        placeholder: "Enter amount",
      },
    },
  },
  NumericKeyboard: {
    actions: {
      close: {
        label: "@:global.actions.close.label",
        closed_info_text:
          "Keyboard disabled. You can re-enable the keyboard in the settings.",
      },
      enter: {
        label: "@:global.actions.enter.label",
      },
    },
  },
  NWCDialog: {
    nwc: {
      caption: "Nostr Wallet Connect",
      description:
        "Control your wallet remotely with NWC. Press the QR code to link your wallet with a compatible app.",
      warning_text:
        "Warning: anyone with access to this connection string can initiate payments from your wallet. Do not share!",
    },
    actions: {
      copy: {
        label: "@:global.actions.copy.label",
      },
      close: {
        label: "@:global.actions.close.label",
      },
    },
  },
  MintMotdMessage: {
    title: "Mine Message",
  },
  MintDetailsDialog: {
    reliability: {
      title: "Reliability",
      owed: {
        label: "Owed to redeemers",
        caption: "{ count } redemption running | { count } redemptions running",
      },
      work: {
        label: "Work delivered",
        redemptions:
          "{ count } redemption finished | { count } redemptions finished",
        blocks: "{ count } block found | { count } blocks found",
      },
      record: {
        label: "Delivery record",
        none: "Not published yet",
        first_hour: "First hour in progress",
        hours: "{ published } of { expected } hours published",
        since: "Since { date }",
        check: "Check the record",
        explain:
          "Hashu mines will publish a signed record every hour: their hardest shares, which anyone can check against Bitcoin's proof of work, how much work they delivered, redemptions finished on time, and any blocks found. Each hour is timestamped on Bitcoin with OpenTimestamps, so the history can't be rewritten later. This mine hasn't started publishing it yet.",
      },
    },
    contact: {
      title: "Contact",
      nostr: {
        loading: "Looking up the mine's Nostr profile…",
        none: "This mine hasn't published a Nostr profile yet.",
        open: "Open in Nostr",
        nip05_verified: "Verified: this address points to the mine's key",
        nip05_unverified:
          "Not verified: this address doesn't point to the mine's key",
        message: "Message",
      },
      messages: {
        title: "Message the mine",
        empty:
          "Ask the mine anything. Messages are private (NIP-17): only the mine can read them, and it answers here.",
        who: "Sent from your wallet's Nostr key. A Hashu supplier mine's messages go to its miner.",
        placeholder: "Write a message",
        send: "Send",
        sending: "Sending…",
        failed: "Couldn't send: { error }",
        refreshing: "Checking for replies…",
        receive: "Receive hashes",
        claimed: "Already claimed",
        checking: "Checking whether these were claimed…",
        token: "Hashes · { amount }",
        token_unknown: "Cashu token",
      },
    },
    details: {
      title: "Mine details",
      url: {
        label: "URL",
      },
      reviews: {
        label: "Reviews",
        count: "{ count } review | { count } reviews",
      },
      nuts: {
        label: "Nuts",
        actions: {
          show: {
            label: "View all",
          },
          hide: {
            label: "Hide",
          },
        },
      },
      currency: {
        label: "Unit",
      },
      currencies: {
        label: "Unit | Units",
      },
      price: {
        label: "Price",
        caption: "Hashprice · 1 PiH = { msat } msat",
        up_to: "Up to {amount}",
        above: "Above {amount}",
      },
      hashcost: {
        label: "Hashcost",
        caption: "Hashprice ÷ { efficiency }",
        caption_assumed: "Hashprice ÷ { efficiency }, assumed",
      },
      power: {
        label: "Power",
        caption: "At { efficiency }, as stated",
        caption_assumed: "At { efficiency }, assumed",
      },
      eta: {
        label: "Time to redeem",
        caption: "For your { amount }",
        below_min: "Your balance is below the { min } minimum",
        no_hashrate: "No hashrate right now",
      },
      hashrate: {
        label: "Hashrate",
        idle: "Available now, no redemptions running",
        redeeming:
          "Shared by { count } running redemption | Shared by { count } running redemptions",
      },
      version: {
        label: "Version",
      },
      tor: {
        label: "Tor",
        active: {
          value: "Connected over .onion",
          caption: "{onion}, listed in this mine's own info",
        },
        clearnet: {
          value: "Has a .onion address",
          caption:
            "{onion}. This browser can't reach it, so the wallet uses clearnet. Tor Browser can.",
        },
        off: {
          value: "Clearnet only",
          caption: "{onion}. Turned off in Settings > Privacy.",
        },
      },
    },
    actions: {
      title: "Actions",
      copy_mint_url: {
        label: "Copy mine URL",
      },
      delete: {
        label: "Delete mine",
      },
      edit: {
        label: "Edit mine",
      },
    },
  },
  ChooseMint: {
    title: "Select a mine",
    placeholder: "Select a mine",
    available_text: "available",
    sheet_title: "Select Mine",
    badge_mint_error_text: "Error",
    badge_option_mint_error_text: "@:ChooseMint.badge_mint_error_text",
  },
  AppVersion: {
    title: "Version",
    dev: "development build",
    built: "Built { age } ago",
    built_now: "Built just now",
    built_unknown: "Build time not recorded",
    reload: "Reload",
    badge: "Update ready",
    ready: "New version ready.",
    whats_new: "What's new",
    new: "New",
    none: "No changes recorded in this build.",
  },
  CardSettings: {
    title: "Card settings",
    missing: "This card is no longer in the wallet.",
    menu: {
      settings: "Settings",
      details: "Details",
    },
    expired: {
      title: "Epochs",
      caption: "For this mine only",
    },
    workers: {
      title: "Workers",
      caption:
        "Workers you add lead the worker list when redeeming. A removed worker keeps its history.",
    },
    hashpool: {
      title: "Hashpool",
    },
    all_pools: {
      label: "All pool settings",
      caption: "Payout xpub, unencrypted pools",
    },
  },
  Accounting: {
    title: "Accounting",
    realized: {
      title: "Realized price",
      caption: "Sats each pool paid per hash this wallet sent it.",
      empty:
        "Redeem to OCEAN or Hashpool and what they pay per hash shows here.",
      none: "Not yet",
      sent: "{tih} sent, nothing paid yet",
      since: "{sats} since {date} for {tih}, {paid} paid out",
      epochs:
        "{sats} from {n} epoch for {tih} | {sats} from {n} epochs for {tih}",
    },
    sent: {
      title: "Sent to pools",
      caption: "TiH this wallet redeemed to each pool.",
      empty:
        "No redemptions yet. Redeem vouchers as hashrate to a pool and the TiH sent to each pool shows up here.",
      caption_active:
        "{ count } redemption · { active } active | { count } redemptions · { active } active",
      count: "{ count } redemption | { count } redemptions",
    },
  },
  StorageFullBanner: {
    title: "The wallet couldn't save",
    caption:
      "Your phone may be full. Free up space now, or the browser may clear the wallet's data.",
    dismiss: "Dismiss",
  },
  LostDataBanner: {
    title: "This browser cleared the wallet's data",
    found: "Found {when}.",
    between: "Cleared between {since} and {when}.",
    not_protected: "Storage wasn't protected.",
    caption:
      "Your seed brings back hashes and redemptions; a backup file brings back history.",
    restored:
      "History came back from the wallet's own copy. Your seed brings back hashes.",
    restoring: "Bringing hashes back from your seed…",
    restored_all: "History and hashes came back on their own.",
    hashes_back:
      "Hashes came back from your seed; a backup file brings back history.",
    restore_seed: "Restore hashes",
    restore_file: "Restore from file",
    dismiss: "Dismiss",
  },
  RedemptionsMenu: {
    accounting: "Accounting",
    units: "Units",
    settings: "Settings",
    export: {
      title: "Backup",
      never: "Wallet never backed up",
      today: "Wallet backed up today",
      days_ago: "Wallet backed up {n} day ago | Wallet backed up {n} days ago",
      shares: "Export shares",
      shares_caption: "Every share this wallet holds, all redemptions (JSON)",
      wallet: "Wallet backup",
      wallet_caption: "Vouchers, mines, history and shares (JSON)",
    },
  },
  ShareTransferBar: {
    remaining: "{ amount } remaining",
    delivered: "{ filled } of { amount } delivered",
    delivered_only: "{ filled } delivered",
    aria: "{ filled } of { amount } delivered",
  },
  ShareReplayControls: {
    timeline: "Share timeline",
    sound: "Share sounds",
    speed: "Replay speed",
  },
  RedemptionsTable: {
    empty_text: "No redemptions yet",
    empty_hint:
      "Redeem vouchers as hashrate to your pool. Open redemptions and past ones show up here.",
    active: "Active",
    past: "Past",
    show_more: "Show more",
    waiting: "Waiting for the first shares",
    no_progress: "Progress isn't available from this mine",
    progress: "{ filled } of { amount } delivered",
    progress_only: "{ filled } delivered",
    left: "{ time } left",
    started: "Started { date }",
    finished: "{ start } to { end }",
    charged: "Charged { spent } · { change } back",
    paused_redeemer: "Paused by you",
    paused_operator: "Paused by the mine",
    rig_wait: "Waiting for a rig",
    starts_in: "Starts in { time }",
    more_pools: "{ pool } and { count } more",
  },
  HistoryTable: {
    empty_text: "No history yet",
    row: {
      type_label: "Vouchers",
      date_label: "{ value } ago",
      labels: {
        mined: "Mined",
        purchased: "Purchased",
        swap: "Swap",
        paid: "Paid",
        received: "Received",
        sent: "Sent",
        unpaid: "Unpaid",
        expired: "Expired",
      },
    },
    actions: {
      check_status: {
        tooltip_text: "Check status",
      },
      receive: {
        tooltip_text: "Receive",
      },
      filter_pending: {
        label: "Filter pending",
      },
      show_all: {
        label: "Show all",
      },
    },
    old_token_not_found_error_text: "Old voucher not found",
  },
  InvoiceTable: {
    empty_text: "No invoices yet",
    row: {
      type_label: "Lightning",
      type_tooltip_text: "Click to copy",
      date_label: "{ value } ago",
    },
    actions: {
      check_status: {
        tooltip_text: "Check status",
      },
      filter_pending: {
        label: "Filter pending",
      },
      show_all: {
        label: "Show all",
      },
    },
  },
  RemoveMintDialog: {
    title: "Are you sure you want to delete this mine?",
    nickname: {
      label: "Nickname",
    },
    balances: {
      label: "Balances",
    },
    warning_text:
      "Note: Because this wallet is paranoid, your vouchers from this mine will not be actually deleted but will remain stored on your device. You will see it reappear if you re-add this mine later again.",
    inputs: {
      mint_url: {
        label: "@:global.inputs.mint_url.label",
      },
    },
    actions: {
      confirm: {
        label: "Remove mine",
      },
      cancel: {
        label: "@:global.actions.cancel.label",
      },
    },
  },
  ParseInputComponent: {
    placeholder: {
      default: "Voucher or Lightning address",
      receive: "Voucher",
      pay: "Lightning address or invoice",
    },
    qr_scanner: {
      title: "Scan QR Code",
      description: "Tap to scan an address",
    },
    paste_button: {
      label: "@:global.actions.paste.label",
    },
  },
  PayInvoiceDialog: {
    input_data: {
      title: "Pay Lightning",
      title_bolt12: "Pay Lightning Bolt12",
      inputs: {
        invoice_data: {
          label: "Lightning invoice or address",
        },
      },
      actions: {
        close: {
          label: "@:global.actions.close.label",
        },
        enter: {
          label: "@:global.actions.enter.label",
        },
        paste: {
          label: "@:global.actions.paste.label",
        },
        scan: {
          label: "@:global.actions.scan.label",
        },
      },
    },
    lnurlpay: {
      amount_exact_label: "{ payee } is requesting { value } { ticker }",
      amount_range_label:
        "{ payee } is requesting{br}between { min } and { max } { ticker }",
      sending_to_lightning_address: "Sending to { address }",
      inputs: {
        amount: {
          label: "Amount ({ ticker }) *",
        },
        comment: {
          label: "Comment (optional)",
        },
      },
      actions: {
        close: {
          label: "@:global.actions.close.label",
        },
        send: {
          label: "@:global.actions.send.label",
        },
      },
    },
    invoice: {
      title: "Pay { value }",
      paying: "Paying",
      paid: "Paid",
      fee: "Fee",
      memo: {
        label: "Memo",
      },
      processing_info_text: "Processing…",
      balance_too_low_warning_text: "Balance too low",
      actions: {
        close: {
          label: "@:global.actions.close.label",
        },
        pay: {
          label: "Pay",
          in_progress: "@:PayInvoiceDialog.invoice.processing_info_text",
          waiting_for_wallet: "Waiting for wallet…",
          error: "Error",
        },
      },
    },
  },
  EditMintDialog: {
    title: "Edit mine",
    inputs: {
      nickname: {
        label: "Nickname",
      },
      mint_url: {
        label: "@:global.inputs.mint_url.label",
      },
    },
    actions: {
      cancel: {
        label: "@:global.actions.cancel.label",
      },
      update: {
        label: "@:global.actions.update.label",
      },
    },
  },
  AddMintDialog: {
    pool: {
      title: "Do you trust this pool?",
      description:
        "Connect to this pool only if you trust it. It holds your ehash and the sats it pays out, and can stop running at any time.",
      add: "Add pool",
    },
    cashu: {
      title: "Do you trust this mint?",
      description:
        "Connect to this Cashu mint only if you trust it. It holds what you deposit there and can stop running at any time.",
      add: "Add mint",
    },
    title: "Do you trust this mine?",
    description:
      "Connect to this mine only if you trust it. Mines can stop running at any time.",
    unreachable_error_text:
      "This mine is not reachable. Check the URL and your connection, then try again.",
    inputs: {
      mint_url: {
        label: "@:global.inputs.mint_url.label",
      },
    },
    actions: {
      cancel: {
        label: "@:global.actions.cancel.label",
      },
      add_mint: {
        label: "@:global.actions.add_mint.label",
        in_progress: "Adding mine",
      },
    },
    audit_info: {
      label: "Audit info",
      actions: {
        show: {
          label: "Show",
        },
        hide: {
          label: "Hide",
        },
      },
    },
  },
  restore: {
    mnemonic_error_text: "Please enter a mnemonic",
    restore_mint_error_text: "Error restoring mine: { error }",
    prepare_info_text: "Preparing restore process …",
    restored_proofs_for_keyset_info_text:
      "Restored { restoreCounter } proofs for keyset { keysetId }",
    checking_proofs_for_keyset_info_text:
      "Checking proofs { startIndex } to { endIndex } for keyset { keysetId }",
    no_proofs_info_text: "No proofs found to restore",
    restored_amount_success_text: "Restored { amount }",
    restored_redemptions_text:
      "Found { count } redemption | Found { count } redemptions",
  },
  swap: {
    in_progress_warning_text: "Swap in progress",
    invalid_swap_data_error_text: "Invalid swap data",
    swap_error_text: "Error swapping",
  },
  TokenInformation: {
    fee: "Fee",
    unit: "Unit",
    fiat: "Fiat",
    p2pk: "P2PK",
    locked: "Locked",
    locked_to_you: "Locked to you",
    mint: "Mine",
    memo: "Memo",
    payment_request: "Payment request",
    nostr: "Nostr",
    token_copied: "Voucher copied to clipboard",
  },
};
