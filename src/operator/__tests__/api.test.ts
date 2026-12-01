import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  call,
  cleanUrl,
  operatorApiCandidates,
  signInOperator,
  signInSupplier,
} from "../api";

type Reply = Response | Error | ((url: string, init: any) => Response);

/** Answers fetch calls in order, recording them. */
function replies(...rs: Reply[]) {
  const calls: Array<{ url: string; init: any }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: any) => {
      calls.push({ url, init });
      const r = rs.shift();
      if (!r) throw new Error("unexpected fetch " + url);
      if (r instanceof Error) throw r;
      return typeof r === "function" ? r(url, init) : r;
    })
  );
  return calls;
}
const json = (v: unknown, status = 200) =>
  new Response(JSON.stringify(v), { status });

afterEach(() => vi.unstubAllGlobals());

describe("addresses", () => {
  it("adds a scheme and drops trailing slashes", () => {
    expect(cleanUrl("  ")).toBe("");
    expect(cleanUrl("mint.example.com/")).toBe("https://mint.example.com");
    expect(cleanUrl("127.0.0.1:3334")).toBe("http://127.0.0.1:3334");
    expect(cleanUrl("localhost:3334//")).toBe("http://localhost:3334");
    expect(cleanUrl("http://x.example")).toBe("http://x.example");
  });

  it("tries the /operator path first, unless typed", () => {
    expect(operatorApiCandidates("mint.example")).toEqual([
      "https://mint.example/operator",
      "https://mint.example",
    ]);
    expect(operatorApiCandidates("https://mint.example/operator/")).toEqual([
      "https://mint.example/operator",
    ]);
  });
});

describe("calls", () => {
  it("sends the bearer token or dashboard key, and JSON bodies", async () => {
    const calls = replies(json({ ok: 1 }), json({ ok: 2 }));
    expect(
      await call({ kind: "operator", api: "https://m", token: "t" }, "/a")
    ).toEqual({ ok: 1 });
    expect(calls[0].init).toMatchObject({
      method: "GET",
      headers: { Authorization: "Bearer t" },
      credentials: "omit",
    });
    await call({ kind: "supplier", api: "https://s", key: "k" }, "/b", {
      body: { x: 1 },
    });
    expect(calls[1].init).toMatchObject({
      method: "POST",
      headers: { "x-hashu-key": "k", "Content-Type": "application/json" },
      body: '{"x":1}',
    });
  });

  it("returns nothing for 204 and text that isn't JSON", async () => {
    replies(new Response(null, { status: 204 }), new Response("plain"));
    const m = { kind: "operator" as const, api: "https://m" };
    expect(await call(m, "/a", { method: "DELETE" })).toBeUndefined();
    expect(await call(m, "/b")).toBe("plain");
  });

  it("turns failures into readable errors", async () => {
    const m = { kind: "operator" as const, api: "https://m" };
    replies(json({ error: "bad password" }, 401));
    await expect(call(m, "/a")).rejects.toMatchObject({
      status: 401,
      message: "bad password",
    });
    replies(json({ detail: "nope" }, 400));
    await expect(call(m, "/a")).rejects.toThrow("nope");
    replies(new Response("oops", { status: 500 }));
    await expect(call(m, "/a")).rejects.toThrow("oops");
    replies(new Response("", { status: 502, statusText: "Bad Gateway" }));
    await expect(call(m, "/a")).rejects.toThrow("502 Bad Gateway");
    replies(new TypeError("Failed to fetch"));
    await expect(call(m, "/a")).rejects.toMatchObject({ status: 0 });
    const abort = new Error("aborted");
    abort.name = "AbortError";
    replies(abort);
    await expect(call(m, "/a")).rejects.toBe(abort);
  });
});

describe("signing in", () => {
  const session = { token: "t", user: "admin", expires_in_s: 60 };

  it("finds the operator API at the mint's /operator path", async () => {
    const calls = replies(json(session));
    expect(await signInOperator("mint.example", "admin", "pw")).toEqual({
      api: "https://mint.example/operator",
      session,
    });
    expect(JSON.parse(calls[0].init.body)).toEqual({
      user: "admin",
      password: "pw",
    });
  });

  it("falls back to the address itself when /operator isn't there", async () => {
    const calls = replies(new Response("", { status: 404 }), json(session));
    const { api } = await signInOperator("127.0.0.1:3334", "a", "b");
    expect(api).toBe("http://127.0.0.1:3334");
    expect(calls.map((c) => c.url)).toEqual([
      "http://127.0.0.1:3334/operator/api/session",
      "http://127.0.0.1:3334/api/session",
    ]);
  });

  it("explains when no address has an operator sign-in", async () => {
    replies(
      new Response("", { status: 403 }),
      new Response("", { status: 405 })
    );
    await expect(signInOperator("m.example", "a", "b")).rejects.toMatchObject({
      status: 405,
      message: expect.stringMatching(/No operator sign-in here/),
    });
    replies(json({ hello: 1 }), json({}));
    await expect(signInOperator("m.example", "a", "b")).rejects.toThrow(
      "not as a Hashu mine"
    );
  });

  it("stops at a wrong password", async () => {
    replies(json({ error: "wrong password" }, 401));
    await expect(signInOperator("m.example", "a", "b")).rejects.toThrow(
      "wrong password"
    );
  });

  it("checks a supplier key and reads its status", async () => {
    const calls = replies(json({}), json({ name: "Rig Co" }));
    expect(await signInSupplier("rig.hashu.io/", "k")).toEqual({
      api: "https://rig.hashu.io",
      status: { name: "Rig Co" },
    });
    expect(calls.map((c) => c.url)).toEqual([
      "https://rig.hashu.io/api/settings",
      "https://rig.hashu.io/api/supplier",
    ]);
    expect(new ApiError(1, "x").status).toBe(1);
  });
});
