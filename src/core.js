// What both entry points share: the rules, the reading of a text, and the
// combination with a model when one is given. index.js passes the bundled
// model; rules-only.js never loads it. Internal: not part of the public API.

import { atLeast, confidenceRank, finding as makeFinding } from "targa-finding";
import { unmaskMapped } from "targa-unmask";

import { UNMASK_OPTIONS, bundledMatcher, links, quoted } from "./matcher.js";
import { MAX_WORDS, features as modelFeatures, headIndex, modelWord, probability, scores as headScores } from "./model.js";
import { weight } from "./rules.js";
import { tokens } from "./token.js";

/** The categories, as they appear in a finding's `label` and in its reason code `wording_<category>`. */
export const CATEGORIES = Object.freeze([
  "investment",
  "job",
  "romance",
  "giveaway",
  "marketplace",
  "impersonation",
  "phishing",
  "adult",
  "account_sale",
  "extortion",
]);

/** The longest text read, in UTF-8 bytes; the rest is not checked. Each part given to findFields has this limit. */
export const MAX_TEXT = 32 * 1024;

/**
 * An input of at most this many words (a display name, a headline) is made of
 * little but its wording: an anchor found in it adds a point.
 */
const SHORT = 8;

/** Every category, every confidence, the model on: a fresh object each call. */
export function defaultOptions() {
  return { minConfidence: "low", categories: [], model: true };
}

export function resolve(options) {
  if (options === undefined) return defaultOptions();
  if (options === null || typeof options !== "object") throw new TypeError("options must be an object");
  const out = defaultOptions();
  if (options.minConfidence !== undefined) {
    if (confidenceRank(options.minConfidence) < 0) throw new TypeError('options.minConfidence must be "low", "medium" or "high"');
    out.minConfidence = options.minConfidence;
  }
  if (options.categories !== undefined) {
    const list = options.categories;
    if (typeof list === "string" || list === null || typeof list[Symbol.iterator] !== "function") {
      throw new TypeError("options.categories must be an array of strings");
    }
    out.categories = [...list];
    if (out.categories.some((c) => typeof c !== "string")) throw new TypeError("options.categories must be an array of strings");
  }
  if (options.model !== undefined) {
    if (typeof options.model !== "boolean") throw new TypeError("options.model must be a boolean");
    out.model = options.model;
  }
  return out;
}

/** The longest prefix of `text` of at most `max` UTF-8 bytes that ends on a character boundary. */
function cut(text, max) {
  if (text.length * 3 <= max) return text;
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    let w = 1;
    let units = 1;
    if (c >= 0x80) w = c < 0x800 ? 2 : 3;
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        w = 4;
        units = 2;
      }
    }
    if (bytes + w > max) return text.slice(0, i);
    bytes += w;
    i += units - 1;
  }
  return text;
}

/** One text, read: its words, its hits and whether each stands in quotation marks. */
export function read(matcher, field, text) {
  const unmasked = unmaskMapped(cut(text, MAX_TEXT), UNMASK_OPTIONS);
  const words = tokens(unmasked.text);
  const hits = matcher.hits(words);
  if (matcher.link !== null) {
    for (const [start, end] of links(unmasked.text)) hits.push({ family: matcher.link, start, end, weak: false });
  }
  const short = words.length <= SHORT; // narrowed in `outcomes` to short inputs
  const modelWords = words.slice(0, MAX_WORDS).map((t) => modelWord(t.text));
  const quotes = quoted(unmasked.text);
  const marked = hits.map((h) => [h, quotes.some(([a, b]) => a <= h.start && h.end <= b)]);
  return { field, short, unmasked, words: modelWords, hits: marked };
}

export function featuresOf(matcher, parts, bits) {
  const words = [];
  for (const p of parts) {
    for (const w of p.words) {
      if (words.length === MAX_WORDS) break;
      words.push(w);
    }
  }
  const families = [];
  for (const p of parts) for (const [h, inside] of p.hits) families.push([matcher.rules.families[h.family].name, inside]);
  return modelFeatures(words, families, bits);
}

