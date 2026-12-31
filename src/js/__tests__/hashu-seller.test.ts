// The seller a mine names in /checkout/api/info, with its terms link made
// absolute so the wallet can open it.
import { describe, expect, it } from "vitest";
import { parseSeller } from "src/js/hashu";

describe("parseSeller", () => {
  const MINE = "https://mine.example/";

  it("resolves a relative terms link against the mine", () => {
    expect(
      parseSeller(
        { name: " Pembroke ", terms_url: "/terms/" },
        "https://mine.example"
      )
    ).toEqual({ name: "Pembroke", termsUrl: "https://mine.example/terms/" });
  });

  it("keeps an absolute http(s) link", () => {
    expect(
      parseSeller({ name: "S", terms_url: "https://s.example/tos" }, MINE)
    ).toEqual({ name: "S", termsUrl: "https://s.example/tos" });
  });

  it("drops a link that isn't http(s), or is missing", () => {
    expect(
      parseSeller({ name: "S", terms_url: "javascript:alert(1)" }, MINE)
        ?.termsUrl
    ).toBeNull();
    expect(
      parseSeller({ name: "S", terms_url: null }, MINE)?.termsUrl
    ).toBeNull();
    expect(parseSeller({ name: "S" }, MINE)?.termsUrl).toBeNull();
    expect(
      parseSeller({ name: "S", terms_url: "http://[bad" }, MINE)?.termsUrl
    ).toBeNull();
  });

  it("is null without a seller name", () => {
    expect(parseSeller(null, MINE)).toBeNull();
    expect(parseSeller("x", MINE)).toBeNull();
    expect(parseSeller({ terms_url: "/terms/" }, MINE)).toBeNull();
    expect(parseSeller({ name: "  " }, MINE)).toBeNull();
  });
});
