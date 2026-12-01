import { expect, test } from "../fixtures/test";
import { MINT_A_URL, MINT_B_URL } from "../fixtures/mint";
import { WalletUi } from "../pages/WalletUi";

// Swaps between mints (melt at one, mint at another) are off in Hashu
// wallets (MULTI_MINT_SWAPS_ENABLED in src/js/hashu.ts), so upstream's
// swap specs are retired; receiving from an unknown mint stays.

test("receives an unknown-mint token through a deep link after the receive-and-trust action", async ({
  page,
  browser,
}) => {
  const sender = new WalletUi(page);
  await sender.onboard(MINT_B_URL);
  await sender.mintBolt11(50);
  const token = await sender.sendEcash(20);
  const context = await browser.newContext({
    permissions: ["clipboard-read", "clipboard-write"],
    serviceWorkers: "block",
  });
  try {
    const receiver = new WalletUi(await context.newPage());
    await receiver.onboard(MINT_A_URL);
    await receiver.page.goto(`/?token=${encodeURIComponent(token)}`);
    await expect(
      receiver.page
        .getByText(new URL(MINT_B_URL).hostname, { exact: false })
        .first()
    ).toBeVisible();
    await expect(receiver.page.getByTestId("receive-ecash")).toBeVisible();
    await receiver.closeFullscreenDialog();
    await receiver.home("Accounts");
    await expect(receiver.mintCard(MINT_B_URL)).toHaveCount(0);
    await expect.poll(() => receiver.balanceSats()).toBe(0);
    await receiver.page.goto(`/?token=${encodeURIComponent(token)}`);
    await receiver.page.getByTestId("receive-ecash").click();
    await expect.poll(() => receiver.balanceSats()).toBe(20);
    await receiver.home("Accounts");
    await expect(receiver.mintCard(MINT_B_URL)).toBeVisible();
    await receiver.page.reload();
    await expect.poll(() => receiver.balanceSats()).toBe(20);
  } finally {
    await context.close();
  }
});
