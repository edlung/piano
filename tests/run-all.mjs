/**
 * Test runner — runs all JS tests and reports results.
 *
 * Unlike the old `&&` chain, this runner runs EVERY test file and
 * reports pass/fail counts at the end.  Exits with code 1 if any fail.
 *
 * Usage:
 *   node tests/run-all.mjs
 */

import { readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const TESTS_DIR = dirname(fileURLToPath(import.meta.url));
const GLOB = /^[^.].*\.test\.js$/;

const files = readdirSync(TESTS_DIR)
  .filter((name) => GLOB.test(name))
  .sort();

const results = [];

for (const file of files) {
  const filePath = resolve(TESTS_DIR, file);
  const url = pathToFileURL(filePath).href;
  try {
    await import(url);
    results.push({ file, status: "pass" });
    console.log(`PASS  ${file}`);
  } catch (err) {
    results.push({ file, status: "fail", error: err.message });
    console.error(`FAIL  ${file}`);
    console.error(`      ${err.message.split("\n")[0]}`);
  }
}

const passed = results.filter((r) => r.status === "pass").length;
const failed = results.filter((r) => r.status === "fail").length;

console.log("");
console.log(`=== JS tests: ${passed} passed, ${failed} failed, ${results.length} total ===`);

if (failed > 0) {
  console.log("");
  console.log("Failed tests:");
  for (const r of results) {
    if (r.status === "fail") {
      console.log(`  ${r.file} — ${r.error}`);
    }
  }
  process.exit(1);
}
