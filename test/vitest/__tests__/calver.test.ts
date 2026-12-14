import { describe, expect, it } from "vitest";
import { execSync } from "child_process";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import calver from "../../../scripts/calver.cjs";

const { calDay, calVer, resolveCalVer } = calver;

describe("calendar version", () => {
  it("names the UTC day of the commit", () => {
    expect(calDay("2026-12-13T19:28:00-06:00")).toBe("2026.12.14");
    expect(calDay("2027-01-05T10:00:00Z")).toBe("2027.01.05");
    expect(calDay("nope")).toBeNull();
  });

  it("counts the commits that day up to the built one", () => {
    const times = [
      "2026-12-14T01:27:48Z",
      "2026-12-14T01:16:15Z",
      "2026-12-14T00:08:04Z",
      "2026-12-13T23:56:44Z",
    ];
    expect(calVer(times, false)).toBe("2026.12.14.3");
    expect(calVer(times.slice(3), false)).toBe("2026.12.13.1");
    // Cut-short history that day: date only, never a guessed counter.
    expect(calVer(times.slice(0, 2), true)).toBe("2026.12.14");
    expect(calVer(times, true)).toBe("2026.12.14.3");
    expect(calVer([], false)).toBeNull();
  });

  it("reads a git checkout, and nothing outside one", () => {
    const dir = mkdtempSync(join(tmpdir(), "calver-"));
    try {
      expect(resolveCalVer(dir)).toBe("");
      const env = {
        ...process.env,
        GIT_AUTHOR_NAME: "t",
        GIT_AUTHOR_EMAIL: "t@t",
        GIT_COMMITTER_NAME: "t",
        GIT_COMMITTER_EMAIL: "t@t",
      };
      execSync("git init -q .", { cwd: dir, env });
      for (const t of [
        "2026-12-13T23:00:00Z",
        "2026-12-14T01:00:00Z",
        "2026-12-14T02:00:00Z",
      ])
        execSync(`git commit -q --allow-empty -m x`, {
          cwd: dir,
          env: { ...env, GIT_COMMITTER_DATE: t, GIT_AUTHOR_DATE: t },
        });
      expect(resolveCalVer(dir)).toBe("2026.12.14.2");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
