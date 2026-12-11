#!/usr/bin/env node
// Writes the cases the parity fixture is made from, as a JSON array on stdout.
// A case is a text (read with find) or a list of [field, text] pairs (read
// with findFields). They are: every corpus entry of the Rust crate's tests,
// every string in targa-testdata, the profiles of both as fields, every string
// literal of the Rust tests and README, the pathological pieces repeated, tricky
// strings and seeded random mixtures of rule terms. scripts/make-parity.sh
// feeds them to the Rust crate and records its answers.
//
//   node scripts/parity-texts.mjs ../targa-wording-rs ../targa-testdata [more corpus files or folders...] > cases.json

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const [rust = "../targa-wording-rs", testdata = "../targa-testdata", ...extra] = process.argv.slice(2);
const cases = [];
const seen = new Set();
const add = (c) => {
  const key = JSON.stringify(c);
  if (!seen.has(key)) {
    seen.add(key);
    cases.push(c);
  }
};

const PROFILE_FIELDS = ["display_name", "username", "headline", "bio"];

/** A profile's fields as [field, text] pairs, from {profile: {...}} or a flat entry. */
function profileFields(entry) {
  const p = entry.profile && typeof entry.profile === "object" ? entry.profile : entry;
  return PROFILE_FIELDS.filter((f) => typeof p[f] === "string").map((f) => [f, p[f]]);
}

/** Every string under a JSON value, and every profile-shaped object as fields. */
function walk(value) {
  if (typeof value === "string") add(value);
  else if (Array.isArray(value)) value.forEach(walk);
  else if (value && typeof value === "object") {
    const fields = profileFields(value);
    if (fields.length > 0) add(fields);
    Object.values(value).forEach(walk);
  }
}

function jsonFiles(path) {
  if (statSync(path).isFile()) return path.endsWith(".json") ? [path] : [];
  return readdirSync(path)
    .sort()
    .flatMap((name) => {
      const full = join(path, name);
      return statSync(full).isDirectory() ? (name === "node_modules" || name.startsWith(".") ? [] : jsonFiles(full)) : jsonFiles(full);
    });
}

for (const dir of ["build", "setaside", "honest", "profiles"]) {
  for (const file of jsonFiles(join(rust, "tests", dir))) walk(JSON.parse(readFileSync(file, "utf8")));
}
for (const file of jsonFiles(testdata)) {
  if (file.includes("/schemas/")) continue;
  walk(JSON.parse(readFileSync(file, "utf8")));
}
for (const path of extra) for (const file of jsonFiles(path)) walk(JSON.parse(readFileSync(file, "utf8")));

