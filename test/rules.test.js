// The rule files under data/ load and pass the Rust build script's checks, the
// compiled rules shipped in src/rules-data.js are exactly what they load to,
// and the tokenizer, links and quotes behave as the Rust crate's unit tests
// say.

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

import { loadRules } from "../scripts/rules.mjs";
import { links, quoted } from "../src/matcher.js";
import { GAP, MONEY, NUMBER, REF, WORD, bundledRules, compile, decode } from "../src/rules.js";
import shipped from "../src/rules-data.js";
import { tokens } from "../src/token.js";

const data = new URL("../data/", import.meta.url);
const files = [
  ...["families.json", "categories.json"].map((n) => [n, readFileSync(new URL(n, data), "utf8")]),
  ...readdirSync(new URL("lexicon/", data))
    .filter((n) => n.endsWith(".json"))
    .map((n) => [`lexicon/${n}`, readFileSync(new URL(`lexicon/${n}`, data), "utf8")]),
];
const lower = (w) => w.toLowerCase();

test("the shipped rules are the rule files, compiled", () => {
  const rules = loadRules(files);
  assert.deepEqual(compile(rules), shipped);
  assert.deepEqual(decode(shipped), rules);
  assert.deepEqual(rules.languages, ["common", "en", "es", "pt", "ru", "zh"]);
  assert.deepEqual(
    bundledRules().categories.map((c) => c.name),
    ["investment", "job", "romance", "giveaway", "marketplace", "impersonation", "phishing", "adult", "account_sale", "extortion"],
  );
});

test("terms are read as the Rust crate reads them", () => {
  const extra = JSON.stringify({ version: 1, language: "en", terms: { earn: ["Earn {$} ~ <per_time>"] } });
  const rules = loadRules([...files.filter(([n]) => !n.startsWith("lexicon/")), ["lexicon/en.json", extra]], lower);
  const perTime = rules.families.findIndex((f) => f.name === "per_time");
  assert.deepEqual(rules.terms[0].pieces, [{ type: WORD, text: "earn" }, { type: MONEY }, { type: GAP }, { type: REF, family: perTime }]);
  const zh = JSON.stringify({ version: 1, language: "zh", terms: { earn: ["日赚{n}"] } });
  const zhRules = loadRules([...files.filter(([n]) => !n.startsWith("lexicon/")), ["lexicon/zh.json", zh]], lower);
  assert.deepEqual(zhRules.terms[0].pieces, [{ type: WORD, text: "日" }, { type: WORD, text: "赚" }, { type: NUMBER }]);
});

test("a mistake in a rule file names the file and the term", () => {
  const base = files.filter(([n]) => !n.startsWith("lexicon/"));
  const bad = (term) => () => loadRules([...base, ["lexicon/en.json", JSON.stringify({ version: 1, language: "en", terms: { earn: [term] } })]], lower);
  for (const term of ["ab* cd", "~ free", "free ~ ~ money", "free 100", "<nothing>", "{y}", "赚"]) {
    assert.throws(bad(term), /lexicon\/en\.json: "earn" term/, term);
  }
  assert.doesNotThrow(bad("free"));
  assert.throws(() => loadRules([...base, ["lexicon/en.json", '{"version": 1, "language": "es"}']], lower), /"language" is "es"/);
  assert.throws(() => loadRules([...base, ["lexicon/en.json", '{"version": 1, "version": 1}']], lower), /appears twice/);
  assert.throws(() => loadRules(base, lower), /no lexicon files/);
});

test("tokens", () => {
  const words = (t) => tokens(t).map((x) => x.text);
  assert.deepEqual(words("earn $1,500/day — from home!"), ["earn", "1,500", "day", "from", "home"]);
  assert.deepEqual(words("日赚500元"), ["日", "赚", "500", "元"]);
  assert.deepEqual(words("от 50 000 ₽, 1 2"), ["от", "50 000", "1", "2"]);
  assert.deepEqual(words("ganhe R$300, US$ 5"), ["ganhe", "300", "5"]);
  assert.deepEqual(words("ещё"), ["еще"]);
  assert.deepEqual(words("兼職 時間"), ["兼", "职", "时", "间"]);
  assert.deepEqual(words(""), []);
  const marks = tokens("earn $300 or 20% daily, x10 or 5x, 500元, 7 apples")
    .filter((t) => t.number)
    .map((t) => [t.money, t.percent, t.mult]);
  assert.deepEqual(marks, [
    [true, false, false],
    [false, true, false],
    [false, false, true],
    [false, false, true],
    [true, false, false],
    [false, false, false],
  ]);
  assert.equal(tokens("rtx4090")[1].mult, false);
  let t = tokens("no experience, earn don't");
  assert.ok(!t[1].afterPause && t[2].afterPause && !t[4].afterPause);
  t = tokens("no. guaranteed");
  assert.ok(t[1].afterBreak && t[1].afterPause);
});

test("links and quotes", () => {
  const text = "go to secure-login.example/x?y=1, or www.example.org. not e.g. or v1.2 or node.js";
  assert.deepEqual(
    links(text).map(([a, b]) => text.slice(a, b)),
    ["secure-login.example/x?y=1", "www.example.org"],
  );
  assert.deepEqual(links(""), []);
  const q = "red flags: 'guaranteed returns', «доход», “free usdt” and don't say it's fine; \"open";
  assert.deepEqual(
    quoted(q).map(([a, b]) => q.slice(a, b)),
    ["guaranteed returns", "доход", "free usdt"],
  );
});
