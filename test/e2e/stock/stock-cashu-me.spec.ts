// Stock Cashu.me (cashubtc/cashu.me, unmodified) against a Hashu mine with
// epochs on. Hashu vouchers are ordinary Cashu tokens, so wallets that
// aren't ours will hold them: this keeps checking that a stock wallet can
// add the mine, buy, receive and send hashes across an epoch change, and
// that what Hashu doesn't offer (Lightning payouts, redemption) fails
// cleanly there. See test/e2e/stock/README.md.
import { expect, test, type Page } from "@playwright/test";
import { HASHU_URL, mineReady } from "../fixtures/hashu";
import { currentToken, epochs, futureToken, rentLong, rotateTo } from "./mine";

test.describe.configure({ mode: "serial" });

let page: Page;
let startEpoch: number;

const balance = () =>
  page.getByTestId("wallet-balance").filter({ visible: true });

async function enterAmount(amount: number) {
  const keyboard = page.locator(".numeric-keyboard:visible");
  await expect(keyboard).toBeVisible();
  for (const digit of String(amount)) {
    await keyboard.getByRole("button", { name: digit, exact: true }).click();
  }
}

async function closeDialogs() {
  await page.keyboard.press("Escape");
  const close = page.locator("button.floating-close-btn:visible");
  if (await close.count())
    await close
      .first()
      .click({ timeout: 5_000 })
      .catch(() => {});
}

async function receiveToken(token: string) {
  await page.evaluate((t) => navigator.clipboard.writeText(t), token);
  await page.getByTestId("wallet-receive").click();
  await page.getByTestId("receive-ecash-option").click();
  await page.getByTestId("receive-ecash-paste").click();
  await page.getByTestId("receive-ecash").click();
}

async function sendEcash(amount: number) {
  await page.getByTestId("wallet-send").click();
  await page.getByTestId("send-ecash-option").click();
  await enterAmount(amount);
  await page.getByTestId("send-ecash").click();
  await page.getByTestId("copy-ecash-token").click();
  return page.evaluate(() => navigator.clipboard.readText());
}

test.beforeAll(async ({ browser, request }) => {
  await mineReady(request);
  await rentLong(request);
  startEpoch = (await epochs(request)).epoch;
  page = await browser.newPage();
  // Only the local mine and wallet: no Nostr relays, price feeds or mint
  // discovery, as in the other browser tests.
  await page.route("**/*", (route) => {
    const host = new URL(route.request().url()).hostname;
    return host === "127.0.0.1" || host === "localhost"
      ? route.continue()
      : route.abort("blockedbyclient");
  });
  await page.routeWebSocket(/^wss?:\/\/(?!127\.0\.0\.1|localhost)/, (ws) =>
    ws.close()
  );
});

test.afterAll(async () => {
  await page?.close();
});

test("adds the mine and shows its unit", async () => {
  await page.goto("/");
  await page.getByTestId("onboarding-start").click();
  await page.getByTestId("onboarding-next").click();
  await page.getByTestId("onboarding-create-wallet").click();
  await page.getByTestId("onboarding-seed-confirmed").click();
  await page.getByTestId("onboarding-next").click();
  await page
    .getByTestId("onboarding-mint-url")
    .locator("input")
    .fill(HASHU_URL);
  await page.getByTestId("onboarding-add-mint").click();
  // The trust sheet names the mine by its NUT-06 name.
  await expect(page.getByText("Hashu", { exact: true }).first()).toBeVisible();
  await page.getByTestId("confirm-add-mint").click();
  await expect(page.getByTestId("confirm-add-mint")).toBeHidden();
  await page.getByTestId("onboarding-next").click();
  // Cashu.me formats a three-letter unit as a currency code.
  await expect(balance()).toHaveText(/TIH\s*0\.00/);
  await expect(page.getByText("Mint: Hashu")).toBeVisible();
});