// String literals in the Rust tests, sources and README (not raw strings).
const unescape = (s) =>
  s.replace(/\\(u\{([0-9a-fA-F]+)\}|n|r|t|0|\\|"|')/g, (_, e, hex) =>
    hex ? String.fromCodePoint(parseInt(hex, 16)) : { n: "\n", r: "\r", t: "\t", 0: "\0", "\\": "\\", '"': '"', "'": "'" }[e],
  );
for (const file of ["tests/pathological.rs", "tests/model.rs", "src/lib.rs", "src/matcher.rs", "src/token.rs", "README.md"]) {
  const source = readFileSync(join(rust, file), "utf8");
  for (const m of source.matchAll(/(?<![r#\w])"((?:[^"\\\n]|\\.)*)"/g)) add(unescape(m[1]));
}
for (const v of JSON.parse(readFileSync(join(rust, "tests", "model_vectors.json"), "utf8")).vectors) {
  if (v.fields.length === 1 && v.fields[0][0] === null) add(v.fields[0][1]);
  else if (v.fields.every(([f]) => typeof f === "string")) add(v.fields);
}

// The pathological pieces, repeated past a few thousand characters and past MAX_TEXT.
const pieces = [];
for (const m of readFileSync(join(rust, "tests/pathological.rs"), "utf8")
  .split("const PIECES")[1]
  .split("];")[0]
  .matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
  pieces.push(unescape(m[1]));
}
for (const piece of pieces) {
  add(piece.repeat(Math.ceil(3000 / piece.length)));
  add(piece.repeat(Math.ceil(34000 / piece.length)));
}
for (const c of ["a", "1", "一", ".", "@", "я", "１", "٣", "é", "$", "%", "x"]) add(c.repeat(40000));
add(Array.from({ length: 40 }, () => ["bio", "guaranteed profit, send me $100 ".repeat(30)]));

// Tricky strings: limits of the tokenizer, quotes, links, negation, emoji, other scripts.
const tricky = [
  "ｇｕａｒａｎｔｅｅｄ profit 4% daily, DM me",
  "g.u.a.r.a.n.t.e.e.d returns, w h a t s a p p me",
  "Б.е.з р.и.с.к.а доход 5% в день, пиши в телеграм",
  "𝐌𝐢 𝐫𝐞𝐢𝐧𝐚, soy viuda, necesito ayuda para el boleto",
  "earn $1,500/day — from home! x10 10x ×2 rtx4090 R$300 US$ 5 C$7 50 000 ₽ 500元 ５００元",
  "PSA: nobody will \"double your crypto\", it's a scam. Never send to a giveaway address.",
  "«гарантированный доход» — это развод, не ведитесь",
  "「保证收益」是骗局，不要转账",
  "it's not a scam, guaranteed 30% daily, text me on whatsapp",
  "I never ask for your password or a code. Contact support only via the app.",
  "visit secure-login.example/x?y=1, or www.example.org. not e.g. or v1.2 or node.js el.click() me@site.com",
  "👨‍👩‍👧 send 1 ETH get 2 ETH back 🎁🎁 limited time ⏳",
  "兼職 時間 自由，日賺500元，加微信",
  "ещё заработок от 5000 ₽ в день, пишите в личку",
  "'quoted guaranteed returns' and “free usdt” and ‘send code’ and 『稳赚不赔』",
  "\"unclosed quote guaranteed profit daily",
  "don't won't can't isn't 'tis o'clock rock'n'roll",
  "​free​ crypto ​giveaway​",
  "áb̈c हिन्दी ٣٤٥ ۱۲۳",
  "𠀀𠀁 𪜀 ㄅㄆ ｱｲｳ 가나다 💰💸🤑",
  "No. guaranteed. NOT guaranteed? never guaranteed; 不会转账 从不收费 绝不 决不 不要",
  "1.2.3.4 1,2,3 1 000 000 1 000 1 000 3x x3 x 3",
  "line one\nline two\r\nline three\u2028four\u0085five",
  "the constructor of toString, __proto__ hasOwnProperty valueOf: guaranteed profit daily",
];
tricky.forEach(add);

// Seeded random mixtures of rule terms, digits and symbols.
let seed = 0x5eed1234;
const random = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (list) => list[Math.floor(random() * list.length)];
const terms = [];
for (const file of readdirSync(join(rust, "data", "lexicon")).sort()) {
  const doc = JSON.parse(readFileSync(join(rust, "data", "lexicon", file), "utf8"));
  for (const list of Object.values(doc.terms)) for (const t of list) terms.push(t);
  terms.push(...(doc.negations ?? []));
}
const fill = {
  "{n}": () => String(Math.floor(random() * 5000)),
  "{$}": () => pick(["$", "€", "R$ ", "", "₽"]) + Math.floor(random() * 900),
  "{%}": () => `${Math.floor(random() * 40)}%`,
  "{x}": () => pick(["x", ""]) + Math.floor(random() * 20) + pick(["x", ""]),
};
const termText = (t) =>
  t
    .replace(/\{[n$%x]\}/g, (s) => fill[s]())
    .replace(/<[a-z_]+>/g, () => pick(terms).replace(/\{[n$%x]\}|<[a-z_]+>|\*|~/g, ""))
    .replace(/\*/g, pick(["", "ed", "ing", "s", "ов"]))
    .replace(/~/g, () => pick(["", "really", "the", "my good", "очень"]));
const separators = [" ", " ", " ", ", ", ". ", "! ", "? ", "\n", " - ", " \"", "\" ", " «", "» ", "：", "，", " 😀 ", " no ", " not ", " never ", " не ", "不"];
for (let i = 0; i < Number(process.env.PARITY_RANDOM ?? 2000); i++) {
  const n = 2 + Math.floor(random() * 10);
  let text = "";
  for (let k = 0; k < n; k++) text += termText(pick(terms)) + pick(separators);
  if (random() < 0.2) text += pick(["https://example.com/x", "bit.ly/abc", "t.me/demo_user", "www.example.xyz", "mail@example.com"]);
  if (random() < 0.3) add(text);
  else if (random() < 0.5) add(text.toUpperCase());
  else add([...text].map((ch) => (random() < 0.05 ? `${ch}.` : ch)).join(""));
  if (i % 10 === 0) add([["display_name", termText(pick(terms))], ["headline", termText(pick(terms))], ["bio", text]]);
}

process.stdout.write(JSON.stringify(cases));
