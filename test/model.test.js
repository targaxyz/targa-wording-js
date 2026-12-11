// The bundled model reproduces the Rust crate's reference vectors bit for bit
// (test/data/model_vectors.json, from targa-wording-rs/tests), refuses a
// damaged file, and can be turned off.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { findWith, training } from "targa-wording";

const vectors = JSON.parse(readFileSync(new URL("data/model_vectors.json", import.meta.url), "utf8"));
const file = new Uint8Array(readFileSync(new URL("../data/model-v1.bin", import.meta.url)));

test("the bundled model is the model file, checksum and all", () => {
  assert.ok(training.bundledModelLoads());
  assert.equal(training.bundledBits(), 17);
  const sum = new DataView(file.buffer, file.byteOffset, file.byteLength).getUint32(file.length - 4, true);
  assert.equal(sum.toString(16).padStart(8, "0"), vectors.checksum);
});

test("reference vectors: integer head scores and feature buckets", () => {
  assert.equal(vectors.vectors.length, 200);
  let withFeatures = 0;
  for (const v of vectors.vectors) {
    const scores = training.scores(file, v.fields);
    assert.deepEqual(
      scores.map(([name]) => name),
      vectors.heads,
    );
    assert.deepEqual(
      scores.map(([, s]) => s),
      v.scores,
      JSON.stringify(v.fields),
    );
    if (v.features) {
      withFeatures += 1;
      assert.deepEqual(training.features(v.fields, 17), v.features);
    }
  }
  assert.equal(withFeatures, 20);
});

test("a damaged model file is refused", () => {
  assert.throws(() => training.scores(new Uint8Array(0), [[null, "x"]]), /too short/);
  const bad = file.slice();
  bad[10] ^= 1;
  assert.throws(() => training.scores(bad, [[null, "x"]]), /checksum/);
});

test("the model reason, and the switch", () => {
  const text = "I'm a widowed engineer on an offshore rig, I feel we are meant to be. Rarely here, text me on WhatsApp";
  const withModel = findWith(text);
  assert.ok(withModel.length > 0);
  assert.ok(withModel.every((f) => f.reasons.some((r) => r.code === "model_score")));
  const without = findWith(text, { model: false });
  assert.ok(without.every((f) => !f.reasons.some((r) => r.code === "model_score")));
});
