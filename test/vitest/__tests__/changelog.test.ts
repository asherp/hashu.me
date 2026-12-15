import { describe, expect, it } from "vitest";
import { execSync } from "child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import changelog from "../../../scripts/changelog.cjs";

const {
  touchesWallet,
  cleanTitle,
  parseLog,
  buildChangelog,
  resolveChangelog,
} = changelog;

describe("changelog", () => {
  it("leaves out merges no wallet user runs", () => {
    expect(touchesWallet(["src/operator/x.vue", "README.md"])).toBe(false);
    expect(touchesWallet(["src/components/__tests__/A.test.ts"])).toBe(false);
    expect(touchesWallet([".github/workflows/ci.yml", "test/e2e/a.mjs"])).toBe(
      false
    );
    expect(
      touchesWallet(["src/operator/x.vue", "src/i18n/en-US/index.ts"])
    ).toBe(true);
    expect(touchesWallet([])).toBe(false);
  });

  it("trims titles to the change and keeps the PR", () => {
    expect(cleanTitle("Wallet: calendar version (#202)")).toEqual({
      title: "Calendar version",
      pr: 202,
    });
    expect(cleanTitle("Fix thing")).toEqual({ title: "Fix thing", pr: null });
    expect(cleanTitle("Wallet: (#3)")).toEqual({ title: "", pr: 3 });
  });

  it("gives each merge the version it shipped in", () => {
    const out =
      "\x1eccc\t2026-12-15T01:00:00Z\tWallet: C (#3)\n\nsrc/a.ts\n" +
      "\x1ebbb\t2026-12-14T03:00:00Z\tOperator app: B (#2)\n\nsrc/operator/b.vue\n" +
      "\x1eaaa\t2026-12-14T02:00:00Z\tA\twith tab\n\nsrc/c.ts\n";
    const commits = parseLog(out);
    expect(commits[2].subject).toBe("A\twith tab");
    expect(buildChangelog(commits, false, 10)).toEqual([
      { v: "2026.12.15.1", c: "ccc", t: "C", pr: 3 },
      { v: "2026.12.14.1", c: "aaa", t: "A\twith tab", pr: null },
    ]);
    expect(buildChangelog(commits, false, 1)).toHaveLength(1);
    // Shallow history cut that day: date only for the last one we can see.
    expect(buildChangelog(commits, true, 10)[1].v).toBe("2026.12.14");
  });

  it("reads a git checkout, and nothing outside one", () => {
    const dir = mkdtempSync(join(tmpdir(), "changelog-"));
    try {
      expect(resolveChangelog(dir)).toEqual([]);
      const env = {
        ...process.env,
        GIT_AUTHOR_NAME: "t",
        GIT_AUTHOR_EMAIL: "t@t",
        GIT_COMMITTER_NAME: "t",
        GIT_COMMITTER_EMAIL: "t@t",
        GIT_COMMITTER_DATE: "2026-12-14T02:00:00Z",
      };
      execSync("git init -q .", { cwd: dir, env });
      mkdirSync(join(dir, "src"));
      writeFileSync(join(dir, "src", "a.ts"), "1");
      execSync("git add -A && git commit -q -m 'Wallet: add a (#1)'", {
        cwd: dir,
        env,
      });
      expect(resolveChangelog(dir)).toEqual([
        expect.objectContaining({ v: "2026.12.14.1", t: "Add a", pr: 1 }),
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
