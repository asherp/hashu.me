import { expect, type Page } from "@playwright/test";
import { WalletPage } from "./WalletPage";

/** All mutations under test go through visible controls. Storage reads are oracles only. */
export class WalletUi extends WalletPage {
  constructor(page: Page) {
    super(page);
  }

  /** The wallet page, on a tab (Mines, Pools, Mints) or with History or
   * Redemptions opened from the menu. */
  async home(tab?: "Mines" | "Pools" | "Mints" | "History" | "Redemptions") {
    await this.page.goto("/");
    await expect(this.page.getByTestId("wallet-send")).toBeVisible();
    if (tab === "History" || tab === "Redemptions") {
      const key = tab.toLowerCase();
      await this.page.getByTestId("menu-button").click();
      await this.page.getByTestId(`menu-${key}`).click();
      await expect(this.page.getByTestId(`list-sheet-${key}`)).toBeVisible();
    } else if (tab) {
      await this.tab(tab);
    }
  }

  /** Clicks a wallet tab and waits for its panel to finish sliding in,
   * so its cards stay put (mid-slide they're re-rendered). */
  async tab(name: string) {
    await this.page.getByRole("tab", { name, exact: true }).click();
    await expect(
      this.page.locator('.q-tab-panels [class*="q-transition--"]')
    ).toHaveCount(0);
  }

  /** Goes home and to the tab that shows `url`'s card. */
  async showCard(url: string) {
    await this.home();
    for (const tab of ["Mines", "Mints", "Pools"]) {
      await this.tab(tab);
      const shown = await this.mintCard(url)
        .first()
        .waitFor({ timeout: 2000 })
        .then(() => true)
        .catch(() => false);
      if (shown) return;
    }
    await expect(this.mintCard(url)).toBeVisible();
  }

  async settings(section: string) {
    await this.page.goto(`/settings/${section}`);
    await expect(this.page.locator(".settings-sub-page")).toBeVisible();
  }

  mintCard(url: string) {
    return this.page
      .getByTestId("mint-card")
      .filter({ hasText: new URL(url).host });
  }

  async addMint(url: string, nickname = "", confirm = true) {
    await this.home("Mines");
    await this.page.getByTestId("add-account-mines").click();
    await this.page.getByTestId("add-mint-url").fill(url);
    await this.page.getByTestId("add-mint-nickname").fill(nickname);
    await this.page
      .locator(".add-mint-container")
      .getByRole("button", { name: "Add mine", exact: true })
      .click();
    if (confirm) {
      await this.page.getByTestId("confirm-add-mint").click();
      await expect(this.page.getByTestId("confirm-add-mint")).toBeHidden();
      await this.showCard(url);
    } else {
      await this.page.locator(".bottom-sheet-close:visible").click();
    }
  }

  async activateMint(url: string) {
    await this.showCard(url);
    await this.mintCard(url).click();
    await expect(this.mintCard(url)).toHaveClass(/q-item--active/);
  }

  async details(url: string) {
    await this.showCard(url);
    await this.mintCard(url).getByTestId("mint-details").click();
    // A card with settings of its own opens a menu: Settings, Details
    const item = this.page.getByTestId("card-menu-details");
    const menu = await item
      .waitFor({ state: "visible", timeout: 1500 })
      .then(() => true)
      .catch(() => false);
    if (menu) await item.click();
    await expect(this.page).toHaveURL(/mintdetails/);
  }

  async removeMint(url: string, confirm = true) {
    await this.details(url);
    await this.page.locator(".delete-button").click();
    const dialog = this.page.locator(".remove-mint-dialog");
    await expect(dialog).toBeVisible();
    await dialog
      .getByRole("button", {
        name: confirm ? "Remove mine" : "Cancel",
        exact: true,
      })
      .click();
    await expect(dialog).toBeHidden();
  }

  async editMint(
    url: string,
    nickname: string,
    replacementUrl = url,
    save = true
  ) {
    await this.details(url);
    await this.page.getByText("Edit mine", { exact: true }).click();
    const dialog = this.page.locator(".edit-mint-dialog");
    await dialog.locator("textarea").nth(0).fill(replacementUrl);
    await dialog.locator("textarea").nth(1).fill(nickname);
    await dialog
      .getByRole("button", { name: save ? "Update" : "Cancel", exact: true })
      .click();
    await expect(dialog).toBeHidden();
  }

  async sendEcash(amount: number) {
    await this.openSend("ecash");
    await this.enterAmount(amount);
    await this.page.getByTestId("send-ecash").click();
    await this.page.getByTestId("copy-ecash-token").click();
    const token = await this.page.evaluate(() =>
      navigator.clipboard.readText()
    );
    expect(token).toMatch(/^cashu[AB]/);
    return token;
  }

  async pasteEcash(token: string) {
    await this.page.evaluate(
      (value) => navigator.clipboard.writeText(value),
      token
    );
    await this.openReceive("ecash");
    await this.page.getByTestId("receive-ecash-paste").click();
  }

  async toggleSetting(label: string, enabled: boolean) {
    const row = this.page
      .locator(".q-item")
      .filter({ has: this.page.getByText(label, { exact: true }) });
    const toggle = row.getByRole("switch");
    await expect(toggle).toBeVisible();
    if ((await toggle.getAttribute("aria-checked")) !== String(enabled))
      await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", String(enabled));
  }

  async stored(key: string) {
    return this.page.evaluate((name) => localStorage.getItem(name), key);
  }
}
