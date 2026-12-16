import { describe, expect, it } from "vitest";
import { execSync } from "child_process";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import releaseHeading from "../../../scripts/release-heading.cjs";
import changelog from "../../../scripts/changelog.cjs";

const { addReleaseHeading, prsFromSubjects, releaseOf } = releaseHeading;

const FILE =
  "# Changelog\n\nIntro.\n\n- #9 Nine.\n- #8 Eight.\n  - Detail.\n- #7 Seven.\n\n## 2026.12.15.1\n\n- #5 Five.\n";

describe("release heading", () => {
  it("heads the released entries, leaving newer ones unreleased", () => {
    const out = addReleaseHeading(FILE, "2026.12.16.2", [8, 7]);
    expect(out).toBe(
      "# Changelog\n\nIntro.\n\n- #9 Nine.\n\n## 2026.12.16.2\n\n- #8 Eight.\n  - Detail.\n- #7 Seven.\n\n## 2026.12.15.1\n\n- #5 Five.\n"
    );
    // Same release again, or nothing to head: unchanged.
    expect(addReleaseHeading(out, "2026.12.16.2", [8])).toBe(out);
    expect(addReleaseHeading(FILE, "2026.12.16.3", [5, 4])).toBe(FILE);
  });

  it("heads an entry right after the intro", () => {
    expect(addReleaseHeading("Intro.\n\n- #3 Three.\n", "v", ["3"])).toBe(
      "Intro.\n\n## v\n\n- #3 Three.\n"
    );
    expect(addReleaseHeading("Intro.\n- #3 Three.\n", "v", [3])).toBe(
      "Intro.\n\n## v\n\n- #3 Three.\n"
    );
  });

  it("keeps What's new reading every entry", () => {
    const out = addReleaseHeading(FILE, "2026.12.16.2", [8, 7]);
    const notes = changelog.parseNotes(out);
    expect([...notes.keys()]).toEqual([9, 8, 7, 5]);
    expect(notes.get(8)).toEqual({ t: "Eight.", d: ["Detail."] });
  });

  it("reads PR numbers from merge subjects", () => {
    expect(prsFromSubjects("A (#12)\nNotes\nB (#3) \n")).toEqual([12, 3]);
  });

  it("finds a release merge's version and PRs in git", () => {
    const dir = mkdtempSync(join(tmpdir(), "release-"));
    try {
      const env = {
        ...process.env,
        GIT_AUTHOR_NAME: "t",
        GIT_AUTHOR_EMAIL: "t@t",
        GIT_COMMITTER_NAME: "t",
        GIT_COMMITTER_EMAIL: "t@t",
        GIT_COMMITTER_DATE: "2026-12-16T02:00:00Z",
      };
      const run = (cmd: string) =>
        execSync(cmd, { cwd: dir, env }).toString().trim();
      run("git init -q -b main .");
      const commit = (f: string, msg: string) => {
        writeFileSync(join(dir, f), msg);
        run(`git add -A && git commit -q -m '${msg}'`);
      };
      commit("a", "A (#1)");
      run("git checkout -q -b dev");
      commit("b", "B (#2)");
      commit("c", "C (#3)");
      run("git checkout -q main");
      expect(releaseOf("HEAD", dir)).toBeNull();
      run("git merge -q --no-ff -m 'Merge pull request #4 from x/dev' dev");
      expect(releaseOf("HEAD", dir)).toEqual({
        version: "2026.12.16.2",
        prs: [3, 2],
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
