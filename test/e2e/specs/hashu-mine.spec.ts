import { expect, test } from "../fixtures/test";
import {
  HASHU_URL,
  mineReady,
  passPoolCheck,
  redemptions,
  rentCapacity,
  settle,
} from "../fixtures/hashu";
import { WalletPage } from "../pages/WalletPage";

/** A worker name of its own per test, to find its redemption. */
const worker = () => `bc1qhashue2etest0000000000000000000000000.r${Date.now()}`;

// These tests share the mine's capacity and redemption queue: keep them in
// order, in one worker.
test.describe.configure({ mode: "default" });

test.beforeEach(async ({ request }) => {
  await mineReady(request);
  await rentCapacity(request);
});

/** Auto scale types a buy in the unit fitting the mine's 1 PiH minimum. */
async function buy(wallet: WalletPage, pih: number, submit = true) {
  await wallet.openReceive("lightning");
  await expect(
    wallet.page.locator(".dialog-header", { hasText: "Buy with Lightning" })
  ).toBeVisible();
  await wallet.enterAmount(pih);
  if (submit) await wallet.page.getByTestId("create-payment-request").click();
}

test("connects to a Hashu mine by its address and shows its price", async ({
  page,
}) => {
  const wallet = new WalletPage(page);
  await wallet.onboard(HASHU_URL);

  await expect(wallet.balance).toHaveAttribute("data-unit", "tih");
  await expect(wallet.balance).toHaveText(/^\s*0 TiH\s*$/);
  // The mine is named by its address; its own name ("Hashu") is secondary.
  await expect(page.getByText(`Mine: 127.0.0.1:8088`)).toBeVisible();
  // 600 msat/PiH, the mine's price, auto scaled up until it is at least
  // 1 sat: per EiH.
  // The mine card's chip shows it; the mine line under the balance doesn't.
  await expect(page.getByTestId("mint-hashprice").first()).toContainText(
    "614 sats/EiH"
  );
  await expect(page.getByTestId("balance-hashprice")).toHaveCount(0);
});

test("buys TiH over Lightning and keeps them across a reload", async ({
  page,
}) => {
  const wallet = new WalletPage(page);
  await wallet.onboard(HASHU_URL);
  await buy(wallet, 2);
  // 2,048 TiH at 600 msat/PiH is 1.2 sat: the invoice rounds up to 2.
  await expect(wallet.balance).toHaveText(/2 PiH/);
  await wallet.closeFullscreenDialog();

  await page.reload();
  await expect(page.getByTestId("wallet-send")).toBeVisible();
  await expect(wallet.balance).toHaveText(/2 PiH/);
});

test("refuses to buy less than the mine's minimum", async ({ page }) => {
  const wallet = new WalletPage(page);
  await wallet.onboard(HASHU_URL);
  await buy(wallet, 0.5, false);
  // The mine sells 1 PiH (1,024 TiH) at least: no invoice for less.
  await expect(page.getByTestId("create-payment-request")).toBeDisabled();
});

test("redeems to a pool, and the change comes back when the mine settles", async ({
  page,
  request,
}) => {
  const wallet = new WalletPage(page);
  const name = worker();
  await wallet.onboard(HASHU_URL);
  await buy(wallet, 3);
  await expect(wallet.balance).toHaveText(/3 PiH/);
  await wallet.closeFullscreenDialog();

  await passPoolCheck(page);
  await page.getByTestId("wallet-send").click();
  await page.getByTestId("send-hashrate-option").click();
  await page.getByTestId("pool-worker").fill(name);
  // Typed in the display unit (Auto scale: PiH at this balance).
  // (The test id sits on the input itself; its label names the unit.)
  await expect(page.getByLabel("Amount (PiH)")).toBeVisible();
  // Below the mine's minimum (512 TiH): refused before anything is spent.
  await page.getByTestId("redeem-amount").fill("0.5");
  await expect(page.getByTestId("redeem-submit")).toBeDisabled();
  await page.getByTestId("redeem-amount").fill("2");
  await page.getByTestId("redeem-submit").click();
  await expect(page.getByTestId("redeem-details")).toBeVisible();

  // The mine has it, for the pool and worker the wallet sent.
  let open: Awaited<ReturnType<typeof redemptions>> = [];
  await expect
    .poll(
      async () =>
        (open = (
          await redemptions(request)
        ).filter((r) => r.worker_name === name)).length
    )
    .toBe(1);
  expect(open[0]).toMatchObject({
    amount_tih: 2048,
    pool_url: "stratum+tcp://mine.ocean.xyz:3334",
  });
  // The 2 PiH are held while it runs.
  await expect(wallet.balance).toHaveText(/1 PiH/);

  // Nothing delivered: the mine charges its 1 PiH floor and returns the
  // other 1 PiH as change, which the wallet takes back.
  expect(await settle(request, open[0].id)).toMatchObject({
    spent_tih: 1024,
    change_tih: 1024,
  });
  await expect(page.getByTestId("redeem-details")).toContainText("1 PiH", {
    timeout: 30_000,
  });
  await expect(wallet.balance).toHaveText(/2 PiH/, { timeout: 30_000 });
});
