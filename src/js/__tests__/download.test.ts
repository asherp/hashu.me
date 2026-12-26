import { afterEach, describe, expect, it, vi } from "vitest";
import { channelFileName, downloadText } from "src/js/download";

// The dev wallet's saved files start with "dev-" so they never overwrite
// or get mixed up with the released wallet's (Restore from file reads the
// contents, not the name, so it takes both).
describe("channelFileName", () => {
  it("adds dev- only on the dev channel", () => {
    expect(channelFileName("hashu-shares.json", "dev")).toBe(
      "dev-hashu-shares.json"
    );
    expect(channelFileName("hashu-shares.json", "")).toBe("hashu-shares.json");
    expect(channelFileName("hashu-shares.json", undefined)).toBe(
      "hashu-shares.json"
    );
  });
});

describe("downloadText", () => {
  afterEach(() => {
    delete process.env.HASHU_CHANNEL;
    vi.restoreAllMocks();
  });

  function capture() {
    const names: string[] = [];
    window.URL.createObjectURL = vi.fn(() => "blob:x");
    window.URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      names.push(this.download);
    });
    return names;
  }

  it("keeps the name in the released wallet", () => {
    const names = capture();
    downloadText("hashu-wallet-backup-2026-12-26.json", "{}");
    expect(names).toEqual(["hashu-wallet-backup-2026-12-26.json"]);
  });

  it("prefixes dev- in the dev wallet", () => {
    const names = capture();
    process.env.HASHU_CHANNEL = "dev";
    downloadText("hashu-wallet-backup-2026-12-26.json", "{}");
    expect(names).toEqual(["dev-hashu-wallet-backup-2026-12-26.json"]);
  });
});
