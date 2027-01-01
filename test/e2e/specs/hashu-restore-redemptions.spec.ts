import { expect, test } from "../fixtures/test";
import {
  HASHU_URL,
  mineReady,
  passPoolCheck,
  redemptions,
  rentCapacity,
  settle,
} from "../fixtures/hashu";
import { WalletUi } from "../pages/WalletUi";

// Shares the mine's capacity and redemption queue with hashu-mine.spec.ts.
test.describe.configure({ mode: "default" });

test("restoring from the seed brings back redemptions", async ({
  page,
  browser,
  request,
}) => {
  await mineReady(request);
  // Mines from before the lookup route have nothing to find.
  const probe = await request.post(
    `${HASHU_URL}/v1/hashu/redemptions/restore`,
    {
      data: { secrets: [] },
    }
  );
  test.skip(probe.status() === 404, "mine has no redemption restore route");
  await rentCapacity(request);

  const name = `bc1qhashue2etest0000000000000000000000000.r${Date.now()}`;
  const wallet = new WalletUi(page);
  await wallet.onboard(HASHU_URL);
  await wallet.openReceive("lightning");
  await wallet.enterAmount(3); // PiH: Auto scale fits the 1 PiH minimum
  await page.getByTestId("create-payment-request").click();
  await expect(wallet.balance).toHaveText(/3 PiH/);
  await wallet.closeFullscreenDialog();

  await passPoolCheck(page);
  await page.getByTestId("wallet-send").click();
  await page.getByTestId("send-hashrate-option").click();
  await page.getByTestId("pool-worker").fill(name);
  await page.getByTestId("redeem-amount").fill("2");
  await page.getByTestId("redeem-submit").click();
  await expect(page.getByTestId("redeem-details")).toBeVisible();
  let open: Awaited<ReturnType<typeof redemptions>> = [];
  await expect
    .poll(
      async () =>
        (open = (
          await redemptions(request)
        ).filter((r) => r.worker_name === name)).length
    )
    .toBe(1);
  await settle(request, open[0].id);
  await expect(wallet.balance).toHaveText(/2 PiH/, { timeout: 30_000 });

  await wallet.settings("backup");
  await page.getByTestId("reveal-seed").click();
  const mnemonic = await page.locator("textarea").inputValue();

  // A fresh browser: no database, only the seed.
  const context = await browser.newContext({ serviceWorkers: "block" });
  try {
    const restored = new WalletUi(await context.newPage());
    await restored.onboard(HASHU_URL);
    await restored.page.goto("/restore");
    await restored.page.locator("textarea").fill(mnemonic);
    await restored.page
      .getByRole("button", { name: "Select All", exact: true })
      .click();
    await restored.page
      .getByRole("button", { name: /Restore.*mine/i })
      .first()
      .click();
    await expect(
      restored.page.getByText("Found 1 redemption", { exact: true })
    ).toBeVisible({ timeout: 60_000 });
    await restored.home("Redemptions");
    const sheet = restored.page.getByTestId("list-sheet-redemptions");
    // Settled with nothing delivered: the 1 PiH floor charged, 1 PiH back.
    await expect(sheet).toContainText("Charged 1 PiH");
    await expect(sheet).toContainText(name.slice(0, 20));
    await expect(restored.balance).toHaveText(/2 PiH/);
  } finally {
    await context.close();
  }
});
