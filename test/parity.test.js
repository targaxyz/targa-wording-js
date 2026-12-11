// Every case in test/rust-parity.json.gz gives exactly the findings the Rust
// crate gives, with the model and with the rules alone: same labels, values,
// confidence, reasons (sentences and the model's probability included) and
// byte spans, and the same category scores. The cases are the corpora, every
// string of targa-testdata, the profiles as fields, every string in the Rust
// tests, tricky strings and seeded random mixtures of rule terms.
// scripts/make-parity.sh records them.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { gunzipSync } from "node:zlib";

import { slice, toRust } from "targa-finding";

import { find, findFields, findWith, lexiconSizes, score, signals } from "targa-wording";

const fixture = JSON.parse(gunzipSync(readFileSync(new URL("rust-parity.json.gz", import.meta.url))).toString("utf8"));

test("signals and lexicon sizes are Rust's", () => {
  assert.deepEqual(
    signals().map((s) => [s.family, s.detail]),
    fixture.signals,
  );
  assert.deepEqual(
    lexiconSizes().map((s) => [s.language, s.terms]),
    fixture.sizes,
  );
});

test("every finding and score is Rust's", () => {
  let same = 0;
  let findings = 0;
  const differ = [];
  for (const { case: c, m, r, s } of fixture.cases) {
    let mine;
    let js;
    if (typeof c === "string") {
      mine = find(c);
      js = { m: mine.map(toRust), r: findWith(c, { model: false }).map(toRust), s: score(c).map((x) => [x.category, x.score]) };
    } else {
      mine = findFields(c);
      js = { m: mine.map(toRust), r: findFields(c, { model: false }).map(toRust) };
    }
    const rust = s === undefined ? { m, r } : { m, r, s };
    findings += m.length + r.length;
    if (isDeepStrictEqual(js, rust)) same += 1;
    else differ.push({ case: typeof c === "string" && c.length > 200 ? `${c.slice(0, 200)}…` : c, js, rust });
    // The string-index span covers what the byte span covers.
    for (const f of mine) {
      if (!f.span) continue;
      const text = typeof c === "string" ? c : c.find(([field]) => field === f.field)[1];
      assert.equal(Buffer.from(text, "utf8").subarray(f.span.byteStart, f.span.byteEnd).toString("utf8"), slice(text, f.span));
    }
  }
  console.log(`${same} of ${fixture.cases.length} cases give exactly the Rust findings (${findings} findings)`);
  assert.deepEqual(differ.slice(0, 5), []);
  assert.ok(fixture.cases.length >= 15000);
});
