import { describe, expect, it } from "vitest";
import { formatMsat } from "src/js/money";

describe("msat balances in the Monetary unit", () => {
  it("shows the exact amount in each unit", () => {
    expect(formatMsat(10740, "msat", "en-US")).toBe("10,740 msat");
    expect(formatMsat(10740, "sat", "en-US")).toBe("10.74 sat");
    expect(formatMsat(10740, "bip177", "en-US")).toBe("₿10.74");
    expect(formatMsat(10740, "btc", "en-US")).toBe("0.0000001074 BTC");
    expect(formatMsat(41984000n, "sat", "en-US")).toBe("41,984 sat");
    expect(formatMsat(5, "sat", "en-US")).toBe("0.005 sat");
    expect(formatMsat(-1500, "sat", "en-US")).toBe("-1.5 sat");
  });

  it("uses dollars only with a rate", () => {
    expect(
      formatMsat(100_000_000_000, { unit: "usd", usdPerBtc: 90000 }, "en-US")
    ).toBe("$90,000.00");
    expect(formatMsat(10740, "usd", "en-US")).toBe("10.74 sat");
  });
});
