import { readFileSync } from "fs";
import { resolve } from "path";
import { describe, expect, it } from "vitest";

// The burger menu must stay in reach when the page scrolls (Asher 12-17).
describe("MainHeader stays on screen", () => {
  const src = readFileSync(resolve(__dirname, "../MainHeader.vue"), "utf8");
  const style = src.slice(src.indexOf("<style"));
  const header = style.slice(style.indexOf(".q-header {"));
  const block = header.slice(0, header.indexOf("}"));

  it("is sticky at the top, not relative", () => {
    expect(block).toMatch(/position:\s*sticky/);
    expect(block).toMatch(/top:/);
    expect(block).not.toMatch(/position:\s*relative/);
  });

  it("is opaque so cards don't show through", () => {
    expect(block).toMatch(/background:\s*inherit/);
  });
});
