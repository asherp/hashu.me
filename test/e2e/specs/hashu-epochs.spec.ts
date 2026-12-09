// Vouchers dated to a future epoch, between two Hashu wallets, against a
// Hashu mine with epochs on (E2E_HASHU_EPOCHS=true; skipped otherwise).
// The mine swaps them only inside their epoch, so the wallet keeps the
// voucher's keyset when it receives or sends one. A stock wallet gets the
// mine's plain refusal instead (test/e2e/stock).
import { expect, test } from "../fixtures/test";
import { HASHU_URL, mineReady } from "../fixtures/hashu";
import { epochs, futureToken, rentLong } from "../stock/mine";
import { WalletUi } from "../pages/WalletUi";

test.describe.configure({ mode: "serial" });

async function hasEpochs(
  request: import("@playwright/test").APIRequestContext
) {
  const r = await request.get(`${HASHU_URL}/v1/hashu/epochs`);
  return r.ok();
}

/** A wallet of its own, with the project's settings (base URL, clipboard). */
async function newWallet(browser: import("@playwright/test").Browser) {
  const { baseURL, permissions, locale, reducedMotion, serviceWorkers } =
    test.info().project.use;
  const context = await browser.newContext({
    baseURL,
    permissions,
    locale,
    reducedMotion,
    serviceWorkers,
  });
  const page = await context.newPage();
  // The dev server compiles the app on its first visit, which can outlast
  // a click's timeout: wait for it once here.
  await page.goto("/");
  await expect(page.getByTestId("onboarding-start")).toBeVisible({
    timeout: 90_000,
  });
  return new WalletUi(page);
}

async function receiveToken(wallet: WalletUi, token: string) {
  await wallet.page.evaluate((t) => navigator.clipboard.writeText(t), token);
  await wallet.openReceive("ecash");
  await wallet.page.getByTestId("receive-ecash-paste").click();
  await wallet.page.getByTestId("receive-ecash").click();
}

async function futureRow(wallet: WalletUi, epoch: number) {
  await wallet.home("Mines");
  const card = wallet.mintCard(HASHU_URL);
  const row = card.locator(
    `[data-testid="epoch-row-future"][data-epoch="${epoch}"]`
  );
  if (!(await row.isVisible()))
    await card.getByTestId("mint-epochs-toggle").click();
  return row;
}

test("future-epoch vouchers move between Hashu wallets and stay in their epoch @serial", async ({
  browser,
  request,
}) => {
  const epochsOn = await hasEpochs(request);
  // The job that turns epochs on must not skip it.
  expect(epochsOn || process.env.E2E_HASHU_EPOCHS !== "true").toBe(true);
  test.skip(!epochsOn, "the mine runs without epochs");
  test.setTimeout(180_000);
  await mineReady(request);
  await rentLong(request);
  const next = (await epochs(request)).epoch + 1;

  // Alice receives 2,048 TiH dated to the next epoch: they stay in it.
  const alice = await newWallet(browser);
  await alice.onboard(HASHU_URL);
  await receiveToken(alice, await futureToken(request, next, 2048));
  await alice.closeFullscreenDialog().catch(() => {});
  const aliceRow = await futureRow(alice, next);
  await expect(aliceRow).toContainText("2,048");

  // She picks that epoch on the card: the balance shows it, and Send
  // sends from it. She sends Bob 1,024: the swap stays in the epoch.
  await aliceRow.click();
  await expect(aliceRow).toHaveAttribute("data-selected", "true");
  await expect(alice.balance).toContainText("2,048");
  await expect(alice.page.getByTestId("balance-epoch")).toContainText(
    `Epoch ${next}`
  );
  await alice.page.getByTestId("wallet-send").click();
  const amount = alice.page.locator(
    '[data-testid="epoch-send-amount"] input, input[data-testid="epoch-send-amount"]'
  );
  await amount.fill("1024");
  await alice.page.getByTestId("epoch-send-confirm").click();
  await alice.page.getByTestId("copy-ecash-token").click();
  const token = await alice.page.evaluate(() => navigator.clipboard.readText());
  expect(token).toMatch(/^cashuB/);
  await alice.closeFullscreenDialog().catch(() => {});
  await expect(await futureRow(alice, next)).toContainText("1,024");

  // Bob's wallet keeps them in that epoch too.
  const bob = await newWallet(browser);
  await bob.onboard(HASHU_URL);
  await receiveToken(bob, token);
  await bob.closeFullscreenDialog().catch(() => {});
  await expect(await futureRow(bob, next)).toContainText("1,024");
  await expect(bob.balance).toHaveText(/^\s*0 TiH\s*$/);

  // Locked to Bob's key (P2PK), the send is final before the epoch starts:
  // only Bob can claim it, and the mine checks his signature on a swap
  // inside the epoch.
  await bob.settings("p2pk");
  await bob.page
    .getByRole("button", { name: "Generate key", exact: true })
    .click();
  const bobKey = await bob.page
    .locator(".q-item__label")
    .filter({ hasText: /^0[23][a-f0-9]{64}$/ })
    .first()
    .innerText();
  await bob.home();

  const row = await futureRow(alice, next);
  await row.click();
  await alice.page.getByTestId("wallet-send").click();
  await amount.fill("512");
  await alice.page
    .locator(
      '[data-testid="epoch-send-lock"] input, input[data-testid="epoch-send-lock"]'
    )
    .fill(bobKey);
  await expect(alice.page.getByText(/final now/)).toBeVisible();
  await alice.page.getByTestId("epoch-send-confirm").click();
  await alice.page.getByTestId("copy-ecash-token").click();
  const locked = await alice.page.evaluate(() =>
    navigator.clipboard.readText()
  );
  expect(locked).toMatch(/^cashuB/);
  await alice.closeFullscreenDialog().catch(() => {});
  await expect(await futureRow(alice, next)).toContainText("512");

  await receiveToken(bob, locked);
  await bob.closeFullscreenDialog().catch(() => {});
  await expect(await futureRow(bob, next)).toContainText("1,536");
});
