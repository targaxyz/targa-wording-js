// The examples of the README and of the Rust crate's documentation.

import assert from "node:assert/strict";
import { test } from "node:test";

import { hasReason, slice } from "targa-finding";

import { CATEGORIES, MAX_TEXT, defaultOptions, find, findFields, findWith, lexiconSizes, score, signals } from "targa-wording";

test("README example", () => {
  const text = "My mentor turned $500 into $9,400 in three weeks. Guaranteed 4% daily, DM me on telegram";
  const found = find(text);
  assert.equal(found[0].kind, "wording");
  assert.equal(found[0].label, "investment");
  assert.equal(found[0].confidence, "high");
  assert.ok(hasReason(found[0], "wording_investment"));
  assert.ok(hasReason(found[0], "signal_guarantee"));
  assert.ok(hasReason(found[0], "signal_offplatform"));
  assert.equal(found[0].reasons[0].code, "wording_investment");
  assert.ok(slice(text, found[0].span).startsWith("My mentor"));

  assert.equal(find("Скинь пожалуйста код из смс, он пришел тебе по ошибке")[0].label, "impersonation");
  assert.equal(find("Ganhe R$ 300 por dia curtindo vídeos pelo celular, chama no zap")[0].label, "job");
  assert.equal(find("转1个eth立返2个，限前100名")[0].label, "giveaway");

  const warned = find('PSA: nobody will "double your crypto", it\'s a scam. Never send to a giveaway address.');
  assert.ok(warned.every((f) => f.confidence === "low"));

  assert.deepEqual(find("Our fixed deposit pays 4.1% a year, no guarantees on the fund."), []);
});

test("options", () => {
  const text = "Easy part-time job: like videos from your phone, $150 a day paid daily, text our HR on WhatsApp";
  const found = findWith(text, { minConfidence: "medium", categories: ["job"] });
  assert.equal(found.length, 1);
  assert.equal(found[0].label, "job");
  assert.deepEqual(findWith("we have a giveaway on Friday", { minConfidence: "high" }), []);
  assert.deepEqual(defaultOptions(), { minConfidence: "low", categories: [], model: true });
  assert.throws(() => findWith(text, { minConfidence: "urgent" }), TypeError);
  assert.throws(() => findWith(text, { categories: "job" }), TypeError);
  assert.throws(() => findWith(text, { model: "no" }), TypeError);
  assert.throws(() => findWith(text, null), TypeError);
});

test("impersonation asks for a code", () => {
  const found = find("This is the security team of your bank. Tell me the code we just sent you to cancel the transfer.");
  assert.equal(found[0].label, "impersonation");
  assert.ok(hasReason(found[0], "signal_credential_request"));
});

test("fields count together", () => {
  const fields = [
    ["headline", "Widower, engineer on an offshore oil rig"],
    ["bio", "Rarely here, text me on WhatsApp"],
  ];
  const found = findFields(fields);
  assert.equal(found[0].label, "romance");
  assert.equal(found[0].field, "headline");
  assert.equal(slice(fields[0][1], found[0].span), "Widower, engineer on an offshore oil rig");
  // An object works too, in its own order.
  assert.deepEqual(findFields(Object.fromEntries(fields)), found);
});

test("scores, signals and sizes", () => {
  const scores = score("Send 0.1 BTC and receive 0.2 BTC back, giveaway ends in 1 hour");
  assert.equal(scores[0].category, "giveaway");
  assert.ok(scores[0].score >= 6);
  assert.equal(CATEGORIES.length, 10);
  assert.ok(CATEGORIES.includes("impersonation"));
  assert.ok(signals().some((s) => s.family === "credential_request"));
  assert.ok(lexiconSizes().some((s) => s.language === "en" && s.terms > 1000));
  assert.equal(MAX_TEXT, 32768);
});

test("spans point into the text as written", () => {
  const text = "ｇｕａｒａｎｔｅｅｄ 5% daily profit 💰, text me on t.me/demo_user";
  const found = find(text);
  assert.ok(found.length > 0);
  for (const f of found) {
    const written = slice(text, f.span);
    assert.equal(Buffer.from(text).subarray(f.span.byteStart, f.span.byteEnd).toString(), written);
  }
});

test("rules-only gives what the model switch gives", async () => {
  const lite = await import("targa-wording/rules-only");
  const texts = [
    "My mentor turned $500 into $9,400 in three weeks. Guaranteed 4% daily, DM me on telegram",
    "I'm a widowed engineer on an offshore rig, I feel we are meant to be. Rarely here, text me on WhatsApp",
    "Our fixed deposit pays 4.1% a year, no guarantees on the fund.",
  ];
  for (const t of texts) {
    assert.deepEqual(lite.find(t), findWith(t, { model: false }));
    assert.deepEqual(lite.findWith(t, { model: true, minConfidence: "medium" }), findWith(t, { model: false, minConfidence: "medium" }));
  }
  const fields = [["headline", "Widower on an oil rig"], ["bio", "text me on WhatsApp"]];
  assert.deepEqual(lite.findFields(fields), findFields(fields, { model: false }));
  assert.equal(lite.defaultOptions().model, false);
  assert.deepEqual(lite.CATEGORIES, CATEGORIES);
});
