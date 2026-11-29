export enum PaymentMethod {
  Bolt11 = "bolt11",
  Bolt12 = "bolt12",
  Bolt12Subpayment = "bolt12-subpayment",
  Onchain = "onchain",
  OnchainSubpayment = "onchain-subpayment",
  // hashu.me: redeem TiH vouchers as hashrate sent to a mining pool.
  Hashrate = "hashrate",
  // hashu.me: buy TiH vouchers with bitcoin on-chain from a Hashu mint
  // (NUT-04 method `onchain` with a fixed amount, not NUT-26). Kept apart
  // from Onchain so Cashu.me's amountless on-chain code never touches it.
  HashuOnchain = "hashu-onchain",
}

export enum UnifiedTransactionType {
  Ecash = "ecash",
  Lightning = "lightning",
  Onchain = "onchain",
}