test("refuses to buy under the mine's minimum, with its reason", async () => {
  await page.getByTestId("wallet-receive").click();
  await page.getByTestId("receive-lightning-option").click();
  await enterAmount(512);
  await page.getByTestId("create-payment-request").click();
  await expect(page.getByText(/between `1024`/).first()).toBeVisible();
  await closeDialogs();
});

test("buys hashes over Lightning", async () => {
  await page.getByTestId("wallet-receive").click();
  await page.getByTestId("receive-lightning-option").click();
  await enterAmount(2048);
  await page.getByTestId("create-payment-request").click();
  await expect(balance()).toHaveText(/TIH\s*2,048\.00/);
  await closeDialogs();
});

test("receives a token sent from another wallet", async ({ request }) => {
  await receiveToken(await currentToken(request, 1024));
  await expect(balance()).toHaveText(/TIH\s*3,072\.00/);
  await closeDialogs();
});

test("sends ecash, and offers no Lightning payout", async () => {
  await page.getByTestId("wallet-send").click();
  await expect(page.getByTestId("send-ecash-option")).toBeVisible();
  // The mine declares no bolt11 melt, so Send offers no Lightning.
  await expect(page.getByTestId("send-lightning-option")).toHaveCount(0);
  await page.keyboard.press("Escape");
  expect(await sendEcash(1024)).toMatch(/^cashuB/);
  await expect(balance()).toHaveText(/TIH\s*2,048\.00/);
  await closeDialogs();
});

test("refuses to pay a Lightning invoice, cleanly", async ({ request }) => {
  const { request: invoice } = await (
    await request.post(`${HASHU_URL}/v1/mint/quote/bolt11`, {
      data: { amount: 1024, unit: "tih" },
    })
  ).json();
  await page.goto(`/?lightning=${invoice}`);
  const input = page.getByTestId("payment-request-input").locator("textarea");
  await input.fill(invoice);
  await input.press("Enter");
  await expect(
    page.getByText("None of your mints support BOLT11 invoices")
  ).toBeVisible();
  await expect(balance()).toHaveText(/TIH\s*2,048\.00/);
  await page.goto("/");
});

let expired: string;
let future: string;

test("refuses a voucher dated to a future epoch, and keeps it", async ({
  request,
}) => {
  expired = await currentToken(request, 1024);
  future = await futureToken(request, startEpoch + 1, 1024);
  await receiveToken(future);
  await expect(page.getByText(/Error receiving tokens/).first()).toBeVisible();
  await expect(balance()).toHaveText(/TIH\s*2,048\.00/);
  await closeDialogs();
});

// Known defect, on the mine's side: the refusal reads "StaleKeysetError:
// Mint rejected a stale keyset; refresh the snapshot (loadMint(true))",
// cashu-ts's reading of cdk's "Unknown Keyset". The mine should say when
// the voucher's epoch starts. Remove test.fail once it does.
test("explains a future-epoch voucher in plain words", async () => {
  test.fail();
  await receiveToken(future);
  await expect(page.getByText(/epoch/i).first()).toBeVisible({
    timeout: 10_000,
  });
  await closeDialogs();
});

test("keeps working across an epoch change", async ({ request }) => {
  await closeDialogs();
  await rotateTo(request, startEpoch + 1);
  await page.reload();
  // Vouchers of the old epoch still count, and still send: the wallet's
  // first swap names the now inactive keyset, then it reloads and retries.
  await expect(balance()).toHaveText(/TIH\s*2,048\.00/);
  expect(await sendEcash(1024)).toMatch(/^cashuB/);
  await expect(balance()).toHaveText(/TIH\s*1,024\.00/);
  await closeDialogs();
  // A token of the old epoch converts 1:1 into the current one.
  await receiveToken(expired);
  await expect(balance()).toHaveText(/TIH\s*2,048\.00/);
  await closeDialogs();
  // The future voucher's epoch has started: now it receives.
  await receiveToken(future);
  await expect(balance()).toHaveText(/TIH\s*3,072\.00/);
  await closeDialogs();
});