export function scoreParts(matcher, parts, model) {
  return {
    model,
    scores: headScores(model, featuresOf(matcher, parts, model.bits)),
    // At most eight words in all: too short for the model to lower a finding.
    fewWords: parts.reduce((n, p) => n + p.words.length, 0) <= SHORT,
  };
}

/** The families that fired, those that fired at least twice in places that do not overlap, in a short text, and as a phrase. */
function fired(hits) {
  const out = { once: new Set(), twice: new Set(), short: new Set(), strong: new Set() };
  const ranges = [];
  for (const [h, short] of hits) {
    ranges.push([h.family, h.start, h.end]);
    if (short) out.short.add(h.family);
    if (!h.weak) out.strong.add(h.family);
  }
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  let last = null; // [family, end]
  for (const [family, start, end] of ranges) {
    if (last !== null && last[0] === family) {
      if (start >= last[1]) {
        out.twice.add(family);
        last = [family, end];
      }
    } else {
      out.once.add(family);
      last = [family, end];
    }
  }
  return out;
}

/** The score of a category for a set of families that fired, or null when none of its anchors fired. */
function categoryScore(category, f) {
  if (!category.anchors.some((a) => f.once.has(a))) return null;
  // A family found only as single common words weighs a point less.
  let score = 0;
  for (const family of f.once) {
    const w = weight(category, family);
    score += w >= 2 && !f.strong.has(family) ? w - 1 : w;
  }
  // An anchor seen twice, in different words, adds a point.
  for (const a of category.anchors) if (f.twice.has(a)) score += 1;
  // So does an anchor that makes up most of a short text.
  if (category.anchors.some((a) => f.short.has(a))) score += 1;
  for (const [all, points] of category.bonuses) if (all.every((x) => f.once.has(x))) score += points;
  return score;
}

function level(category, score) {
  const [low, medium, high] = category.thresholds;
  if (score >= high) return "high";
  if (score >= medium) return "medium";
  if (score >= low) return "low";
  return null;
}

const sortedSet = (set) => [...set].sort((a, b) => a - b);

function outcomes(matcher, parts, scored) {
  const rules = matcher.rules;
  // Positions in different parts never overlap: shift them apart. The
  // short-text point goes only to an input that is short as a whole.
  const wholeShort = parts.every((p) => p.short) && parts.filter((p) => p.hits.length > 0).length <= 1;
  const shifted = []; // hit, quoted
  let offset = 0;
  for (const part of parts) {
    for (const [h, inside] of part.hits) shifted.push([{ family: h.family, start: h.start + offset, end: h.end + offset, weak: h.weak }, inside]);
    offset += part.unmasked.text.length + 1;
  }
  const warned = shifted.some(([h]) => rules.families[h.family].role === "warning");
  const all = fired(shifted.map(([h]) => [h, wholeShort]));
  const open = fired(shifted.filter(([, inside]) => !inside).map(([h]) => [h, wholeShort]));
  const out = [];
  const scores = [];
  rules.categories.forEach((category, index) => {
    const openScore = categoryScore(category, open);
    if (openScore !== null) scores.push([index, openScore]);
    const positive = (set) => new Set(sortedSet(set).filter((f) => weight(category, f) > 0));
    const needed = (f) => category.needs.length === 0 || category.needs.some((n) => f.once.has(n));
    const openLevel = openScore === null ? null : level(category, openScore);
    if (openLevel !== null) {
      out.push({
        category: index,
        score: openScore,
        confidence: warned || !needed(open) ? "low" : openLevel,
        held: warned ? "warning_context" : null,
        families: positive(open.once),
        quotedHits: false,
        modelP: null,
      });
    } else {
      const score = categoryScore(category, all);
      if (score !== null && level(category, score) !== null) {
        out.push({
          category: index,
          score,
          confidence: "low",
          held: "quoted",
          families: positive(all.once),
          quotedHits: true,
          modelP: null,
        });
      }
    }
    if (scored) combine(out, scored, index, category.name, openScore, positive(open.once), warned);
  });
  return { outcomes: out, scores };
}

