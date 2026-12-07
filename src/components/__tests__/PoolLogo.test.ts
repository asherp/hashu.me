import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { VueWrapper } from "@vue/test-utils";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { knownMintLogo, poolLogo, providerLogo } from "src/js/pool-logos";

let PoolLogo: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  PoolLogo = (await import("../PoolLogo.vue")).default;
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

describe("pool logos", () => {
  it("knows Hashpool's mint by its domain only", () => {
    const logo = poolLogo("stratum+tcp://stratum.hashpool.dev:34256");
    expect(knownMintLogo("https://mint.hashpool.dev")).toBe(logo);
    expect(knownMintLogo("https://mint.hashpool.dev.evil.example")).toBeNull();
    expect(knownMintLogo("https://mint.hashu.io")).toBeNull();
    expect(knownMintLogo("not a url")).toBeNull();
  });

  it("knows the pools by host", () => {
    for (const url of [
      "stratum+ssl://stratum.braiins.com:3443",
      "stratum+tcp://mine.ocean.xyz:3334",
      "stratum+ssl://public-pool.io:4333",
      "stratum+tcp://btc.viabtc.io:3333",
      "stratum+tcp://btc.f2pool.com:1314",
      "stratum+tcp://solo.ckpool.org:3333",
      "stratum+tcp://stratum.hashpool.dev:34256",
      "braiins.com",
    ]) {
      expect(poolLogo(url), url).toBeTruthy();
    }
    expect(poolLogo("stratum+tcp://pool.example:3333")).toBeNull();
    expect(poolLogo("")).toBeNull();
    expect(poolLogo(undefined as any)).toBeNull();
    expect(poolLogo("stratum+tcp://mine.ocean.xyz:3334")).not.toBe(
      poolLogo("stratum+ssl://stratum.braiins.com:3443")
    );
    expect(providerLogo("braiins")).toBe(
      poolLogo("stratum+ssl://stratum.braiins.com:3443")
    );
    expect(providerLogo("rigly")).toBeNull();
    expect(providerLogo(null)).toBeNull();
  });

  it("shows the logo, Rigly's mark, or a pickaxe", async () => {
    const kind = async (props: any) => {
      wrapper?.unmount();
      wrapper = await mountApp(PoolLogo, { props });
      await settle();
      return wrapper.find("[data-logo]").attributes("data-logo");
    };
    expect(
      await kind({ poolUrl: "stratum+ssl://stratum.braiins.com:3443" })
    ).toBe("image");
    expect(wrapper!.find("img").exists()).toBe(true);
    expect(await kind({ provider: "ocean" })).toBe("image");
    expect(
      await kind({
        provider: "rigly",
        poolUrl: "stratum+tcp://solo.ckpool.org:3333",
      })
    ).toBe("rigly");
    expect(await kind({ poolUrl: "stratum+tcp://pool.example:3333" })).toBe(
      "none"
    );
  });
});
