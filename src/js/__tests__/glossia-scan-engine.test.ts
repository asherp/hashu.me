// The engine half of glossia-scan.js, with a fake Tesseract and a fake
// canvas: loading (and failing to load) the engine, one worker per
// language, flattening its output, preparing a frame, and a whole scan.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildVocab,
  getWorker,
  loadEngine,
  ocrAssetBase,
  prepareImage,
  recognize,
  scanImage,
  terminateWorkers,
} from "../glossia-scan";

const page = {
  data: {
    text: "the cat",
    confidence: 90,
    blocks: [
      {
        paragraphs: [
          {
            lines: [
              {
                words: [
                  { text: "The", confidence: 95, bbox: {} },
                  { text: "cat.", confidence: 90, bbox: {} },
                ],
              },
              { words: [{ text: "abuot", confidence: 80, bbox: {} }] },
            ],
          },
        ],
      },
      {},
    ],
  },
};

function fakeTesseract({ fail = false, errorOnLoad = null as any } = {}) {
  const worker = {
    setParameters: vi.fn(async () => undefined),
    recognize: vi.fn(async () => page),
    terminate: vi.fn(async () => undefined),
  };
  const T = {
    OEM: { LSTM_ONLY: 1 },
    createWorker: vi.fn(async (_lang: string, _oem: number, opts: any) => {
      opts.logger({ status: "loading", progress: 0.5 });
      opts.logger({ status: "no progress" });
      if (errorOnLoad) {
        opts.errorHandler(errorOnLoad);
        return new Promise(() => undefined);
      }
      if (fail) throw new Error("no wasm");
      return worker;
    }),
  };
  return { T, worker };
}

// The engine module is cached per page: one shared fake, whose
// createWorker each test swaps.
const ENGINE: any = { OEM: { LSTM_ONLY: 1 } };
function useFake(opts: any = {}) {
  const f = fakeTesseract(opts);
  ENGINE.createWorker = f.T.createWorker;
  return { T: ENGINE, worker: f.worker, createWorker: f.T.createWorker };
}

afterEach(async () => {
  await terminateWorkers();
  vi.useRealTimers();
});

describe("the OCR engine", () => {
  it("serves assets from the app, and retries a failed engine load", async () => {
    expect(ocrAssetBase()).toMatch(/\/ocr\/$/);
    await expect(
      loadEngine(async () => {
        throw new Error("offline");
      })
    ).rejects.toThrow("offline");
    useFake();
    // An ESM default export is unwrapped.
    expect(await loadEngine(async () => ({ default: ENGINE }))).toBe(ENGINE);
  });

  it("keeps one worker per language and reports progress", async () => {
    const { worker, createWorker } = useFake();
    const progress = vi.fn();
    const w = await getWorker("eng", { onProgress: progress });
    expect(w).toBe(worker);
    expect(await getWorker("eng")).toBe(worker);
    expect(createWorker).toHaveBeenCalledTimes(1);
    expect((createWorker.mock.calls[0] as any)[2].workerPath).toMatch(
      /worker\.min\.js$/
    );
    expect(progress).toHaveBeenCalledWith("loading", 0.5);
    expect(worker.setParameters).toHaveBeenCalled();
    await terminateWorkers();
    expect(worker.terminate).toHaveBeenCalled();
  });

  it("turns a dead or stalled worker into an error, and forgets it", async () => {
    const T = ENGINE;
    useFake({ errorOnLoad: "blocked" });
    await expect(getWorker("lat")).rejects.toThrow("blocked");
    T.createWorker = fakeTesseract({
      errorOnLoad: new Error("gone"),
    }).T.createWorker;
    await expect(getWorker("lat")).rejects.toThrow("gone");
    T.createWorker = fakeTesseract({ fail: true }).T.createWorker;
    await expect(getWorker("ces")).rejects.toThrow("no wasm");
    vi.useFakeTimers();
    T.createWorker = vi.fn(() => new Promise(() => undefined)) as any;
    const stalled = getWorker("deu", { timeoutMs: 2000 });
    const check = expect(stalled).rejects.toThrow("did not load within 2 s");
    await vi.advanceTimersByTimeAsync(2000);
    await check;
  });

  it("flattens words into reading order with line numbers", async () => {
    const { worker } = fakeTesseract();
    const r = await recognize(worker, "img");
    expect(r.words.map((w: any) => [w.text, w.line])).toEqual([
      ["The", 0],
      ["cat.", 0],
      ["abuot", 1],
    ]);
    worker.recognize.mockResolvedValueOnce({ data: {} } as any);
    expect(await recognize(worker, "img")).toEqual({
      text: "",
      words: [],
      confidence: undefined,
    });
  });
});

// A fake 2D canvas: the frame is grey paper with dark, slanted lines of ink.
function fakeCanvas(slope = 0) {
  return (w: number, h: number) => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const row = Math.round(y - x * slope);
        const ink = ((row % 40) + 40) % 40 < 4;
        const v = ink ? 30 : 200;
        const i = (y * w + x) * 4;
        data[i] = data[i + 1] = data[i + 2] = v;
        data[i + 3] = 255;
      }
    const ctx = {
      drawImage: vi.fn(),
      getImageData: () => ({ data }),
      putImageData: vi.fn(),
      fillRect: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
    };
    return { width: w, height: h, getContext: () => ctx } as any;
  };
}

describe("preparing a frame", () => {
  it("scales into range, stretches contrast and straightens a slant", async () => {
    const small = { width: 200, height: 100 };
    const flat = await prepareImage(small, { createCanvas: fakeCanvas(0) });
    expect(flat.scale).toBe(7);
    expect(flat.skew).toBe(0);
    const tilted = await prepareImage(
      { naturalWidth: 600, naturalHeight: 300 },
      {
        minSide: 300,
        maxSide: 500,
        contrast: false,
        createCanvas: fakeCanvas(Math.tan((3 * Math.PI) / 180)),
      }
    );
    expect(tilted.scale).toBeCloseTo(500 / 600);
    expect(Math.abs(tilted.skew)).toBeGreaterThan(2);
    const kept = await prepareImage(
      { videoWidth: 400, videoHeight: 300 },
      { minSide: 300, maxSide: 500, deskew: false, createCanvas: fakeCanvas() }
    );
    expect(kept).toMatchObject({ scale: 1, skew: 0 });
    await expect(prepareImage({ width: 0 })).rejects.toThrow("no size");
  });
});

describe("a whole scan", () => {
  it("reads, snaps to the vocabulary and summarises", async () => {
    useFake();
    const progress = vi.fn();
    const r = await scanImage("raw image", {
      vocab: buildVocab(["the", "cat", "about"]),
      prepare: false,
      onProgress: progress,
    });
    expect(r.text).toBe("The cat.\nabout");
    expect(r.summary.words).toBe(3);
    expect(r.canvas).toBe(null);
    expect(progress).toHaveBeenCalledWith("recognizing text", 0);
    const prepared = await scanImage(
      { width: 200, height: 100 },
      {
        vocab: buildVocab(["the", "cat", "about"]),
        prepareOptions: { createCanvas: fakeCanvas() },
      }
    );
    expect(prepared.canvas).toBeTruthy();
  });
});