/**
 * Combines the rules' outcome for one category with the model:
 * - the model raises low (or nothing) to medium when both the scam head and
 *   the category head reach their `raise` thresholds and at least one signal
 *   family of the category fired outside quotation marks;
 * - it raises medium to high when both reach their `high` thresholds;
 * - it lowers medium to low when the scam head is below its `demote`
 *   threshold, except on an input of at most eight words;
 * - a quoted finding or a text that warns is left as the rules made it.
 */
function combine(out, scored, index, name, openScore, signals, warned) {
  const model = scored.model;
  const scam = headIndex(model, "scam");
  const head = headIndex(model, name);
  if (scam < 0 || head < 0) return;
  const s = scored.scores[scam];
  const c = scored.scores[head];
  const scamHead = model.heads[scam];
  const catHead = model.heads[head];
  const p = Math.min(probability(catHead, c), probability(scamHead, s));
  const existing = out.find((o) => o.category === index);
  if (warned) {
    if (existing) existing.modelP = p;
    return;
  }
  const raise = s >= scamHead.raise && c >= catHead.raise;
  const high = s >= scamHead.high && c >= catHead.high;
  const demote = s < scamHead.demote && !scored.fewWords;
  if (existing) {
    existing.modelP = p;
    if (existing.held !== null) return;
    if (existing.confidence === "low" && raise) existing.confidence = "medium";
    else if (existing.confidence === "medium" && high) existing.confidence = "high";
    else if (existing.confidence === "medium" && demote && !raise) existing.confidence = "low";
  } else if (raise && signals.size > 0) {
    out.push({
      category: index,
      score: openScore ?? 0,
      confidence: "medium",
      held: null,
      families: signals,
      quotedHits: false,
      modelP: p,
    });
  }
}

function toFinding(matcher, parts, outcome) {
  const rules = matcher.rules;
  const category = rules.categories[outcome.category];
  // The part where this category's terms weigh most holds the span.
  const counted = (part) =>
    part.hits
      .filter(([h, inside]) => outcome.families.has(h.family) && (outcome.quotedHits || !inside))
      .map(([h]) => h)
      .sort((a, b) => a.start - b.start || a.end - b.end);
  const weighOf = (hits) => {
    let sum = 0;
    for (const f of new Set(hits.map((h) => h.family))) sum += weight(category, f);
    return sum;
  };
  let best = null;
  let bestWeight = 0;
  parts.forEach((part) => {
    const w = weighOf(counted(part));
    if (best === null || w > bestWeight) {
      best = part;
      bestWeight = w;
    }
  });
  const value = [];
  for (const part of parts) {
    for (const hit of counted(part)) {
      const text = part.unmasked.text.slice(hit.start, hit.end);
      if (value.length < 8 && !value.includes(text)) value.push(text);
    }
  }
  const reasons = [{ code: `wording_${category.name}`, detail: category.detail }];
  const options = { confidence: outcome.confidence, reasons };
  if (best !== null) {
    const hits = counted(best);
    if (hits.length > 0) {
      let first = hits[0].start;
      let last = hits[0].end;
      for (const h of hits) {
        if (h.start < first) first = h.start;
        if (h.end > last) last = h.end;
      }
      options.span = best.unmasked.originalSpan(first, last);
    }
    if (best.field !== null) options.field = best.field;
  }
  const families = [...outcome.families].sort((a, b) => {
    const wa = weight(category, a);
    const wb = weight(category, b);
    if (wa !== wb) return wb - wa;
    const na = rules.families[a].name;
    const nb = rules.families[b].name;
    return na < nb ? -1 : na > nb ? 1 : 0;
  });
  for (const f of families) reasons.push({ code: `signal_${rules.families[f].name}`, detail: rules.families[f].detail });
  if (outcome.held === "quoted") {
    reasons.push({ code: "quoted", detail: "The wording stands in quotation marks: it is quoted, not used." });
  } else if (outcome.held !== null) {
    reasons.push({ code: "warning_context", detail: "The text warns against scams, so the wording is likely quoted, not used." });
  }
  if (outcome.modelP !== null) {
    reasons.push({
      code: "model_score",
      detail: `The trained model gives this text a ${outcome.modelP.toFixed(2)} probability of being this kind of scam.`,
    });
  }
  return makeFinding("wording", category.name, value.join(", "), options);
}

