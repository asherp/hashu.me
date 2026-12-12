import { boot } from "quasar/wrappers";
import { cashuDb } from "src/stores/dexie";
import { applyPendingMintMoves } from "src/js/mint-move";

/**
 * hashu.me: a saved mine that moved to a new address (checked while the
 * wallet ran, see src/js/mint-move.ts) is moved here, first thing at
 * start, before any store reads the URLs it rewrites.
 */
export default boot(async () => {
  try {
    const applied = await applyPendingMintMoves(localStorage, cashuDb);
    for (const m of applied) console.log(`[mint-move] ${m.from} -> ${m.to}`);
  } catch (e) {
    console.warn("[mint-move] not applied", e);
  }
});
