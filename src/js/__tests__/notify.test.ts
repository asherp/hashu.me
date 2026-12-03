// The app's toasts: each kind sets its type or color, timeout, position
// and a close action; an API error shows the error's message.
import { beforeEach, describe, expect, it, vi } from "vitest";

const q = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("quasar", async (orig) => ({
  ...(await orig<any>()),
  Notify: { create: q.create },
}));

const n = await import("src/js/notify");

beforeEach(() => q.create.mockReset());

const last = () => q.create.mock.calls.at(-1)![0];

describe("notifications", () => {
  it("shows each kind with its look and a close button", async () => {
    await n.notifySuccess("Paid", "bottom");
    expect(last()).toMatchObject({
      type: "positive",
      message: "Paid",
      position: "bottom",
    });
    await n.notifyError("Broke", "why");
    expect(last()).toMatchObject({
      color: "red",
      message: "Broke",
      caption: "why",
    });
    await n.notifyWarning("Careful", undefined, 1000);
    expect(last()).toMatchObject({ type: "warning", timeout: 1000 });
    await n.notify("FYI");
    expect(last()).toMatchObject({
      color: "grey",
      message: "FYI",
      position: "top",
    });
    for (const [opts] of q.create.mock.calls) {
      expect(opts.actions[0].icon).toBe("close");
      expect(opts.actions[0].handler()).toBeUndefined();
    }
  });

  it("shows an API error's message, and never throws itself", async () => {
    await n.notifyApiError(new Error("mint offline"), "Payment failed");
    expect(last()).toMatchObject({
      type: "warning",
      message: "mint offline",
      caption: "Payment failed",
    });
    last().actions[0].handler();
    q.create.mockImplementationOnce(() => {
      throw new Error("no Quasar");
    });
    await expect(n.notifyApiError(new Error("x"))).resolves.toBeUndefined();
  });
});
