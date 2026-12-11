import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { VueWrapper } from "@vue/test-utils";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { useUiStore } from "src/stores/ui";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { useMintsStore } from "src/stores/mints";

let PoolMineDialog: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  PoolMineDialog = (await import("../PoolMineDialog.vue")).default;
});
beforeEach(() => {
  localStorage.clear();
  useMintsStore().mints = [];
  const pools = usePoolAccountsStore();
  pools.accounts = [];
  pools.customPools = [];
  pools.hiddenAuto = [];
  pools.selectedCard = "";
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.restoreAllMocks();
  document.body.innerHTML = "";
  useUiStore().showPoolMineDialog = false;
});

async function open() {
  wrapper = await mountApp(PoolMineDialog);
  useUiStore().showPoolMineDialog = true;
  await settle(4);
  return wrapper;
}
const text = (id: string) =>
  document
    .querySelector(`[data-testid="pool-mine-${id}"]`)
    ?.textContent?.trim();

describe("PoolMineDialog", () => {
  it("shows the shown pool's stratum settings and the wallet's username", async () => {
    usePoolAccountsStore().accounts = [
      { id: "pa_1", provider: "public-pool", address: "bc1qmeexample" },
    ] as any;
    const w = await open();
    expect(w.vm.name).toBe("public-pool.io");
    expect(text("url")).toBe("stratum+ssl://public-pool.io:4333");
    expect(text("host")).toBe("public-pool.io");
    expect(text("port")).toBe("4333");
    expect(text("user")).toBe("bc1qmeexample");
    expect(text("password")).toBe("x");
    expect(text("tls")).toBeTruthy();
    expect(text("no-user")).toBeUndefined();
    expect(text("v2")).toBeUndefined();
    const copy = vi.spyOn(w.vm, "copyText").mockImplementation(() => {});
    (
      document.querySelector(
        '[data-testid="pool-mine-dialog"] .q-btn[aria-label^="Copy"]'
      ) as HTMLElement
    ).click();
    await settle();
    expect(copy).toHaveBeenCalled();
  });

  it("asks for the user's own username when the card doesn't know it, and notes SV2", async () => {
    usePoolAccountsStore().customPools = [
      "stratum2+tcp://v2.example/9bXiEd8boQVhq7WddEcERUL5tyyJVFYdU8th3HfbNXK3Yw6GRXh",
    ];
    await open();
    expect(text("host")).toBe("v2.example");
    expect(text("port")).toBeUndefined();
    expect(text("user")).toBeUndefined();
    expect(text("no-user")).toContain("username or payout address");
    expect(text("v2")).toBeTruthy();
  });

  it("says so when there is no pool to show", async () => {
    const w = await open();
    expect(w.vm.setup).toEqual({ parts: null, user: "" });
    expect(text("no-url")).toBeTruthy();
  });
});
