/**
 * A redemption's shares pushed by the mine over a WebSocket as they are
 * mined (hashu `share_stream.rs`):
 * `{progressUrl}/shares/ws?from=n`, with http(s) turned into ws(s).
 *
 * Messages are JSON:
 * - `shares`: a page of what the mine already holds from `from` on (the
 *   HTTP shares page, plus `filled_tih`, `amount_tih` and `state`);
 * - `share`: one share just credited, with the delivered total after it;
 * - `rejected_shares` / `rejected`: shares the pool refused (a page, or
 *   one just now), with the pool's reason;
 * - `end`: the redemption finished and every share was sent.
 *
 * {@link ShareStream} keeps one socket open, reconnecting with backoff
 * from wherever the wallet has got to. A mine that never accepts the
 * socket (an older mine) is given up on, so the wallet keeps polling.
 */
import {
  parseRejectedPage,
  parseRejectedShare,
  parseSharesPage,
  type MinedShare,
  type RejectedPage,
  type RejectedShare,
  type SharesPage,
} from "./share-proofs";

export type StreamPage = SharesPage & {
  type: "shares";
  filled_tih: number | null;
  amount_tih: number | null;
  state: string | null;
};

export type StreamShare = MinedShare & {
  type: "share";
  credited_ms: number;
  filled_tih: number;
};

export type StreamRejectedPage = RejectedPage & { type: "rejected_shares" };
export type StreamRejected = RejectedShare & { type: "rejected" };

export type StreamEnd = {
  type: "end";
  leaf_count: number;
  root: string | null;
  rejected_count: number | null;
  filled_tih: number | null;
  state: string | null;
};

export type StreamMessage =
  | StreamPage
  | StreamShare
  | StreamRejectedPage
  | StreamRejected
  | StreamEnd;

export type StreamStatus =
  /** Opening (or reopening) the socket. */
  | "connecting"
  /** Open: shares arrive as they are mined. */
  | "live"
  /** The redemption ended and every share came. */
  | "ended"
  /** The mine never took the socket: poll instead. */
  | "unavailable"
  /** Closed by the wallet. */
  | "closed";

/** Failed opens in a row, without one ever succeeding, before giving up. */
export const MAX_FAILED_OPENS = 2;
/** First and longest wait before reconnecting, in ms. */
export const RETRY_MIN_MS = 1000;
export const RETRY_MAX_MS = 30000;

/** The stream's URL next to a redemption's progress URL. */
export function shareStreamUrl(
  progressUrl: string,
  from: number,
  rejectedFrom = 0
): string {
  const base = progressUrl.replace(/\/+$/, "").replace(/^http/i, "ws");
  return `${base}/shares/ws?from=${from}&rejected_from=${rejectedFrom}`;
}

const num = (x: unknown): x is number =>
  typeof x === "number" && Number.isFinite(x) && x >= 0;
const whole = (x: unknown): x is number => num(x) && Number.isSafeInteger(x);
const orNull = <T>(ok: boolean, v: T): T | null => (ok ? v : null);

