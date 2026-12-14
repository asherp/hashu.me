// The wallet's own terms: Hashu.me's text (not Cashu.me's), naming the
// mine's address and the parts of the wallet the terms are about.
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import WalletTermsText, {
  WALLET_TERMS_UPDATED,
} from "src/components/WalletTermsText.vue";

describe("WalletTermsText", () => {
  const text = () => mount(WalletTermsText).text();

  it("is Hashu.me's own terms, crediting the Cashu.me fork", () => {
    const t = text();
    expect(t).toContain("Hashu.me Wallet Terms of Use");
    expect(t).toContain(`Last updated ${WALLET_TERMS_UPDATED}`);
    expect(t).toContain("started as a fork of the open-source Cashu.me");
    expect(t).not.toMatch(/agreement between you and Cashu\.me/i);
  });

  it("says the wallet is not a seller and names the mine", () => {
    const t = text();
    expect(t).toContain("The wallet sells nothing");
    expect(t).toContain("mine.hashu.io");
    expect(t).toContain("mint.hashu.io is an older address");
  });

  it("covers vouchers, epochs, Hashpool and privacy", () => {
    const t = text();
    expect(t).toContain("Chaumian hash vouchers");
    expect(t).toContain("Hashu never pays out sats");
    expect(t).toContain("Expired epochs");
    expect(t).toContain("mint.hashpool.dev");
    expect(t).toContain("mempool.space");
    expect(t).toContain("terms@hashu.io");
    expect(t).toContain("security@hashu.io");
  });

  it("links the mine's own terms", () => {
    const link = mount(WalletTermsText).find(
      'a[href="https://mine.hashu.io/terms/"]'
    );
    expect(link.exists()).toBe(true);
    expect(link.attributes("rel")).toContain("noopener");
  });
});

describe("WalletTermsText placeholders", () => {
  it("has no bracketed blanks left", () => {
    const t = mount(WalletTermsText).text();
    expect(t).not.toMatch(/\[[A-Z$][^\]]*\]/);
    expect(t).toContain("limited to US$100");
  });
});
