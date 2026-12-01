import { describe, expect, it, vi } from "vitest";
import { useMintsStore } from "src/stores/mints";

vi.mock("src/js/notify", () => ({
  notify: vi.fn(),
  notifyApiError: vi.fn(),
  notifyError: vi.fn(),
  notifySuccess: vi.fn(),
  notifyWarning: vi.fn(),
}));

const mint = (url: string) =>
  ({
    url,
    keys: [],
    keysets: [{ id: `${url}-0`, unit: "sat", active: true }],
  } as any);

describe("removing a mint", () => {
  it("keeps the active mint when another mint is removed", async () => {
    const mints = useMintsStore();
    mints.mints = [mint("https://a"), mint("https://b"), mint("https://c")];
    mints.activeMintUrl = "https://c";
    const activate = vi
      .spyOn(mints, "activateMint")
      .mockResolvedValue(undefined as any);
    await mints.removeMint("https://b");
    expect(mints.mints.map((m) => m.url)).toEqual(["https://a", "https://c"]);
    expect(mints.activeMintUrl).toBe("https://c");
    expect(activate).not.toHaveBeenCalled();
  });

  it("moves to the first mint when the active mint is removed", async () => {
    const mints = useMintsStore();
    mints.mints = [mint("https://a"), mint("https://b")];
    mints.activeMintUrl = "https://b";
    const activate = vi
      .spyOn(mints, "activateMint")
      .mockResolvedValue(undefined as any);
    await mints.removeMint("https://b");
    expect(activate).toHaveBeenCalledWith(mints.mints[0], false);
  });
});
