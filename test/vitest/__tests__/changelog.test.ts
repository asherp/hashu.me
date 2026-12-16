import { describe, expect, it } from "vitest";
import { execSync } from "child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import changelog from "../../../scripts/changelog.cjs";

const {
  parseNotes,
  readNotes,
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

  it("reads user-facing lines from CHANGELOG.md by PR", () => {
    const notes = parseNotes(
      "# Changelog\n\n  - stray detail\nIntro mentioning #9 inline.\n- #3 Short line.  \n  - Detail one.\n  * Detail two \n* #2 Star line\n- #3 Later dup\n  - dup detail\n- no pr\n  - orphan\n"
    );
    expect([...notes]).toEqual([
      [3, { t: "Short line.", d: ["Detail one.", "Detail two"] }],
      [2, { t: "Star line", d: [] }],
    ]);
    expect(parseNotes(undefined).size).toBe(0);
    const commits = parseLog(
      "\x1eccc\t2026-12-15T01:00:00Z\tWallet: C (#3)\n\nsrc/a.ts\n" +
        "\x1eaaa\t2026-12-15T00:30:00Z\tA (#4)\n\nsrc/c.ts\n"
    );
    expect(
      buildChangelog(commits, false, 10, notes).map((e: any) => [e.t, e.d])
    ).toEqual([
      ["Short line.", ["Detail one.", "Detail two"]],
      ["A", undefined],
    ]);
    expect(
      buildChangelog(commits, false, 10, parseNotes("- #4 Four.\n"))[1]
    ).not.toHaveProperty("d");
    expect(readNotes(join(tmpdir(), "no-such-dir-xyz")).size).toBe(0);
  });

  it("lists a release's merges under the release's version", () => {
    const commits = parseLog(
      "\x1erel\t2026-12-16T05:00:00Z\tMerge pull request #9 from asherp/dev\n" +
        "\x1ehot\t2026-12-16T04:00:00Z\tHotfix (#8)\n\nsrc/h.ts\n"
    );
    const releases = new Map([
      [
        "rel",
        parseLog(
          "\x1ed2\t2026-12-16T03:00:00Z\tTwo (#7)\n\nsrc/b.ts\n" +
            "\x1ed1\t2026-12-15T03:00:00Z\tOperator: one (#6)\n\nsrc/operator/a.vue\n" +
            "\x1ed0\t2026-12-15T02:00:00Z\tZero (#5)\n\nsrc/a.ts\n"
        ),
      ],
    ]);
    const notes = parseNotes("- #7 Two, for users.\n  - Detail.\n");
    expect(buildChangelog(commits, false, 10, notes, releases)).toEqual([
      {
        v: "2026.12.16.2",
        c: "d2",
        t: "Two, for users.",
        pr: 7,
        d: ["Detail."],
      },
      { v: "2026.12.16.2", c: "d0", t: "Zero", pr: 5 },
      { v: "2026.12.16.1", c: "hot", t: "Hotfix", pr: 8 },
    ]);
    expect(buildChangelog(commits, false, 1, notes, releases)).toHaveLength(1);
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
      writeFileSync(join(dir, "CHANGELOG.md"), "- #1 A, for users.\n");
      expect(resolveChangelog(dir)[0].t).toBe("A, for users.");
      // A release: dev's squash merges reach main in one merge commit.
      execSync(
        "git add -A && git commit -q -m 'Notes' && git checkout -q -b dev",
        {
          cwd: dir,
          env,
        }
      );
      for (const [f, msg] of [
        ["b.ts", "Wallet: b (#2)"],
        ["c.ts", "Wallet: c (#3)"],
      ]) {
        writeFileSync(join(dir, "src", f), "1");
        execSync(`git add -A && git commit -q -m '${msg}'`, { cwd: dir, env });
      }
      execSync(
        "git checkout -q - && git merge -q --no-ff -m 'Merge pull request #4 from x/dev' dev",
        { cwd: dir, env }
      );
      expect(resolveChangelog(dir).map((e: any) => [e.v, e.t, e.pr])).toEqual([
        ["2026.12.14.3", "C", 3],
        ["2026.12.14.3", "B", 2],
        ["2026.12.14.1", "A, for users.", 1],
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
