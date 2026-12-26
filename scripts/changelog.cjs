// What's new, per version: the merges on main (squash merges, one per PR),
// newest first, each with the calendar version it shipped in. Built from git
// at build time (quasar.config.js bakes it in as APP_CHANGELOG). A release
// (a merge commit of dev into main) lists each squash merge it brings from
// dev, all under the release's version. Each merge
// reads as its line in CHANGELOG.md ("- #<PR> <text>"), or its merge title
// when it has none. Merges that touch only the operator app, tests, CI or
// docs are left out: wallet users never see them.
const { execSync } = require("child_process");
const { readFileSync } = require("fs");
const { join } = require("path");
const { calVer } = require("./calver.cjs");

/** Paths a wallet user never runs. */
const NOT_WALLET = [
  /^src\/operator\//,
  /^public-operator\//,
  /^public-dev\//,
  /^\.github\//,
  /^\.agents\//,
  /^test\//,
  /^docs\//,
  /\/__tests__\//,
  /\.md$/,
];

/** Whether a merge changed anything in the wallet. */
function touchesWallet(files) {
  return files.some((f) => !NOT_WALLET.some((re) => re.test(f)));
}

/** "Wallet: Foo (#12)" -> { title: "Foo", pr: 12 }. */
function cleanTitle(subject) {
  let title = subject.trim();
  let pr = null;
  const m = title.match(/\s*\(#(\d+)\)$/);
  if (m) {
    pr = Number(m[1]);
    title = title.slice(0, m.index).trim();
  }
  title = title.replace(/^wallet:\s*/i, "");
  if (title) title = title[0].toUpperCase() + title.slice(1);
  return { title, pr };
}

/**
 * CHANGELOG.md entries by PR number: `- #<PR> <headline>` at the start of a
 * line, then indented `- <detail>` bullets under it.
 */
function parseNotes(text) {
  const notes = new Map();
  let current = null;
  for (const line of String(text || "").split("\n")) {
    const head = line.match(/^[-*]\s+#(\d+)\s+(.+?)\s*$/);
    if (head) {
      const pr = Number(head[1]);
      current = notes.has(pr) ? null : { t: head[2], d: [] };
      if (current) notes.set(pr, current);
      continue;
    }
    const detail = line.match(/^\s+[-*]\s+(.+?)\s*$/);
    if (detail && current) current.d.push(detail[1]);
    else if (line.trim()) current = null;
  }
  return notes;
}

/** CHANGELOG.md at `cwd`, parsed; empty when there is none. */
function readNotes(cwd) {
  try {
    return parseNotes(readFileSync(join(cwd, "CHANGELOG.md"), "utf8"));
  } catch {
    return new Map();
  }
}

/**
 * Parses `git log --first-parent --name-only` output in the format
 * "\x1e<hash>\t<ISO time>\t<subject>" followed by the changed files.
 */
function parseLog(out) {
  return out
    .split("\x1e")
    .map((block) => block.split("\n").filter((l) => l.trim()))
    .filter((lines) => lines.length)
    .map((lines) => {
      const [hash, time, ...rest] = lines[0].split("\t");
      return { hash, time, subject: rest.join("\t"), files: lines.slice(1) };
    });
}

/**
 * Entries from parsed log commits (newest first): version, short commit,
 * text (its CHANGELOG.md headline, else its title), PR number, and `d`,
 * its CHANGELOG.md detail bullets when it has any. `shallow` as in
 * calVer. At most `limit` entries. `releases` maps a release merge's hash
 * to the commits it brings in (parsed the same way, newest first): those
 * become the entries, under the release's version.
 */
function buildChangelog(
  commits,
  shallow,
  limit,
  notes = new Map(),
  releases = new Map()
) {
  const times = commits.map((c) => c.time);
  const out = [];
  for (let i = 0; i < commits.length && out.length < limit; i++) {
    const v = calVer(times.slice(i), shallow);
    if (!v) continue;
    const merged = releases.get(commits[i].hash) || [commits[i]];
    for (const c of merged) {
      if (out.length >= limit) break;
      if (!touchesWallet(c.files)) continue;
      const { title, pr } = cleanTitle(c.subject);
      const note = pr ? notes.get(pr) : null;
      const t = note ? note.t : title;
      if (!t) continue;
      const entry = { v, c: c.hash.slice(0, 7), t, pr };
      if (note && note.d.length) entry.d = note.d;
      out.push(entry);
    }
  }
  return out;
}

/** Changelog of the checkout at `cwd`, or [] outside git. */
function resolveChangelog(cwd, limit = 40) {
  try {
    const run = (cmd) =>
      execSync(`git ${cmd}`, { cwd, stdio: "pipe", maxBuffer: 1 << 24 })
        .toString()
        .trim();
    const FORMAT = "--name-only --format=%x1e%H%x09%cI%x09%s";
    const log = run(`log --first-parent -n 100 ${FORMAT} HEAD`);
    const shallow = run("rev-parse --is-shallow-repository") === "true";
    // Releases: merge commits on main's first-parent line. What each brings
    // in is dev's own first-parent line since main's previous commit.
    const releases = new Map();
    const merges = run("rev-list --first-parent --merges -n 100 HEAD");
    for (const hash of merges.split("\n").filter(Boolean)) {
      const inner = run(`log --first-parent ${FORMAT} ${hash}^1..${hash}^2`);
      releases.set(hash, parseLog(inner));
    }
    return buildChangelog(
      parseLog(log),
      shallow,
      limit,
      readNotes(cwd),
      releases
    );
  } catch (err) {
    console.warn("Unable to read the changelog from git");
    return [];
  }
}

module.exports = {
  touchesWallet,
  cleanTitle,
  parseNotes,
  readNotes,
  parseLog,
  buildChangelog,
  resolveChangelog,
};
