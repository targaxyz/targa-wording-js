// targa-wording without the trained model: the rules alone, as the main entry
// point gives with `{ model: false }`, for a browser bundle about a fifth of
// the size. The functions are the same; the `model` option is accepted and
// has no effect, and no finding carries a `model_score` reason.

import { findFieldsWith, findText } from "./core.js";

export { CATEGORIES, MAX_TEXT, explain, lexiconSizes, score, signals } from "./core.js";

const none = () => null;

/** Every category, every confidence; the model is off here: a fresh object each call. */
export function defaultOptions() {
  return { minConfidence: "low", categories: [], model: false };
}

/** The scam and abuse wording in `text`, by the rules alone: one finding per category that fires, strongest first. */
export function find(text) {
  return findText(text, undefined, none);
}

/** `find`, with options: `{ minConfidence, categories }`. Throws a TypeError for a malformed option. */
export function findWith(text, options) {
  return findText(text, options, none);
}

/** The wording of several texts that belong together, such as the fields of a profile, by the rules alone. */
export function findFields(fields, options) {
  return findFieldsWith(fields, options, none);
}
