import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MAX_FAILED_OPENS,
  RETRY_MAX_MS,
  RETRY_MIN_MS,
  ShareStream,
  parseStreamMessage,
  shareStreamUrl,
  type StreamStatus,
} from "src/js/share-stream";

import { FakeSocket } from "app/test/vitest/helpers/fakeSocket";

const HDR = "00".repeat(80);

afterEach(() => {
  FakeSocket.all = [];
  vi.useRealTimers();
});

describe("share stream messages", () => {
  it("builds the socket URL next to the progress URL", () => {
    expect(
      shareStreamUrl("https://m.example/checkout/api/redemption/ab/", 7)
    ).toBe(
      "wss://m.example/checkout/api/redemption/ab/shares/ws?from=7&rejected_from=0"
    );
    expect(shareStreamUrl("http://localhost:8085/x", 0)).toBe(
      "ws://localhost:8085/x/shares/ws?from=0&rejected_from=0"
    );
  });

  it("reads pages, shares and the end; drops anything else", () => {
    const page = parseStreamMessage(
      JSON.stringify({
        type: "shares",
        id: "ab",
        from: 0,
        next: 1,
        leaf_count: 1,
        more: false,
        root: "AB",
        shares: [{ seq: 0, header: HDR, target_bits: 1, ntime: 2 }],
        filled_tih: 3.5,
        amount_tih: 8,
        state: "active",
      })
    );
    expect(page).toMatchObject({
      type: "shares",
      root: "ab",
      filled_tih: 3.5,
      amount_tih: 8,
      state: "active",
    });
    expect(
      parseStreamMessage(
        JSON.stringify({ type: "shares", from: 0, leaf_count: 0, shares: [] })
      )
    ).toMatchObject({ filled_tih: null, amount_tih: null, state: null });
    expect(
      parseStreamMessage(JSON.stringify({ type: "shares", shares: "x" }))
    ).toBeNull();

    const share = {
      type: "share",
      seq: 4,
      header: HDR,
      target_bits: 1,
      ntime: 2,
      credited_ms: 99,
      filled_tih: 12.25,
    };
    // An older mine says nothing of when it was sent or the rig's rate.
    expect(parseStreamMessage(JSON.stringify(share))).toEqual({
      ...share,
      sent_ms: null,
      rig_hashrate_hs: null,
    });
    const timed = { ...share, sent_ms: 90, rig_hashrate_hs: 7e12 };
    expect(parseStreamMessage(JSON.stringify(timed))).toEqual(timed);
    expect(
      parseStreamMessage(
        JSON.stringify({ ...share, sent_ms: -1, rig_hashrate_hs: 0 })
      )
    ).toMatchObject({ sent_ms: null, rig_hashrate_hs: null });
    expect(
      parseStreamMessage(JSON.stringify({ ...share, credited_ms: "x" }))
    ).toMatchObject({ credited_ms: 0 });
    for (const bad of [
      { seq: -1 },
      { seq: 1.5 },
      { header: 3 },
      { filled_tih: "1" },
      { target_bits: null },
      { ntime: undefined },
    ]) {
      expect(
        parseStreamMessage(JSON.stringify({ ...share, ...bad }))
      ).toBeNull();
    }

    expect(
      parseStreamMessage(
        JSON.stringify({
          type: "end",
          leaf_count: 5,
          root: "CD",
          rejected_count: 2,
          filled_tih: 8,
          state: "completed",
        })
      )
    ).toEqual({
      type: "end",
      leaf_count: 5,
      root: "cd",
      rejected_count: 2,
      filled_tih: 8,
      state: "completed",
    });
    expect(
      parseStreamMessage(
        JSON.stringify({ type: "end", leaf_count: 0, root: null })
      )
    ).toEqual({
      type: "end",
      leaf_count: 0,
      root: null,
      rejected_count: null,
      filled_tih: null,
      state: null,
    });
    expect(parseStreamMessage(JSON.stringify({ type: "end" }))).toBeNull();

    // Rejected shares: a page, and one at a time.
    const rej = {
      seq: 2,
      header: HDR.toUpperCase().replace(/0/g, "A"),
      target_bits: 1,
      ntime: 3,
      at_ms: 44,
      reason: "stale",
    };
    expect(
      parseStreamMessage(
        JSON.stringify({
          type: "rejected_shares",
          from: 2,
          count: 3,
          shares: [rej],
        })
      )
    ).toEqual({
      type: "rejected_shares",
      from: 2,
      next: 3,
      count: 3,
      more: false,
      shares: [{ ...rej, header: "aa".repeat(80) }],
    });
    expect(
      parseStreamMessage(
        JSON.stringify({
          type: "rejected",
          ...rej,
          header: null,
          reason: 5,
          at_ms: "x",
        })
      )
    ).toEqual({
      type: "rejected",
      ...rej,
      header: null,
      reason: null,
      at_ms: 0,
    });
    for (const bad of [
      { type: "rejected", seq: -1 },
      { type: "rejected_shares", from: 0, count: 1, shares: [{ seq: "x" }] },
      { type: "rejected_shares", from: 0, shares: [] },
      { type: "rejected_shares", shares: "x" },
    ]) {
      expect(parseStreamMessage(JSON.stringify(bad))).toBeNull();
    }

    expect(parseStreamMessage("not json")).toBeNull();
    expect(parseStreamMessage(new ArrayBuffer(2))).toBeNull();
    expect(parseStreamMessage("null")).toBeNull();
    expect(parseStreamMessage('{"type":"ping"}')).toBeNull();
  });
});

