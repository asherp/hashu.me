import { readFileSync } from "fs";
import { resolve } from "path";
import { describe, expect, it } from "vitest";
import { isDevHost } from "src/js/hashu";

// dev.hashu.io serves the dev branch against the live mines; its header
// says "Dev" so it isn't mistaken for app.hashu.io.
describe("isDevHost", () => {
  it("is true on dev.* hosts", () => {
    expect(isDevHost("dev.hashu.io")).toBe(true);
    expect(isDevHost("DEV.hashu.io")).toBe(true);
  });

  it("is false elsewhere", () => {
    expect(isDevHost("app.hashu.io")).toBe(false);
    expect(isDevHost("localhost")).toBe(false);
    expect(isDevHost("devices.example.com")).toBe(false);
    expect(isDevHost("mydev.hashu.io")).toBe(false);
    expect(isDevHost(undefined)).toBe(false);
  });

  it("drives the header's Dev badge", () => {
    const src = readFileSync(
      resolve(__dirname, "../../components/MainHeader.vue"),
      "utf8"
    );
    expect(src).toMatch(/v-if="isDev"/);
    expect(src).toMatch(/isDevHost\(location\.hostname\)/);
  });
});
