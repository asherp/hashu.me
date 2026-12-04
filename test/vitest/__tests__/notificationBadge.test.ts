import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { join } from "node:path";
import { NOTIFICATION_BADGE } from "src/js/notification-badge";

/** Decodes an 8-bit RGBA, non-interlaced PNG into its raw pixels. */
function decode(buf: Buffer) {
  expect(buf.subarray(1, 4).toString()).toBe("PNG");
  let off = 8;
  let w = 0;
  let h = 0;
  const idat: Buffer[] = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.subarray(off + 4, off + 8).toString();
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      expect([data[8], data[9], data[12]]).toEqual([8, 6, 0]);
    } else if (type === "IDAT") idat.push(data);
    off += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * 4;
  const px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= 4 ? px[y * stride + x - 4] : 0;
      const b = y > 0 ? px[(y - 1) * stride + x] : 0;
      const c = x >= 4 && y > 0 ? px[(y - 1) * stride + x - 4] : 0;
      const p = a + b - c;
      const pa = Math.abs(p - a);
      const pb = Math.abs(p - b);
      const pc = Math.abs(p - c);
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      const add = [0, a, b, (a + b) >> 1, paeth][f];
      px[y * stride + x] = (v + add) & 0xff;
    }
  }
  return { w, h, px };
}

const load = (dir: string) =>
  decode(readFileSync(join(__dirname, "../../..", dir, NOTIFICATION_BADGE)));

describe("notification badges", () => {
  for (const dir of ["public", "public-operator"]) {
    it(`${dir}: 96 px, white on transparent`, () => {
      const { w, h, px } = load(dir);
      expect([w, h]).toEqual([96, 96]);
      let opaque = 0;
      for (let i = 0; i < px.length; i += 4) {
        const alpha = px[i + 3];
        if (alpha === 0) continue;
        opaque++;
        // Android uses only alpha; every drawn pixel is (anti-aliased) white.
        expect([px[i], px[i + 1], px[i + 2]]).toEqual([255, 255, 255]);
      }
      // Something is drawn, and most of the square stays clear.
      expect(opaque).toBeGreaterThan(500);
      expect(opaque).toBeLessThan(96 * 96 * 0.6);
      // Corners are transparent: a silhouette, not a tile.
      expect(px[3]).toBe(0);
      expect(px[px.length - 1]).toBe(0);
    });
  }

  it("the operator badge (ring) differs from the wallet's (bare cup)", () => {
    const wallet = load("public").px;
    const operator = load("public-operator").px;
    expect(wallet.equals(operator)).toBe(false);
    // The ring touches the edge midpoints; the bare cup leaves the left edge clear.
    const leftMid = (px: Buffer) => px[(48 * 96 + 1) * 4 + 3];
    expect(leftMid(operator)).toBeGreaterThan(0);
    expect(leftMid(wallet)).toBe(0);
  });
});
