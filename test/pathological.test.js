// Inputs built to make a careless matcher slow. A text is read up to MAX_TEXT
// bytes, every word is tried against the terms that share its first letters,
// and a gap spans at most three words, so 100 kB of any of these takes
// milliseconds to a few hundred. The limits leave room for a slow machine.

import assert from "node:assert/strict";
import { test } from "node:test";

import { slice } from "targa-finding";

import { CATEGORIES, MAX_TEXT, find, findFields, score } from "targa-wording";

const SIZE = 100_000;
const LIMIT = 2000;

const fill = (piece, size) => piece.repeat(Math.floor(size / piece.length) + 1);

const PIECES = [
  // Runs of one thing.
  "a", "a ", "1", "1 ", "1x ", "x1 ", "$1 ", "1% ", "1,000 ", "1 000 ", ".", ". ", ",", "\n", "\"", "« ", "“",
  "a.com ", "www.", "https://", "一", "不", "😀", "❤️ ", "​", "１",
  // Words the rule files know, so every term with that start is tried.
  "send ", "send me ", "guaranteed ", "profit ", "not ", "never ", "scam ", "investment ", "double your ", "code ",
  "verify your account ", "gana ", "inversión ", "pix ", "ganhe ", "заработок ", "не ", "код ", "收益", "转账",
  "加微信", "稳赚", "send 1 get 2 ", "earn $100 daily ",
];

test("long inputs finish fast", () => {
  let worst = 0;
  for (const piece of PIECES) {
    const input = fill(piece, SIZE);
    const start = performance.now();
    const found = find(input);
    score(input);
    const took = performance.now() - start;
    worst = Math.max(worst, took);
    assert.ok(took < LIMIT, `${JSON.stringify(piece)} repeated took ${took} ms`);
    assert.ok(found.length <= CATEGORIES.length);
    for (const f of found) {
      assert.ok(f.span, "every finding has a span");
      assert.ok(f.span.byteEnd <= MAX_TEXT + 4, `${JSON.stringify(piece)}: a span past the bound`);
      assert.equal(typeof slice(input, f.span), "string");
    }
  }
  console.log(`worst: ${worst.toFixed(0)} ms`);
});

test("many fields finish fast", () => {
  const text = fill("guaranteed profit, send me $100 ", 4000);
  const fields = Array.from({ length: 40 }, () => ["bio", text]);
  const start = performance.now();
  const found = findFields(fields, { minConfidence: "low" });
  assert.ok(performance.now() - start < LIMIT * 4);
  assert.ok(found.length <= CATEGORIES.length);
});

test("one long token of each kind", () => {
  for (const c of ["a", "1", "一", ".", "@", "я", "１", "٣", "é", "$", "%", "x"]) {
    const input = c.repeat(SIZE);
    const start = performance.now();
    find(input);
    assert.ok(performance.now() - start < LIMIT, c);
  }
});

test("lone surrogates and odd strings do not throw", () => {
  for (const s of ["\ud800", "a\udc00b guaranteed", "\ud83d", "💰\ud800 send 1 get 2", "\0\0\0", "﻿￾"]) {
    assert.ok(Array.isArray(find(s)));
    assert.ok(Array.isArray(score(s)));
  }
  assert.throws(() => find(42), TypeError);
  assert.throws(() => findFields("bio"), TypeError);
  assert.throws(() => findFields([["bio"]]), TypeError);
});
