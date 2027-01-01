import { describe, expect, it } from "vitest";
import {
  buyAmountFromQuery,
  checkoutHost,
  parseCheckoutLink,
} from "src/js/checkout-link";

describe("checkout links", () => {
  it("reads the mine and amount", () => {
    expect(
      parseCheckoutLink({ mint: "https://mine.example/", amount: "32768" })
    ).toEqual({ mintUrl: "https://mine.example", amount: 32768 });
    expect(
      parseCheckoutLink({ mint: ["http://10.0.0.2:3338"], amount: ["x"] })
    ).toEqual({ mintUrl: "http://10.0.0.2:3338", amount: null });
  });

  it("drops bad amounts", () => {
    for (const amount of ["0", "-5", "1.5", "", undefined, "1e400"])
      expect(
        parseCheckoutLink({ mint: "https://m.example", amount })?.amount
      ).toBeNull();
  });

  it("names no mine for missing, bad or odd links", () => {
    expect(parseCheckoutLink({})).toBeNull();
    expect(parseCheckoutLink({ mint: "not a url" })).toBeNull();
    expect(parseCheckoutLink({ mint: "javascript:alert(1)" })).toBeNull();
    expect(parseCheckoutLink({ mint: "https://a:b@m.example" })).toBeNull();
    expect(parseCheckoutLink({ mint: 5 })).toBeNull();
  });

  it("names the mine by host", () => {
    expect(checkoutHost("https://mine.example:8443/x")).toBe(
      "mine.example:8443"
    );
    expect(checkoutHost("nope")).toBe("nope");
  });

  it("reads ?buy", () => {
    expect(buyAmountFromQuery({ buy: "1024" })).toBe(1024);
    expect(buyAmountFromQuery({ buy: "" })).toBeNull();
    expect(buyAmountFromQuery({})).toBeNull();
  });
});
