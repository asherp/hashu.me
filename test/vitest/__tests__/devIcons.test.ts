import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// The dev wallet (HASHU_CHANNEL=dev, dev.hashu.io) has its own icons and
// the name "Dev", so it can't be mistaken for the wallet or Operator on a
// phone that has all three installed.
const root = join(__dirname, "../../..");
const icons = (dir: string) =>
  readdirSync(join(root, dir, "icons")).filter((f) => f !== "badge-96x96.png");

describe("dev wallet icons", () => {
  it("cover every icon Operator overrides", () => {
    expect(icons("public-dev").sort()).toEqual(icons("public-operator").sort());
  });

  it("differ from the wallet's and Operator's", () => {
    const f = "icons/icon-192x192.png";
    const dev = readFileSync(join(root, "public-dev", f));
    expect(dev.equals(readFileSync(join(root, "public", f)))).toBe(false);
    expect(dev.equals(readFileSync(join(root, "public-operator", f)))).toBe(
      false
    );
  });

  it("pinned tab has no ring", () => {
    const svg = readFileSync(
      join(root, "public-dev/icons/safari-pinned-tab.svg"),
      "utf8"
    );
    expect(svg).not.toContain("<circle");
  });

  it("are used, with the name Dev, only in the dev build", () => {
    const cfg = readFileSync(join(root, "quasar.config.js"), "utf8");
    expect(cfg).toMatch(/HASHU_CHANNEL === "dev"/);
    expect(cfg).toMatch(/overlayPublicDir\("dev"\)/);
    expect(cfg).toMatch(/short_name = "Dev"/);
  });
});