function stream(from = () => 0) {
  const messages: any[] = [];
  const statuses: StreamStatus[] = [];
  const s = new ShareStream({
    progressUrl: "https://m.example/r/ab",
    from,
    onMessage: (m) => messages.push(m),
    onStatus: (st) => statuses.push(st),
    open: (u) => new FakeSocket(u),
  });
  return { s, messages, statuses };
}

describe("ShareStream", () => {
  it("opens, passes messages on and ends with the redemption", () => {
    const { s, messages, statuses } = stream(() => 3);
    s.start();
    const sock = FakeSocket.all[0];
    expect(sock.url).toBe(
      "wss://m.example/r/ab/shares/ws?from=3&rejected_from=0"
    );
    sock.open();
    expect(s.status).toBe("live");
    sock.send({
      type: "share",
      seq: 3,
      header: HDR,
      target_bits: 1,
      ntime: 2,
      filled_tih: 1,
    });
    sock.send("junk");
    sock.send({ type: "end", leaf_count: 4, root: null });
    expect(messages.map((m) => m.type)).toEqual(["share", "end"]);
    expect(sock.closed).toBe(true);
    expect(statuses).toEqual(["live", "ended"]);
    // The close that follows is not a loss.
    sock.onclose?.({});
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("reconnects with backoff from where the wallet is", () => {
    vi.useFakeTimers();
    let held = 0;
    const { s, statuses } = stream(() => held);
    s.start();
    FakeSocket.all[0].open();
    held = 5;
    FakeSocket.all[0].fail();
    expect(s.status).toBe("connecting");
    vi.advanceTimersByTime(RETRY_MIN_MS - 1);
    expect(FakeSocket.all).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.all[1].url).toMatch(/from=5&rejected_from=0$/);
    // Fails again without opening: it has opened before, so keeps trying,
    // waiting longer each time, up to the cap.
    for (let i = 1; i < 8; i++) {
      FakeSocket.all[i].fail();
      vi.advanceTimersByTime(RETRY_MAX_MS);
    }
    expect(FakeSocket.all).toHaveLength(9);
    FakeSocket.all[8].open();
    expect(statuses.at(-1)).toBe("live");
    s.close();
    expect(FakeSocket.all[8].closed).toBe(true);
    expect(s.status).toBe("closed");
    vi.advanceTimersByTime(RETRY_MAX_MS);
    expect(FakeSocket.all).toHaveLength(9);
  });

  it("gives up on a mine that never takes the socket", () => {
    vi.useFakeTimers();
    const { s } = stream();
    s.start();
    for (let i = 0; i < MAX_FAILED_OPENS; i++) {
      FakeSocket.all[i].fail();
      vi.advanceTimersByTime(RETRY_MAX_MS);
    }
    expect(s.status).toBe("unavailable");
    expect(FakeSocket.all).toHaveLength(MAX_FAILED_OPENS);
  });

  it("treats a socket that can't be made as a failed open", () => {
    vi.useFakeTimers();
    const statuses: StreamStatus[] = [];
    const s = new ShareStream({
      progressUrl: "https://m.example/r/ab",
      from: () => 0,
      onMessage: () => {},
      onStatus: (st) => statuses.push(st),
      open: () => {
        throw new Error("blocked");
      },
    });
    s.start();
    vi.advanceTimersByTime(RETRY_MAX_MS);
    expect(s.status).toBe("unavailable");
    // A close before any timer fires is harmless.
    s.close();
    s.close();
    expect(statuses).toEqual(["unavailable", "closed"]);
  });

  it("closing while waiting to reconnect cancels it", () => {
    vi.useFakeTimers();
    const { s } = stream();
    s.start();
    FakeSocket.all[0].open();
    FakeSocket.all[0].fail();
    s.close();
    vi.advanceTimersByTime(RETRY_MAX_MS);
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("uses the browser's WebSocket by default", () => {
    const made: string[] = [];
    vi.stubGlobal(
      "WebSocket",
      class {
        onopen = null;
        onmessage = null;
        onclose = null;
        onerror = null;
        constructor(u: string) {
          made.push(u);
        }
        close() {
          throw new Error("already closed");
        }
      }
    );
    const s = new ShareStream({
      progressUrl: "http://m/r/ab",
      from: () => 0,
      onMessage: () => {},
    });
    s.start();
    s.close();
    expect(made).toEqual(["ws://m/r/ab/shares/ws?from=0&rejected_from=0"]);
    vi.unstubAllGlobals();
  });
});
