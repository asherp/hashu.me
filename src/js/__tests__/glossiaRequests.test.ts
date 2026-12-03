// Glossia beyond vouchers: payment requests in words, the vocabulary, and
// reading a photo of a paragraph (OCR faked). The codec loads the way the
// browser does, from a fetched Response.
import { readFileSync } from "fs";
import { resolve } from "path";
import { describe, expect, it, vi } from "vitest";
import { PaymentRequest } from "@cashu/cashu-ts";

const bytes = readFileSync(
  resolve(process.cwd(), "src/js/glossia/hashu_glossia_bg.wasm")
);
vi.mock("src/js/glossia/hashu_glossia", async (orig) => {
  const m: any = await orig();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  return {
    ...m,
    default: async () =>
      m.default({
        module_or_path: new Response(bytes, {
          // Served with the wrong type: streaming fails, bytes are used.
          headers: { "Content-Type": "application/octet-stream" },
        }),
      }),
  };
});
const scan = vi.hoisted(() => ({ text: "" }));
vi.mock("src/js/glossia-scan", async (orig) => {
  const real: any = await orig();
  return {
    ...real,
    scanImage: vi.fn(async (_img: any, opts: any) => {
      opts.onProgress("recognizing text", 0.5);
      return { text: scan.text, summary: { words: 3 } };
    }),
  };
});

const {
  payloadWordSet,
  requestFromWords,
  requestToWords,
  scanWordsImage,
  splitWords,
  tokenToWords,
} = await import("src/js/glossia");

const TOKEN =
  "cashuBpGFtdWh0dHA6Ly8xMjcuMC4wLjE6ODA4NWF1Y3RpaGFkaUhhc2h1IFRpSGF0gaJhaUgBwB8RqmW2DmFwgaRhYRkQAGFzeEA1NDc0NDk2ZjZlNDMzNGY3NjViMzU4MDg4OTQ3NTEyMDRjM2I3YTFhYWJjY2E3ZTRmMjFlNmFhZjViMWZhNDNmYWNYIQKa6pO6pQH4AHGZ8jIUFsQlRwJcn3lk8SqR-UoC-inpd2Fko2FlWCB0TvCwx7YWoTbDs3L3ylvLaIS7ljigyzazYiSNpHJr-mFzWCAAU_nwuGSH7C3Ydh8AHAb3v_9CR8hBllm6aYFw4Plbv2FyWCCnp-dkGOMpc_B-Wb3vk3AbsrG0xqCN4mVCicX36j5FfA==";

describe("payment requests in words", () => {
  it("round-trips a creqA request", async () => {
    const req = new PaymentRequest(
      [],
      "abcd1234",
      1024,
      "tih",
      ["https://mint.example"],
      "Café"
    ).toEncodedRequest();
    const words = await requestToWords(req);
    expect(words).toBeTruthy();
    const back = await requestFromWords(words!);
    expect(back?.repaired).toBe(0);
    expect(back?.request.startsWith("creqA")).toBe(true);
    expect(await requestToWords(back!.request)).toBe(words);
  });

  it("refuses what isn't a request", async () => {
    expect(await requestToWords("")).toBeNull();
    expect(await requestToWords("cashuBxyz")).toBeNull();
    expect(await requestFromWords("")).toBeNull();
    expect(await requestFromWords("creqAxyz")).toBeNull();
    expect(await requestFromWords("too short to be a request")).toBeNull();
    expect(
      await requestFromWords("1 2 3 4 5 6 7 8 9 10 11 12 13 14 15")
    ).toBeNull();
    const debug = vi.spyOn(console, "debug").mockImplementation(() => {});
    // Plain words that aren't a request (non-ASCII too): null, not a throw.
    expect(
      await requestFromWords(
        "Ünïcode café words that are not any request at all in here ok"
      )
    ).toBeNull();
    debug.mockRestore();
  });
});

describe("the vocabulary", () => {
  it("knows the payload words, and splits text around words", async () => {
    const payload = await payloadWordSet();
    expect(payload.has("abandon")).toBe(true);
    expect(await payloadWordSet()).toBe(payload);
    expect(splitWords("Hi, you!")).toEqual([
      { text: "Hi", word: "hi" },
      { text: ", ", word: null },
      { text: "you", word: "you" },
      { text: "!", word: null },
    ]);
  });
});

describe("reading a photo", () => {
  it("decodes a voucher from the read text, or reports what it read", async () => {
    scan.text = (await tokenToWords(TOKEN))!;
    const progress = vi.fn();
    const r = await scanWordsImage({} as any, progress);
    expect(r.token).toBeTruthy();
    expect(r.repaired).toBe(0);
    expect(progress).toHaveBeenCalledWith("recognizing text", 0.5);
    scan.text = "just a few words";
    expect(await scanWordsImage({} as any)).toMatchObject({
      token: null,
      repaired: 0,
      text: "just a few words",
      words: 3,
    });
  });
});
