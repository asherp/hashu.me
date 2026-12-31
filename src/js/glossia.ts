/**
 * Vouchers as plain English, with Glossia (github.com/asherp/glossia).
 *
 * A `cashuB` token becomes a paragraph of ordinary sentences that decodes
 * back to the same voucher; a few mistyped words are repaired. This is
 * `glossia::cashu`, the encoding the Hashu mint's checkout uses, built to
 * WebAssembly from ../../glossia-wasm. The module is ~3.6 MB, so it loads
 * only when words are actually shown or read.
 */

type GlossiaModule = typeof import("./glossia/hashu_glossia");

let loading: Promise<GlossiaModule> | null = null;

function load(): Promise<GlossiaModule> {
  if (!loading) {
    loading = import("./glossia/hashu_glossia")
      .then(async (m) => {
        await m.default();
        return m;
      })
      .catch((e) => {
        loading = null;
        throw e;
      });
  }
  return loading;
}

/**
 * The languages words can be written in (Settings > Language), as Glossia
 * `language/wordlist`. Reading words back tries every one, so a receiver
 * needs no setting. Same list as the wasm's `LANGUAGES` and the mine's
 * `hashu_cli::words::LANGUAGES`.
 */
export const WORDS_LANGUAGES = [
  { value: "english/bip39", label: "English" },
  { value: "czech/default", label: "Čeština" },
  { value: "german/default", label: "Deutsch" },
  { value: "korean/default", label: "한국어" },
  { value: "korean/bip39", label: "한국어 (BIP-39)" },
  { value: "latin/default", label: "Latina" },
  { value: "latin/hp", label: "Latina (spells)" },
  { value: "sindarin/default", label: "Elvish (Sindarin)" },
] as const;

export const DEFAULT_WORDS_LANGUAGE = "english/bip39";

// A word in any of those languages (letters of any script), with
// trailing punctuation.
const PLAIN_WORD = /^\p{L}[\p{L}\p{M}'’-]*[.,;:!?]?$/u;

/**
 * Cheap check before loading the codec: a voucher in words is dozens of
 * sentences of plain words (1 proof is ~100 words), with no token prefix.
 */
export function looksLikeWords(text: string): boolean {
  const t = (text || "").trim();
  if (!t || /^(cashu|creq|ln|bitcoin:|http)/i.test(t)) return false;
  const words = t.split(/\s+/);
  if (words.length < 40) return false;
  const plain = words.filter((w) => PLAIN_WORD.test(w));
  return plain.length / words.length > 0.8;
}

export type FromWords = { token: string; repaired: number };

/** A paragraph of words → `cashuB…`, or null if it isn't a voucher. */
export async function tokenFromWords(text: string): Promise<FromWords | null> {
  if (!looksLikeWords(text)) return null;
  try {
    const m = await load();
    const r = JSON.parse(m.cashuFromWords(text));
    return r.token ? { token: r.token, repaired: r.repaired ?? 0 } : null;
  } catch (e) {
    console.debug("glossia: not a voucher in words", e);
    return null;
  }
}

/** A paragraph of words → `creqA…` (a NUT-18 payment request), or null. */
export async function requestFromWords(
  text: string
): Promise<{ request: string; repaired: number } | null> {
  const t = (text || "").trim();
  if (!t || /^(cashu|creq|ln|bitcoin:|http)/i.test(t)) return null;
  const words = t.split(/\s+/);
  if (words.length < 12) return null;
  const plain = words.filter((w) => PLAIN_WORD.test(w));
  if (plain.length / words.length <= 0.8) return null;
  try {
    const m = await load();
    const r = JSON.parse(m.requestFromWords(t));
    return r.request ? { request: r.request, repaired: r.repaired ?? 0 } : null;
  } catch (e) {
    console.debug("glossia: not a payment request in words", e);
    return null;
  }
}

/** `creqA…` → a paragraph of words in `language`, or null. */
export async function requestToWords(
  request: string,
  language: string = DEFAULT_WORDS_LANGUAGE
): Promise<string | null> {
  if (!request || !request.trim().startsWith("creqA")) return null;
  const m = await load();
  const r = JSON.parse(m.requestToWords(request, language));
  return r.words ?? null;
}

/**
 * `cashuB…` → a paragraph of words in `language`, or null (e.g. a V3
 * `cashuA` token).
 */
export async function tokenToWords(
  token: string,
  language: string = DEFAULT_WORDS_LANGUAGE
): Promise<string | null> {
  if (!token || !token.trim().startsWith("cashuB")) return null;
  const m = await load();
  const r = JSON.parse(m.cashuToWords(token, language));
  return r.words ?? null;
}

type Vocab = ReturnType<typeof import("./glossia-scan").buildVocab>;
let vocabLoading: Promise<Vocab> | null = null;

function loadVocab(): Promise<Vocab> {
  if (!vocabLoading) {
    vocabLoading = Promise.all([load(), import("./glossia-scan")])
      .then(([m, scan]) => {
        const v = JSON.parse(m.vocabulary());
        if (v.error) throw new Error(v.error);
        return scan.buildVocab([...v.payload, ...v.cover], v.payload);
      })
      .catch((e) => {
        vocabLoading = null;
        throw e;
      });
  }
  return vocabLoading;
}

export type ScanProgress = (status: string, fraction: number) => void;

// The OCR worker is created once and keeps the progress callback it was made
// with, so it gets this stable one, which reports to the current scan.
let currentProgress: ScanProgress | undefined;
const reportProgress: ScanProgress = (status, fraction) =>
  currentProgress?.(status, fraction);

export type ScannedWords = {
  /** The voucher, when the photo decoded to one. */
  token: string | null;
  repaired: number;
  /** What was read, with misreads snapped to real words. */
  text: string;
  words: number;
};

/**
 * A photo or video frame of a voucher paragraph → the voucher. OCR runs in
 * the browser (Tesseract.js, served by the app from /ocr/, ~7 MB on first
 * use and cached after), misread words are snapped to Glossia's vocabulary,
 * and the paragraph's parity repairs what is left.
 */
export async function scanWordsImage(
  image: Blob | HTMLCanvasElement | HTMLVideoElement | ImageBitmap,
  onProgress?: ScanProgress
): Promise<ScannedWords> {
  const [scan, vocab] = await Promise.all([
    import("./glossia-scan"),
    loadVocab(),
  ]);
  currentProgress = onProgress;
  let r;
  try {
    r = await scan.scanImage(image, { vocab, onProgress: reportProgress });
  } finally {
    currentProgress = undefined;
  }
  const decoded = await tokenFromWords(r.text);
  return {
    token: decoded?.token ?? null,
    repaired: decoded?.repaired ?? 0,
    text: r.text,
    words: r.summary.words,
  };
}
