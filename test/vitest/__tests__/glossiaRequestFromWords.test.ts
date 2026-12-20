import { describe, expect, it } from "vitest";
import { requestFromWords } from "src/js/glossia";

describe("requestFromWords", () => {
  it("ignores tokens, requests and short text without loading the codec", async () => {
    expect(await requestFromWords("creqA1234")).toBeNull();
    expect(await requestFromWords("cashuBabc")).toBeNull();
    expect(await requestFromWords("hello there")).toBeNull();
  });
});