/** One message from the mine, checked; null for anything else. */
export function parseStreamMessage(text: unknown): StreamMessage | null {
  let v: any;
  try {
    v = typeof text === "string" ? JSON.parse(text) : null;
  } catch {
    return null;
  }
  if (!v || typeof v !== "object") return null;
  switch (v.type) {
    case "shares": {
      const p = parseSharesPage(v);
      if (!p) return null;
      return {
        ...p,
        type: "shares",
        filled_tih: orNull(num(v.filled_tih), v.filled_tih),
        amount_tih: orNull(num(v.amount_tih), v.amount_tih),
        state: orNull(typeof v.state === "string", v.state),
      };
    }
    case "share":
      if (
        !whole(v.seq) ||
        !whole(v.target_bits) ||
        !whole(v.ntime) ||
        typeof v.header !== "string" ||
        !num(v.filled_tih)
      ) {
        return null;
      }
      return {
        type: "share",
        seq: v.seq,
        header: v.header,
        target_bits: v.target_bits,
        ntime: v.ntime,
        credited_ms: whole(v.credited_ms) ? v.credited_ms : 0,
        filled_tih: v.filled_tih,
        sent_ms: whole(v.sent_ms) ? v.sent_ms : null,
        rig_hashrate_hs:
          num(v.rig_hashrate_hs) && v.rig_hashrate_hs > 0
            ? v.rig_hashrate_hs
            : null,
      };
    case "end":
      if (!whole(v.leaf_count)) return null;
      return {
        type: "end",
        leaf_count: v.leaf_count,
        root: typeof v.root === "string" ? v.root.toLowerCase() : null,
        rejected_count: orNull(whole(v.rejected_count), v.rejected_count),
        filled_tih: orNull(num(v.filled_tih), v.filled_tih),
        state: orNull(typeof v.state === "string", v.state),
      };
    case "rejected_shares": {
      const p = parseRejectedPage(v);
      return p ? { ...p, type: "rejected_shares" } : null;
    }
    case "rejected": {
      const r = parseRejectedShare(v);
      return r ? { ...r, type: "rejected" } : null;
    }
    default:
      return null;
  }
}

/** The parts of a WebSocket the stream uses (tests pass a fake). */
export type SocketLike = {
  onopen: ((ev: any) => void) | null;
  onmessage: ((ev: { data: any }) => void) | null;
  onclose: ((ev: any) => void) | null;
  onerror: ((ev: any) => void) | null;
  close(): void;
};

export type ShareStreamOptions = {
  progressUrl: string;
  /** Where to start: the wallet's next missing seq, asked at each open. */
  from: () => number;
  /** The same for rejected shares. */
  rejectedFrom?: () => number;
  onMessage: (m: StreamMessage) => void;
  onStatus?: (s: StreamStatus) => void;
  open?: (url: string) => SocketLike;
};

export class ShareStream {
  status: StreamStatus = "connecting";
  private socket: SocketLike | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private everOpened = false;
  private failures = 0;
  private opts: ShareStreamOptions;

  constructor(opts: ShareStreamOptions) {
    this.opts = opts;
  }

  start(): void {
    this.connect();
  }

  /** Stops for good. */
  close(): void {
    this.set("closed");
    this.clearTimer();
    this.drop();
  }

  private set(s: StreamStatus): void {
    if (this.status === s) return;
    this.status = s;
    this.opts.onStatus?.(s);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private drop(): void {
    const s = this.socket;
    this.socket = null;
    if (!s) return;
    s.onopen = s.onmessage = s.onclose = s.onerror = null;
    try {
      s.close();
    } catch {
      // Already closed.
    }
  }

  private connect(): void {
    this.timer = null;
    this.set("connecting");
    const url = shareStreamUrl(
      this.opts.progressUrl,
      this.opts.from(),
      this.opts.rejectedFrom?.() ?? 0
    );
    let s: SocketLike;
    try {
      s = (this.opts.open ?? ((u: string) => new WebSocket(u)))(url);
    } catch {
      this.lost();
      return;
    }
    this.socket = s;
    s.onopen = () => {
      this.everOpened = true;
      this.failures = 0;
      this.set("live");
    };
    s.onmessage = (ev) => {
      const m = parseStreamMessage(ev.data);
      if (!m) return;
      if (m.type === "end") {
        this.set("ended");
        this.drop();
      }
      this.opts.onMessage(m);
    };
    s.onerror = () => {};
    s.onclose = () => {
      this.socket = null;
      this.lost();
    };
  }

  private lost(): void {
    if (this.status === "closed" || this.status === "ended") return;
    this.failures++;
    if (!this.everOpened && this.failures >= MAX_FAILED_OPENS) {
      this.set("unavailable");
      return;
    }
    this.set("connecting");
    const wait = Math.min(
      RETRY_MAX_MS,
      RETRY_MIN_MS * 2 ** Math.min(10, this.failures - 1)
    );
    this.timer = setTimeout(() => this.connect(), wait);
  }
}
