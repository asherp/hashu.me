//! Glossia's Cashu word encoding (`glossia::cashu`) for the wallet: the
//! same compact envelope the Hashu mint's checkout uses, so a voucher shown
//! as words there reads back here and the other way round.

use wasm_bindgen::prelude::*;

const LANGUAGE: &str = "english";
const WORDLIST: &str = "bip39";

/// Every language/wordlist the wallet may write words in (Settings), tried
/// in order when reading words back, so words read without being told
/// their language. Same list as the mine's `hashu_cli::words::LANGUAGES`.
/// Each one writes a voucher and reads it back exactly, and no language's
/// words read as another's.
const LANGUAGES: &[(&str, &str)] = &[
    (LANGUAGE, WORDLIST),
    ("czech", "default"),
    ("german", "default"),
    ("korean", "default"),
    ("korean", "bip39"),
    ("latin", "default"),
    ("latin", "hp"),
    ("sindarin", "default"),
];

/// `"language/wordlist"` → that pair if it's one of [`LANGUAGES`], else
/// English.
fn pick(language: &str) -> (&'static str, &'static str) {
    LANGUAGES
        .iter()
        .copied()
        .find(|(l, w)| format!("{l}/{w}") == language)
        .unwrap_or((LANGUAGE, WORDLIST))
}

/// The languages words can be written in, as JSON `["english/bip39", …]`.
#[wasm_bindgen]
pub fn languages() -> String {
    let all: Vec<String> = LANGUAGES.iter().map(|(l, w)| format!("{l}/{w}")).collect();
    serde_json::json!(all).to_string()
}

/// `cashuB…` → a paragraph in `language` (`"language/wordlist"`, one of
/// [`languages`]; anything else means English). JSON `{ words }` or
/// `{ error }`.
#[wasm_bindgen(js_name = cashuToWords)]
pub fn cashu_to_words(token: &str, language: &str) -> String {
    let (l, w) = pick(language);
    match glossia::cashu::cashu_to_words(token.trim(), l, w) {
        Ok(words) => serde_json::json!({ "words": words }).to_string(),
        Err(e) => serde_json::json!({ "error": e.to_string() }).to_string(),
    }
}

/// A paragraph in any of [`languages`] → `cashuB…`. Text around the
/// paragraph is ignored. JSON `{ token, repaired, language }` (how many
/// words parity repaired, and which language it was) or `{ error }`.
#[wasm_bindgen(js_name = cashuFromWords)]
pub fn cashu_from_words(text: &str) -> String {
    let mut first_error = None;
    for (l, w) in LANGUAGES {
        match glossia::cashu::cashu_from_words(text, l, w) {
            Ok(d) => {
                return serde_json::json!({
                    "token": d.token,
                    "repaired": d.repaired.len(),
                    "language": format!("{l}/{w}"),
                })
                .to_string()
            }
            Err(e) => {
                first_error.get_or_insert(e);
            }
        }
    }
    let e = first_error.map(|e| e.to_string()).unwrap_or_default();
    serde_json::json!({ "error": e }).to_string()
}

/// Every word a voucher paragraph can contain, for snapping OCR misreads to
/// the nearest real word. JSON `{ payload, cover }` (lower-case) or
/// `{ error }`. Mirrors glossia's own `get_payload_words`/`get_cover_words`.
#[wasm_bindgen]
pub fn vocabulary() -> String {
    use std::collections::{BTreeSet, HashSet};
    let payload = match glossia::load_payload_words_for_wordlist(LANGUAGE, WORDLIST) {
        Ok(w) => w,
        Err(e) => return serde_json::json!({ "error": e }).to_string(),
    };
    let payload_set: HashSet<String> = payload.iter().map(|w| w.to_lowercase()).collect();
    let cover_wl = match glossia::DialectConfig::from_language_dialect_cached(LANGUAGE, "body") {
        Ok(cfg) => cfg.cover_wordlist().to_string(),
        Err(_) => "cover".to_string(),
    };
    let (by_pos, refined) =
        glossia::load_cover_words_by_pos_for_wordlist(&payload_set, LANGUAGE, &cover_wl);
    let mut cover: BTreeSet<String> = BTreeSet::new();
    for words in by_pos.into_values().chain(refined.into_values()) {
        cover.extend(words.into_iter().map(|w| w.to_lowercase()));
    }
    let payload: Vec<String> = payload.iter().map(|w| w.to_lowercase()).collect();
    serde_json::json!({ "payload": payload, "cover": cover }).to_string()
}

/// Envelope tag for a NUT-18 payment request (`creqA…`): `0x10` then the
/// request's CBOR. Kept clear of `glossia::cashu`'s tags (0x00..0x02), so
/// request prose never reads back as a voucher and the other way round.
const PAYMENT_REQUEST: u8 = 0x10;

fn b64url_to_bytes(body: &str) -> Option<Vec<u8>> {
    let mut b64: String = body
        .chars()
        .map(|c| match c {
            '-' => '+',
            '_' => '/',
            c => c,
        })
        .filter(|&c| c != '=')
        .collect();
    while b64.len() % 4 != 0 {
        b64.push('=');
    }
    glossia::base64_decode(&b64)
}

fn bytes_to_b64url(bytes: &[u8]) -> String {
    glossia::base64_encode(bytes)
        .chars()
        .filter(|&c| c != '=')
        .map(|c| match c {
            '+' => '-',
            '/' => '_',
            c => c,
        })
        .collect()
}

/// `creqA…` → a paragraph in `language` (as for [`cashu_to_words`]). JSON
/// `{ words }` or `{ error }`.
#[wasm_bindgen(js_name = requestToWords)]
pub fn request_to_words(request: &str, language: &str) -> String {
    let Some(cbor) = request
        .trim()
        .strip_prefix("creqA")
        .and_then(b64url_to_bytes)
    else {
        return serde_json::json!({ "error": "not a creqA payment request" }).to_string();
    };
    let mut payload = vec![PAYMENT_REQUEST];
    payload.extend_from_slice(&cbor);
    let (l, w) = pick(language);
    match glossia::canonical_encode(&payload, l, w) {
        Ok(words) => serde_json::json!({ "words": words }).to_string(),
        Err(e) => serde_json::json!({ "error": e.to_string() }).to_string(),
    }
}

/// A paragraph in any of [`languages`] → `creqA…`. JSON `{ request,
/// repaired }` or `{ error }`.
#[wasm_bindgen(js_name = requestFromWords)]
pub fn request_from_words(text: &str) -> String {
    let mut first_error = None;
    for (l, w) in LANGUAGES {
        match glossia::canonical_decode(text.trim(), l, w) {
            Ok(d) => match d.payload.split_first() {
                Some((&PAYMENT_REQUEST, cbor)) => {
                    return serde_json::json!({
                        "request": format!("creqA{}", bytes_to_b64url(cbor)),
                        "repaired": d.repaired.len(),
                    })
                    .to_string()
                }
                _ => {
                    first_error.get_or_insert_with(|| {
                        "the text decodes, but not to a payment request".to_string()
                    });
                }
            },
            Err(e) => {
                first_error.get_or_insert_with(|| e.to_string());
            }
        }
    }
    serde_json::json!({ "error": first_error.unwrap_or_default() }).to_string()
}
