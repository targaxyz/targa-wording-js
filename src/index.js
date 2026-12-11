// Find the wording of scams and abuse in messages and profile texts, in
// English, Spanish, Portuguese, Russian and Chinese. The JavaScript port of
// the Rust crate targa-wording: the same rules, the same trained model, the
// same findings (compare with `toRust` from targa-finding).
//
// It does not look for whole scam sentences. It looks for short terms that
// belong to signal families (a promised return, a sum per day, a request for a
// code, a claim to be the bank, a move to a messenger, haste, secrecy...), and
// a category fires when enough of its families fire together. A small trained
// model then moves a finding up or down one level.
//
// "targa-wording/rules-only" has the same functions without the model, for a
// much smaller browser bundle.

import { bundledModel } from "./bundled-model.js";
import { featuresOf, findFieldsWith, findText, read, resolve, run, scoreParts } from "./core.js";
import { bundledMatcher } from "./matcher.js";
import { parseModel } from "./model.js";

export { CATEGORIES, MAX_TEXT, defaultOptions, explain, lexiconSizes, score, signals } from "./core.js";

/**
 * The scam and abuse wording in `text`, with the default options: one finding
 * per category that fires, strongest first. Each finding has kind "wording",
 * `label` set to the category, `value` set to the terms that counted (in
 * plain, unmasked form, at most eight, joined by ", "), a span from the first
 * to the last of those terms in `text`, and reasons: `wording_<category>`,
 * then `signal_<family>` for each family that counted, strongest first, then
 * `quoted` or `warning_context` when the finding is held at low, then
 * `model_score` when the model ran. Reads at most MAX_TEXT bytes.
 */
export function find(text) {
  return findText(text, undefined, bundledModel);
}

/** `find`, with options: `{ minConfidence, categories, model }`. Throws a TypeError for a malformed option. */
export function findWith(text, options) {
  return findText(text, options, bundledModel);
}

/**
 * The wording of several texts that belong together, such as the fields of a
 * profile: [field, text] pairs (or an object of them). Families that fire in
 * different fields count together. Each finding has `field` set to the part
 * where its terms weigh most, and its span counts in that part.
 */
export function findFields(fields, options) {
  return findFieldsWith(fields, options, bundledModel);
}

const parsed = new WeakMap();

/** A model file, parsed once per Uint8Array. */
function modelOf(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError("a model file is a Uint8Array");
  let model = parsed.get(bytes);
  if (!model) {
    model = parseModel(bytes);
    parsed.set(bytes, model);
  }
  return model;
}

/**
 * Tools for checking the model against the Rust crate and its reference
 * vectors. Parts are [field or null, text] pairs. Not part of the stable API.
 */
export const training = Object.freeze({
  /** The hash bits of the bundled model. */
  bundledBits() {
    const model = bundledModel();
    return model ? model.bits : null;
  },
  /** The active feature buckets of some parts, for `bits` hash bits. */
  features(parts, bits) {
    const matcher = bundledMatcher();
    return featuresOf(
      matcher,
      parts.map(([f, t]) => read(matcher, f, t)),
      bits,
    );
  },
  /** The head names and integer scores a model file (a Uint8Array) gives some parts: [name, score] pairs. */
  scores(bytes, parts) {
    const model = modelOf(bytes);
    const matcher = bundledMatcher();
    const scored = scoreParts(
      matcher,
      parts.map(([f, t]) => read(matcher, f, t)),
      model,
    );
    return model.heads.map((h, k) => [h.name, scored.scores[k]]);
  },
  /** The findings with a model file other than the bundled one. */
  findWithModel(bytes, parts, options) {
    return run(parts, resolve(options), modelOf(bytes));
  },
  /** Whether the bundled model loaded and passed its checksum. */
  bundledModelLoads() {
    return bundledModel() !== null;
  },
});
