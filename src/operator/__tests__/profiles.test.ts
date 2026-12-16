import { afterEach, describe, expect, it, vi } from "vitest";
import { nip19 } from "nostr-tools";
import {
  PROFILE_RELAYS,
  clearProfiles,
  loadProfiles,
  nameOf,
  profileName,
  toHex,
} from "src/operator/profiles";

const A = "aa".repeat(32);
const B = "bb".repeat(32);

function pool(events: any[] | Error) {
  return {
    querySync: vi.fn(async () => {
      if (events instanceof Error) throw events;
      return events;
    }),
    close: vi.fn(),
  };
}

afterEach(() => clearProfiles());

describe("profiles", () => {
  it("reads hex keys and npubs only", () => {
    expect(toHex(A.toUpperCase())).toBe(A);
    expect(toHex(nip19.npubEncode(A))).toBe(A);
    expect(toHex(nip19.noteEncode(A))).toBe("");
    expect(toHex("nope")).toBe("");
    expect(toHex(undefined as any)).toBe("");
  });

  it("picks display name, then name", () => {
    expect(nameOf('{"display_name":" Al ","name":"al"}')).toBe("Al");
    expect(nameOf('{"displayName":"Ally"}')).toBe("Ally");
    expect(nameOf('{"name":"al"}')).toBe("al");
    expect(nameOf("{}")).toBe("");
    expect(nameOf("null")).toBe("");
    expect(nameOf("{bad")).toBe("");
  });

  it("looks names up once, newest profile wins", async () => {
    const p = pool([
      { pubkey: A, created_at: 1, content: '{"name":"old"}' },
      { pubkey: A, created_at: 3, content: '{"name":"Alice"}' },
      { pubkey: A, created_at: 2, content: '{"name":"mid"}' },
      { pubkey: B, created_at: 1, content: "{}" },
    ]);
    const n = await loadProfiles(
      [A, nip19.npubEncode(A), B, "junk"],
      ["wss://mine", PROFILE_RELAYS[0]],
      p as any
    );
    expect(n).toBe(1);
    expect(p.querySync).toHaveBeenCalledWith(
      ["wss://mine", ...PROFILE_RELAYS],
      { kinds: [0], authors: [A, B] },
      { maxWait: 4000 }
    );
    expect(profileName(nip19.npubEncode(A))).toBe("Alice");
    expect(profileName(B)).toBe("");
    // Both were looked up (B with no name): no second query.
    expect(await loadProfiles([A, B], [], p as any)).toBe(0);
    expect(p.querySync).toHaveBeenCalledTimes(1);
  });

  it("tries again after relays fail, and skips lookups in flight", async () => {
    const bad = pool(new Error("down"));
    bad.close.mockImplementation(() => {
      throw new Error("closed");
    });
    expect(await loadProfiles([A], [], bad as any)).toBe(0);
    expect(profileName(A)).toBe("");

    let release: (v: any[]) => void = () => {};
    const slow = {
      querySync: vi.fn(() => new Promise<any[]>((r) => (release = r))),
      close: vi.fn(),
    };
    const first = loadProfiles([A], [], slow as any);
    expect(await loadProfiles([A], [], slow as any)).toBe(0);
    release([{ pubkey: A, created_at: 1, content: '{"name":"Alice"}' }]);
    expect(await first).toBe(1);
    expect(slow.querySync).toHaveBeenCalledTimes(1);
  });

  it("uses a real pool by default", async () => {
    expect(await loadProfiles([])).toBe(0);
  });
});
