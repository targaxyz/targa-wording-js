// Replays the Rust crate's corpora (copied under test/data/): the building and
// set-aside splits in five languages, and the profile corpora of
// targa-testdata. All of them are also training data of the bundled model, so
// the rates show fit, not accuracy (data/MODEL.md has the honest estimate).
// The tests fail as the Rust ones do: when more than 1% of the honest entries
// of a corpus give a finding at medium or high.
//
// Scam entries are {"id", "lang", "expect", "field", "disguise", "text"},
// honest ones {"id", "lang", "near", "field", "why", "text"}.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { atLeast, hasReason } from "targa-finding";

import { find, findFields } from "targa-wording";

const load = (path) => JSON.parse(readFileSync(new URL(`data/${path}`, import.meta.url), "utf8"));
const LANGS = ["en", "es", "pt", "ru", "zh"];
const counts = (f) => !hasReason(f, "quoted") && !hasReason(f, "warning_context");
const pct = (a, b) => ((100 * a) / Math.max(b, 1)).toFixed(1);

function measure(split) {
  const r = { scams: 0, found: 0, foundCategory: 0, medium: 0, honest: 0, honestMedium: 0, honestLow: 0 };
  for (const lang of LANGS) {
    for (const entry of load(`${split}/${lang}_scam.json`)) {
      const counted = find(entry.text).filter(counts);
      r.scams += 1;
      if (counted.length > 0) r.found += 1;
      if (counted.some((f) => entry.expect.includes(f.label))) r.foundCategory += 1;
      if (counted.some((f) => atLeast(f.confidence, "medium"))) r.medium += 1;
    }
    for (const entry of load(`${split}/${lang}_honest.json`)) {
      const found = find(entry.text);
      r.honest += 1;
      if (found.some((f) => atLeast(f.confidence, "medium"))) r.honestMedium += 1;
      else if (found.length > 0) r.honestLow += 1;
    }
  }
  console.log(
    `${split}: scams ${r.scams} found ${pct(r.found, r.scams)}% (expected category ${pct(r.foundCategory, r.scams)}%), ` +
      `medium or high ${pct(r.medium, r.scams)}%; honest ${r.honest} medium or high ${r.honestMedium} (${pct(r.honestMedium, r.honest)}%), low only ${r.honestLow}`,
  );
  return r;
}

test("building corpus: at most 1% of honest texts at medium or more", () => {
  const r = measure("build");
  assert.ok(r.honestMedium * 100 <= r.honest);
  assert.ok(r.medium * 100 >= r.scams * 90);
});

test("set-aside corpus", () => {
  const r = measure("setaside");
  assert.ok(r.honestMedium * 100 <= r.honest);
});

const PROFILE_FIELDS = ["display_name", "username", "headline", "bio"];
const profileFindings = (entry) => findFields(PROFILE_FIELDS.filter((f) => typeof entry.profile[f] === "string").map((f) => [f, entry.profile[f]]));

test("profile corpora of targa-testdata", () => {
  for (const [scams, honest] of [
    ["scam_profiles", "innocent_profiles"],
    ["scam_profiles_2", "innocent_profiles_2"],
  ]) {
    const scamEntries = load(`profiles/${scams}.json`);
    let found = 0;
    let medium = 0;
    for (const e of scamEntries) {
      const counted = profileFindings(e).filter(counts);
      if (counted.length > 0) found += 1;
      if (counted.some((f) => atLeast(f.confidence, "medium"))) medium += 1;
    }
    const honestEntries = load(`profiles/${honest}.json`);
    const alarms = honestEntries.filter((e) => profileFindings(e).some((f) => atLeast(f.confidence, "medium"))).length;
    console.log(`${scams}: found ${found}/${scamEntries.length} medium or high ${medium}; ${honest}: medium or high ${alarms}/${honestEntries.length}`);
    assert.ok(alarms * 100 <= honestEntries.length, `${honest}: more than 1% flagged`);
  }
});

test("honest lines of targa-testdata", () => {
  let lines = 0;
  let alarms = 0;
  const check = (text) => {
    lines += 1;
    if (find(text).some((f) => atLeast(f.confidence, "medium"))) alarms += 1;
  };
  for (const name of ["contacts_innocents.json", "contacts_innocents_2.json"]) for (const e of load(`honest/${name}`)) check(e.text);
  load("honest/links_innocent.json").lines.forEach(check);
  console.log(`honest lines: ${lines}, medium or high ${alarms}`);
  assert.ok(lines > 500);
  assert.ok(alarms * 100 <= lines);
});