export function run(parts, options, model) {
  const matcher = bundledMatcher();
  const read_ = parts.map(([field, text]) => read(matcher, field, text));
  const scored = model ? scoreParts(matcher, read_, model) : null;
  const { outcomes: list } = outcomes(matcher, read_, scored);
  const rules = matcher.rules;
  const kept = list.filter(
    (o) => atLeast(o.confidence, options.minConfidence) && (options.categories.length === 0 || options.categories.includes(rules.categories[o.category].name)),
  );
  kept.sort((a, b) => confidenceRank(b.confidence) - confidenceRank(a.confidence) || b.score - a.score || a.category - b.category);
  return kept.map((o) => toFinding(matcher, read_, o));
}

function checkText(text, what = "text") {
  if (typeof text !== "string") throw new TypeError(`${what} must be a string`);
}

/** `findWith`, with the model `getModel()` gives when the options ask for one. */
export function findText(text, options, getModel) {
  checkText(text);
  const o = resolve(options);
  return run([[null, text]], o, o.model ? getModel() : null);
}

/** [field, text] pairs from an array of pairs or a plain object. */
function fieldPairs(fields) {
  let list;
  if (Array.isArray(fields)) list = fields;
  else if (fields !== null && typeof fields === "object") list = Object.entries(fields);
  else throw new TypeError("fields must be an array of [field, text] pairs or an object");
  return list.map((pair) => {
    if (!Array.isArray(pair) || pair.length !== 2) throw new TypeError("fields must be an array of [field, text] pairs or an object");
    checkText(pair[0], "a field name");
    checkText(pair[1], "a field's text");
    return [pair[0], pair[1]];
  });
}

/** `findFields`, with the model `getModel()` gives when the options ask for one. */
export function findFieldsWith(fields, options, getModel) {
  const pairs = fieldPairs(fields);
  const o = resolve(options);
  return run(pairs, o, o.model ? getModel() : null);
}

/**
 * The score of every category whose anchors fire in `text`, highest first, as
 * `{ category, score }`: the sum of the weights of the families that fire,
 * outside quotation marks, plus bonuses. Compare it with the thresholds: 4 for
 * low, 6 for medium, 8 for high.
 */
export function score(text) {
  checkText(text);
  const matcher = bundledMatcher();
  const part = read(matcher, null, text);
  const { scores } = outcomes(matcher, [part], null);
  scores.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  return scores.map(([c, s]) => ({ category: matcher.rules.categories[c].name, score: s }));
}

/**
 * The signal families, as they appear in reason codes `signal_<family>`, with
 * the sentence each reason carries: `{ family, detail }`. Helper, warning and
 * guard families are left out.
 */
export function signals() {
  return bundledMatcher()
    .rules.families.filter((f) => f.role === "signal")
    .map((f) => ({ family: f.name, detail: f.detail }));
}

/** The terms of the bundled lexicon for each language file (`common` holds those shared by every language): `{ language, terms }`. */
export function lexiconSizes() {
  return bundledMatcher().rules.counts.map(([language, terms]) => ({ language, terms }));
}

/** The families found in `text` and the words behind each, for debugging rules: [family, words] pairs. Not part of the stable API. */
export function explain(text) {
  checkText(text);
  const matcher = bundledMatcher();
  const part = read(matcher, null, text);
  return part.hits.map(([h, inside]) => [
    matcher.rules.families[h.family].name,
    `${part.unmasked.text.slice(h.start, h.end)}${inside ? " (quoted)" : ""}`,
  ]);
}

