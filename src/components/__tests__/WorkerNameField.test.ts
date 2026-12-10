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
import { useSettingsStore } from "src/stores/settings";

const wallet = vi.hoisted(() => ({ invoiceHistory: [] as any[] }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet }));

let PoolSettingsForm: any;
let FallbackPoolsForm: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  PoolSettingsForm = (await import("../PoolSettingsForm.vue")).default;
  FallbackPoolsForm = (await import("../FallbackPoolsForm.vue")).default;
});
beforeEach(() => {
  localStorage.clear();
  wallet.invoiceHistory = [];
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = "";
});

async function mountIt(c: any, props: any = {}) {
  wrapper = await mountApp(c, {
    props,
    global: { stubs: { RouterLink: true } },
  });
  await settle();
  return wrapper;
}

describe("worker history", () => {
  const ADDR = "bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh";
  const redemption = (pool_url: string, worker_name: string) => ({
    method: "hashrate",
    quote: `q-${worker_name}`,
    mint: "https://mine.example",
    request: JSON.stringify({ pool_url, worker_name, amount_tih: 1024 }),
    amount: -1024,
    status: "paid",
    date: "2026-12-01 10:00:00",
  });

  async function withHistory(rows: any[]) {
    wallet.invoiceHistory = rows;
  }

  it("suggests the workers used at the chosen pool, and still takes typing", async () => {
    await withHistory([
      redemption("stratum+tcp://mine.ocean.xyz:3334", `${ADDR}.rig1`),
      redemption("stratum+tcp://mine.ocean.xyz:3334", `${ADDR}.rig2`),
      redemption("stratum+tcp://other.example:1", "bob"),
    ]);
    const settings = useSettingsStore();
    settings.hashuPoolId = "ocean";
    settings.hashuWorkerName = `${ADDR}.rig1`;
    const w = await mountIt(PoolSettingsForm);
    expect(w.vm.workerOptions).toEqual([`${ADDR}.rig1`, `${ADDR}.rig2`]);
    const field = w.findComponent({ name: "WorkerNameField" });
    const select = field.findComponent({ name: "QSelect" });
    expect(select.exists()).toBe(true);
    // Opening the list shows every past name, until the user types.
    const shown = () => select.props("options");
    select.vm.$emit("filter", `${ADDR}.rig1`, (fn: () => void) => fn());
    await settle();
    expect(shown()).toEqual([`${ADDR}.rig1`, `${ADDR}.rig2`]);
    select.vm.$emit("inputValue", "RIG2");
    select.vm.$emit("filter", "RIG2", (fn: () => void) => fn());
    await settle();
    expect(settings.hashuWorkerName).toBe("RIG2");
    expect(shown()).toEqual([`${ADDR}.rig2`]);
    expect(w.vm.workerOptions).toEqual([`${ADDR}.rig1`, `${ADDR}.rig2`]);
    select.vm.$emit("filter", "", (fn: () => void) => fn());
    await settle();
    expect(shown()).toHaveLength(2);
    select.vm.$emit("popupHide");
    select.vm.$emit("filter", "RIG2", (fn: () => void) => fn());
    await settle();
    expect(shown()).toHaveLength(2);
    // Picking one saves it; typing a new name saves that.
    select.vm.$emit("update:modelValue", `${ADDR}.rig2`);
    await settle();
    expect(settings.hashuWorkerName).toBe(`${ADDR}.rig2`);
    select.vm.$emit("inputValue", `${ADDR}.new`);
    await settle();
    expect(settings.hashuWorkerName).toBe(`${ADDR}.new`);
    select.vm.$emit("update:modelValue", null);
    await settle();
    expect(settings.hashuWorkerName).toBe("");
  });

  it("shows a past-workers header when the list opens", async () => {
    await withHistory([
      redemption("stratum+tcp://mine.ocean.xyz:3334", `${ADDR}.rig1`),
    ]);
    useSettingsStore().hashuPoolId = "ocean";
    const w = await mountIt(PoolSettingsForm);
    const select = w
      .findComponent({ name: "WorkerNameField" })
      .findComponent({ name: "QSelect" });
    (select.vm as any).showPopup();
    await settle();
    expect(document.body.textContent).toContain("Used at this pool before");
  });

  it("shortens a payout address so the label stays readable", async () => {
    const Field = (await import("../WorkerNameField.vue")).default;
    const w = await mountIt(Field, { options: ["x"] });
    expect(w.vm.parts(`${ADDR}.rig1`)).toEqual({
      account: "bc1qxy2k…hx0wlh",
      label: "rig1",
    });
    expect(w.vm.parts("alice.rig")).toEqual({ account: "alice", label: "rig" });
    expect(w.vm.parts(ADDR)).toEqual({ account: "bc1qxy2k…hx0wlh", label: "" });
  });

  it("is a plain field at a pool with no past workers", async () => {
    await withHistory([]);
    useSettingsStore().hashuPoolId = "braiins";
    const w = await mountIt(PoolSettingsForm);
    expect(w.vm.workerOptions).toEqual([]);
    const field = w.findComponent({ name: "WorkerNameField" });
    expect(field.findComponent({ name: "QSelect" }).exists()).toBe(false);
    await w.find('[data-testid="pool-worker"]').setValue("alice");
    expect(useSettingsStore().hashuWorkerName).toBe("alice");
    field.findComponent({ name: "QInput" }).vm.$emit("blur");
    expect(field.emitted("commit")?.[0]).toEqual(["alice"]);
  });

  it("suggests a backup pool's past workers", async () => {
    await withHistory([redemption("stratum+tcp://b.example:1", "bob.1")]);
    const settings = useSettingsStore();
    const w = await mountIt(FallbackPoolsForm);
    w.vm.add();
    w.vm.update(0, { poolId: "other", poolUrl: "stratum+tcp://b.example:2" });
    await settle();
    expect(w.vm.workerOptions(settings.hashuFallbackPools[0])).toEqual([
      "bob.1",
    ]);
    const field = w.findComponent({ name: "WorkerNameField" });
    field.vm.$emit("update:modelValue", "bob.1");
    await settle();
    expect(settings.hashuFallbackPools[0].workerName).toBe("bob.1");
  });

  it("removes a mistyped name from the list for good, keeping history", async () => {
    const { usePoolAccountsStore } = await import("src/stores/poolAccounts");
    const typo = redemption(
      "stratum+tcp://stratum.braiins.com:3333",
      "asherr.rig"
    );
    await withHistory([
      typo,
      redemption("stratum+tcp://stratum.braiins.com:3333", "asher.rig"),
    ]);
    const settings = useSettingsStore();
    settings.hashuPoolId = "braiins";
    const w = await mountIt(PoolSettingsForm);
    expect(w.vm.workerOptions).toEqual(["asherr.rig", "asher.rig"]);
    w.findComponent({ name: "WorkerNameField" }).vm.$emit(
      "remove",
      "asherr.rig"
    );
    await settle();
    expect(w.vm.workerOptions).toEqual(["asher.rig"]);
    expect(wallet.invoiceHistory).toContain(typo);
    // Typed in again: back on the list when the field is left.
    const field = w.findComponent({ name: "WorkerNameField" });
    field.vm.$emit("commit", "ASHERR.rig");
    await settle();
    expect(w.vm.workerOptions).toEqual(["asherr.rig", "asher.rig"]);
    field.vm.$emit("commit", "someone.new");
    field.vm.$emit("remove", "asherr.rig");
    await settle();
    expect(
      JSON.parse(localStorage.getItem("hashu.hiddenWorkers")!)
    ).toHaveLength(1);
    // Removing it again, or at no pool, changes nothing.
    const store = usePoolAccountsStore();
    store.hideWorker("stratum+tcp://stratum.braiins.com:1", "ASHERR.rig");
    store.hideWorker("", "x");
    expect(store.hiddenWorkers).toHaveLength(1);
  });

  it("removes a backup pool's past name", async () => {
    await withHistory([
      redemption("stratum+tcp://b.example:1", "bob.1"),
      redemption("stratum+tcp://b.example:1", "bob.2"),
    ]);
    const settings = useSettingsStore();
    const w = await mountIt(FallbackPoolsForm);
    w.vm.add();
    w.vm.update(0, { poolId: "other", poolUrl: "stratum+tcp://b.example:2" });
    await settle();
    w.findComponent({ name: "WorkerNameField" }).vm.$emit("remove", "bob.1");
    await settle();
    expect(w.vm.workerOptions(settings.hashuFallbackPools[0])).toEqual([
      "bob.2",
    ]);
    w.findComponent({ name: "WorkerNameField" }).vm.$emit("commit", "bob.1");
    await settle();
    expect(w.vm.workerOptions(settings.hashuFallbackPools[0])).toEqual([
      "bob.1",
      "bob.2",
    ]);
  });

  it("has a remove button on each listed name", async () => {
    const Field = (await import("../WorkerNameField.vue")).default;
    const w = await mountIt(Field, { options: ["alice.rig"] });
    const select = w.findComponent({ name: "QSelect" });
    const slot = (select.vm as any).$slots.option;
    expect(slot).toBeTruthy();
    const row = await mountApp({
      render: () => slot({ opt: "alice.rig", itemProps: {} }),
    });
    expect(row.text()).toContain("alice");
    await row.find('[data-testid="worker-history-remove"]').trigger("click");
    expect(w.emitted("remove")?.[0]).toEqual(["alice.rig"]);
    row.unmount();
    await w.setProps({ modelValue: "alice.x" });
    select.vm.$emit("blur");
    expect(w.emitted("commit")?.[0]).toEqual(["alice.x"]);
  });
});
