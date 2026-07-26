#!/usr/bin/env node
/**
 * Merge our own benchmark run with String's published official run, so the
 * leaderboard can be read in one place.
 *
 * Their official results ship in the repo (official_results/), in the same shape
 * our own runs produce: { generatedAt, providers: [{ provider, ...result }] }.
 * So merging is just concatenating the two providers arrays, which lets us reuse
 * their own analyze/format code for the scoring rather than reimplementing it.
 *
 * Important caveat, printed in the output: the two runs were made on different
 * dates. Anti-bot defenses drift, so a merged table shows an approximate standing,
 * not a same-day head-to-head.
 *
 * Usage:
 *   node scripts/compare-with-official.mjs
 *   node scripts/compare-with-official.mjs --ours results/benchmark-....json
 */

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const OFFICIAL_DIR = "official_results";
const RESULTS_DIR = "results";

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const next = () => argv[++i];
    if (argv[i] === "--ours") opts.ours = next();
    else if (argv[i] === "--official") opts.official = next();
    else if (argv[i] === "--out") opts.out = next();
  }
  return opts;
}

/** Newest .json in a directory, by filename — the naming scheme is timestamp-sorted. */
function newestJson(dir) {
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  return files.length ? join(dir, files[files.length - 1]) : null;
}

function load(path, label) {
  const data = JSON.parse(readFileSync(path, "utf8"));
  if (!Array.isArray(data.providers)) throw new Error(`${label}: no providers array in ${path}`);
  return data;
}

function pct(run) {
  return run.overallSuccessRate <= 1 ? run.overallSuccessRate * 100 : run.overallSuccessRate;
}

const opts = parseArgs(process.argv.slice(2));

const officialPath = opts.official ?? newestJson(OFFICIAL_DIR);
const oursPath = opts.ours ?? newestJson(RESULTS_DIR);

if (!officialPath) {
  console.error(`No official results found in ${OFFICIAL_DIR}/`);
  process.exit(1);
}
if (!oursPath) {
  console.error(`No run of our own found in ${RESULTS_DIR}/ — run the benchmark first:`);
  console.error("  npm run benchmark -- --providers massive");
  process.exit(1);
}

const official = load(officialPath, "official");
const ours = load(oursPath, "ours");

// Our providers win on name collision, so a rerun replaces the older entry.
const ourNames = new Set(ours.providers.map((p) => p.provider));
const merged = {
  generatedAt: new Date().toISOString(),
  mergedFrom: {
    official: { path: officialPath, generatedAt: official.generatedAt },
    ours: { path: oursPath, generatedAt: ours.generatedAt }
  },
  providers: [...official.providers.filter((p) => !ourNames.has(p.provider)), ...ours.providers]
};

if (!existsSync(RESULTS_DIR)) mkdirSync(RESULTS_DIR, { recursive: true });
const outPath = opts.out ?? join(RESULTS_DIR, `merged-${merged.generatedAt.replace(/[:.]/g, "-")}.json`);
writeFileSync(outPath, JSON.stringify(merged, null, 2));

// ---- readable summary -------------------------------------------------------

const rows = merged.providers
  .map((p) => ({
    provider: p.provider,
    rate: pct(p),
    passed: p.successfulRequests,
    total: p.totalRequests,
    mine: ourNames.has(p.provider)
  }))
  .sort((a, b) => b.rate - a.rate);

const dateOf = (s) => (s ? String(s).slice(0, 10) : "unknown");
const officialDate = dateOf(official.generatedAt);
const ourDate = dateOf(ours.generatedAt);

console.log();
console.log(`Official run : ${officialDate}   (${officialPath})`);
console.log(`Our run      : ${ourDate}   (${oursPath})`);
if (officialDate !== ourDate) {
  console.log();
  console.log("NOTE: the two runs are from different dates. Anti-bot defenses change,");
  console.log("      so read this as an approximate standing rather than a same-day");
  console.log("      head-to-head. Re-run against a fresher official file when one lands.");
}
console.log();

const width = Math.max(...rows.map((r) => r.provider.length), 8);
console.log(`Rank  ${"Provider".padEnd(width)}  Success   Passed`);
console.log(`----  ${"-".repeat(width)}  -------   ------`);
rows.forEach((r, i) => {
  const mark = r.mine ? " <<<" : "";
  console.log(
    `${String(i + 1).padStart(4)}  ${r.provider.padEnd(width)}  ` +
      `${r.rate.toFixed(1).padStart(6)}%   ${String(r.passed).padStart(3)}/${r.total}${mark}`
  );
});

// If our target count differs from theirs, the comparison needs a caveat.
const ourRows = rows.filter((r) => r.mine);
const theirTotals = new Set(rows.filter((r) => !r.mine).map((r) => r.total));
for (const r of ourRows) {
  if (theirTotals.size && !theirTotals.has(r.total)) {
    console.log();
    console.log(`NOTE: ${r.provider} ran ${r.total} requests, the official providers ran`);
    console.log(`      ${[...theirTotals].join("/")}. Success rates are still comparable as`);
    console.log("      percentages, but a partial run covers fewer targets.");
  }
}

console.log();
console.log(`Merged results written to ${outPath}`);
console.log("Full report with latency scoring:");
console.log(`  npm run analyze -- --in ${outPath.replace(/\\/g, "/")}`);
console.log();
