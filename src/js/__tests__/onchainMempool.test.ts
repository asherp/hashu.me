// Reading a deposit's transaction from Mempool (fetch faked): the explorer
// by address type, amount to the address, confirmations against the tip,
// and what happens when Mempool can't answer.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchAddressTxMetadata,
  fetchTxMetadata,
  onchainNetwork,
  onchainNetworkDisplay,
} from "src/js/onchain";

const ADDR = "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu";
let routes: Record<string, () => Response>;

beforeEach(() => {
  routes = {};
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const r = routes[url];
      if (!r) throw new Error(`unexpected ${url}`);
      return r();
    })
  );
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => vi.unstubAllGlobals());

const ok = (body: unknown) => () =>
  new Response(typeof body === "string" ? body : JSON.stringify(body));
const tx = (confirmedAt?: number) => ({
  txid: "ab",
  vout: [
    { scriptpubkey_address: ADDR, value: 3000 },
    { scriptpubkey_address: "bc1qother", value: 99 },
    { scriptpubkey_address: ADDR, value: 2000 },
  ],
  status: confirmedAt
    ? { confirmed: true, block_height: confirmedAt, block_time: 1700 }
    : { confirmed: false },
});

describe("a deposit address's transaction", () => {
  it("adds up what paid the address and counts confirmations", async () => {
    const api = "https://mempool.space/api";
    routes[`${api}/address/${ADDR}/txs`] = ok([
      { txid: "unrelated", vout: [{ scriptpubkey_address: "x" }] },
      tx(100),
    ]);
    routes[`${api}/blocks/tip/height`] = ok("101");
    const m = await fetchAddressTxMetadata(`bitcoin:${ADDR}?amount=1`, 3);
    expect(m).toMatchObject({
      txid: "ab",
      amount: 5000,
      confirmations: 2,
      confirmed: false,
      confirmationThreshold: 3,
      blockHeight: 100,
      url: "https://mempool.space/tx/ab",
    });
    routes[`${api}/blocks/tip/height`] = ok("102");
    expect((await fetchAddressTxMetadata(ADDR, 3))!.confirmed).toBe(true);
  });

  it("treats a confirmed tx as confirmed when the tip can't be read", async () => {
    const api = "https://mempool.space/api";
    routes[`${api}/address/${ADDR}/txs`] = ok([tx(100)]);
    routes[`${api}/blocks/tip/height`] = () =>
      new Response("down", { status: 503 });
    const m = await fetchAddressTxMetadata(ADDR, 6);
    expect(m).toMatchObject({ confirmations: 0, confirmed: true });
    expect(console.warn).toHaveBeenCalled();
  });

  it("returns nothing for an unpaid or unknown address, and fails on errors", async () => {
    const api = "https://mempool.space/api";
    routes[`${api}/address/${ADDR}/txs`] = ok([]);
    expect(await fetchAddressTxMetadata(ADDR)).toBe(null);
    expect(await fetchAddressTxMetadata("xyz")).toBe(null);
    routes[`${api}/address/${ADDR}/txs`] = () =>
      new Response("no", { status: 500 });
    await expect(fetchAddressTxMetadata(ADDR)).rejects.toThrow(
      "could not fetch address transactions"
    );
  });
});

describe("a transaction by id", () => {
  it("uses the explorer for the address type", async () => {
    const mutiny = "https://mutinynet.com/api";
    routes[`${mutiny}/tx/cd`] = ok(tx());
    routes[`${mutiny}/blocks/tip/height`] = ok("5");
    const m = await fetchTxMetadata("cd", 1, "tb1qsomething");
    expect(m).toMatchObject({
      confirmed: false,
      confirmations: 0,
      url: "https://mutinynet.com/tx/cd",
    });

    const testnet = "https://mempool.space/testnet/api";
    routes[`${testnet}/tx/ef`] = ok(tx(10));
    routes[`${testnet}/blocks/tip/height`] = ok("10");
    expect(
      await fetchTxMetadata("ef", 1, "mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn")
    ).toMatchObject({ confirmed: true, confirmations: 1 });

    routes["https://mempool.space/api/tx/gh"] = () =>
      new Response("", { status: 404 });
    await expect(fetchTxMetadata("gh")).rejects.toThrow(
      "could not fetch transaction"
    );
    expect(await fetchTxMetadata("ij", 1, "zzz")).toBe(null);
  });

  it("names the network by address", () => {
    expect(onchainNetwork("tb1qabc")).toBe("mutinynet");
    expect(onchainNetwork(ADDR)).toBe("bitcoin");
    expect(onchainNetworkDisplay("mutinynet")).toBe("Mutinynet");
    expect(onchainNetworkDisplay()).toBe("Bitcoin");
  });
});
