// Reads and checks the rule files under data/ (the Rust crate's, copied as
// they are): the signal families, the categories that weigh them, and one
// lexicon per language. The same checks as the Rust crate's build script, so a
// mistake in a rule file fails with the file and the term.
//
// scripts/build-data.mjs runs it and writes the rules, compiled, into
// src/rules-data.js: the package never reads the rule files at run time, and
// never unmasks a rule word in a browser.

import { unmask } from "targa-unmask";

import { GAP, MONEY, MULT, NUMBER, PERCENT, PREFIX, REF, WORD, encodeTerm } from "../src/rules.js";
import { UNMASK_OPTIONS } from "../src/matcher.js";
import { isHan, isWhitespace, tokens } from "../src/token.js";
import { get, members, parse, strings } from "./json.mjs";

/** The shortest stem a `stem*` word may have, in characters. */
const MIN_STEM = 4;

const ROLES = ["signal", "helper", "warning", "guard"];

const SLOTS = new Map([
  ["{n}", NUMBER],
  ["{$}", MONEY],
  ["{%}", PERCENT],
  ["{x}", MULT],
]);

/** The form rule words are compared in: unmasked exactly as the text is. */
export const normalizeWord = (word) => unmask(word, UNMASK_OPTIONS);

function checkVersion(doc) {
  if (get(doc, "version") !== 1) throw `"version" must be 1`;
}

function findFile(files, name) {
  const found = files.find(([n]) => n === name);
  if (!found) throw `${name} is missing`;
  return found[1];
}

/** As Rust's `str::split_whitespace`. */
function splitWhitespace(s) {
  const out = [];
  let word = "";
  for (const ch of s) {
    if (isWhitespace(ch.codePointAt(0))) {
      if (word) out.push(word);
      word = "";
    } else {
      word += ch;
    }
  }
  if (word) out.push(word);
  return out;
}

function number(value) {
  return typeof value === "number" && Number.isInteger(value) && Math.abs(value) < 1000 ? value : undefined;
}

const lowerWithUnderscores = (name) => name.length > 0 && /^[a-z_]+$/.test(name);

class Loader {
  constructor() {
    this.families = [];
    this.categories = [];
    this.terms = [];
    this.negations = [];
    this.languages = [];
    this.counts = [];
  }

  family(name) {
    const i = this.families.findIndex((f) => f.name === name);
    return i < 0 ? undefined : i;
  }

  readFamilies(text) {
    const doc = parse(text);
    checkVersion(doc);
    for (const [name, value] of members(get(doc, "families"))) {
      if (!lowerWithUnderscores(name)) throw `"${name}" must be lower case with underscores`;
      const role = get(value, "role");
      if (!ROLES.includes(role)) throw `"${name}" needs a role: signal, helper, warning or guard`;
      const detail = get(value, "detail");
      if (typeof detail !== "string") throw `"${name}" needs a "detail" sentence`;
      this.families.push({ name, role, detail, loose: get(value, "loose") === true });
    }
    if (this.families.length === 0) throw "no families";
  }

  familyList(value, what) {
    if (value === undefined) return [];
    if (!Array.isArray(value)) throw `${what} must be a list of family names`;
    return value.map((item) => {
      if (typeof item !== "string") throw `${what} must hold only strings`;
      const f = this.family(item);
      if (f === undefined) throw `${what}: no family "${item}"`;
      return f;
    });
  }

  readCategories(text) {
    const doc = parse(text);
    checkVersion(doc);
    for (const [name, value] of members(get(doc, "categories"))) {
      if (!lowerWithUnderscores(name)) throw `"${name}" must be lower case with underscores`;
      const detail = get(value, "detail");
      if (typeof detail !== "string") throw `"${name}" needs a "detail" sentence`;
      const anchors = this.familyList(get(value, "anchors"), `"${name}"."anchors"`);
      if (anchors.length === 0) throw `"${name}" needs at least one anchor`;
      const weights = [];
      for (const [family, weight] of members(get(value, "weights"))) {
        const f = this.family(family);
        if (f === undefined) throw `"${name}"."weights": no family "${family}"`;
        const w = number(weight);
        if (w === undefined) throw `"${name}"."weights"."${family}" must be a whole number`;
        const role = this.families[f].role;
        if (role === "helper" || role === "warning") throw `"${name}": "${family}" is a ${role} and has no weight`;
        if ((role === "guard") !== w < 0) throw `"${name}"."weights"."${family}": guards weigh below zero, signals above`;
        weights.push([f, w]);
      }
      for (const a of anchors) {
        if (!weights.some(([f, w]) => f === a && w > 0)) throw `"${name}": the anchor "${this.families[a].name}" needs a weight`;
      }
      const needs = this.familyList(get(value, "needs"), `"${name}"."needs"`);
      const bonuses = [];
      const listed = get(value, "bonuses");
      if (Array.isArray(listed)) {
        for (const item of listed) {
          const all = this.familyList(get(item, "all"), `"${name}"."bonuses"`);
          const points = number(get(item, "points"));
          if (points === undefined) throw `"${name}"."bonuses" needs "points"`;
          if (all.length < 2) throw `"${name}"."bonuses": a bonus needs two families or more`;
          bonuses.push([all, points]);
        }
      }
      const thresholds = ["low", "medium", "high"].map((level) => {
        const t = number(get(get(value, "thresholds"), level));
        if (t === undefined) throw `"${name}"."thresholds"."${level}" is missing`;
        return t;
      });
      if (!(0 < thresholds[0] && thresholds[0] <= thresholds[1] && thresholds[1] <= thresholds[2])) {
        throw `"${name}": thresholds must rise: 0 < low <= medium <= high`;
      }
      this.categories.push({ name, detail, anchors, weights, bonuses, needs, thresholds });
    }
    if (this.categories.length === 0) throw "no categories";
  }

  language(file, text, normalize) {
    const doc = parse(text);
    checkVersion(doc);
    const language = get(doc, "language");
    if (typeof language !== "string") throw `"language" is missing`;
    if (`lexicon/${language}.json` !== file) throw `"language" is "${language}" but the file is ${file}`;
    this.languages.push(language);
    for (const word of strings(doc, "negations")) {
      const found = tokens(normalize(word));
      if (found.length !== 1 || found[0].number) throw `negation "${word}" must be one word`;
      this.negations.push(found[0].text);
    }
    let count = 0;
    for (const [name, list] of members(get(doc, "terms"))) {
      const family = this.family(name);
      if (family === undefined) throw `"terms"."${name}" is not in families.json`;
      if (!Array.isArray(list)) throw `"terms"."${name}" must be a list of terms`;
      for (const term of list) {
        if (typeof term !== "string") throw `"terms"."${name}" must hold only strings`;
        let pieces;
        try {
          pieces = this.pattern(term, normalize);
        } catch (e) {
          throw `"${name}" term "${term}": ${e}`;
        }
        this.terms.push({ pieces, family, composite: pieces.some((p) => p.type === REF) });
        count += 1;
      }
    }
    this.counts.push([language, count]);
  }

  /** Reads one term: words separated by spaces, `stem*`, `{n}`, `{$}`, `{%}`, `{x}`, `~` and `<family>`. */
  pattern(term, normalize) {
    const pieces = [];
    for (const whole of splitWhitespace(term)) {
      if (whole === "~") {
        pieces.push({ type: GAP });
        continue;
      }
      if (whole.startsWith("<") && whole.endsWith(">") && whole.length >= 2) {
        const name = whole.slice(1, -1);
        const f = this.family(name);
        if (f === undefined) throw `no family <${name}>`;
        pieces.push({ type: REF, family: f });
        continue;
      }
      const prefix = whole.endsWith("*");
      const word = prefix ? whole.slice(0, -1) : whole;
      let rest = word;
      const parts = [];
      for (let open = rest.indexOf("{"); open >= 0; open = rest.indexOf("{")) {
        const slot = SLOTS.get(rest.slice(open, open + 3));
        if (slot === undefined) throw `"${rest}" holds an unknown {...}`;
        parts.push([rest.slice(0, open), slot]);
        rest = rest.slice(open + 3);
      }
      parts.push([rest, null]);
      const last = parts.length - 1;
      parts.forEach(([text, slot], i) => {
        if (/[{}*~<>]/.test(text)) throw `"${text}" holds a stray mark`;
        const found = tokens(normalize(text));
        found.forEach((token, j) => {
          if (token.number) throw "write numbers as {n}";
          if (prefix && i === last && j + 1 === found.length) {
            if ([...token.text].length < MIN_STEM || hasHanChar(token.text)) {
              throw `the stem "${token.text}" is shorter than ${MIN_STEM} letters`;
            }
            pieces.push({ type: PREFIX, text: token.text });
          } else {
            pieces.push({ type: WORD, text: token.text });
          }
        });
        if (prefix && i === last && found.length === 0) throw "a * must follow a word";
        if (slot !== null) pieces.push({ type: slot });
      });
    }
    if (pieces.length === 0) throw "the term is empty";
    if (pieces[0].type === GAP || pieces[pieces.length - 1].type === GAP) throw "a term cannot start or end with ~";
    for (let i = 1; i < pieces.length; i++) {
      if (pieces[i].type === GAP && pieces[i - 1].type === GAP) throw "two ~ in a row";
    }
    if (pieces.length === 1 && pieces[0].type === WORD && hasHanChar(pieces[0].text)) {
      throw "a Chinese term needs two characters or more";
    }
    return pieces;
  }
}

const hasHanChar = (s) => [...s].some((ch) => isHan(ch.codePointAt(0)));

/**
 * Reads `files` ([name relative to data/, contents]) into rules:
 * `{ families, categories, terms, negations, languages, counts }`. Throws an
 * Error naming the file and the term on any mistake.
 */
export function loadRules(files, normalize = normalizeWord) {
  const rules = new Loader();
  const step = (file, fn) => {
    try {
      fn();
    } catch (e) {
      throw new Error(`${file}: ${e instanceof Error ? e.message : e}`);
    }
  };
  step("families.json", () => rules.readFamilies(findFile(files, "families.json")));
  step("categories.json", () => rules.readCategories(findFile(files, "categories.json")));
  const lexicons = files.filter(([n]) => n.startsWith("lexicon/")).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [file, text] of lexicons) step(file, () => rules.language(file, text, normalize));
  if (rules.languages.length === 0) throw new Error("no lexicon files");
  // A family that <...> refers to must hold only plain terms, so that matching
  // takes two passes and never recurses.
  const composite = new Set(rules.terms.filter((t) => t.composite).map((t) => t.family));
  for (const term of rules.terms) {
    for (const piece of term.pieces) {
      if (piece.type === REF && composite.has(piece.family)) {
        throw new Error(
          `a term of "${rules.families[term.family].name}" refers to <${rules.families[piece.family].name}>, which itself has terms with <...>`,
        );
      }
    }
  }
  // The same term twice in a family (accented and plain spellings fold
  // together) is kept once.
  const seen = new Set();
  rules.terms = rules.terms.filter((t) => {
    const key = `${t.family}\t${encodeTerm(t.pieces)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  rules.negations = [...new Set(rules.negations)].sort();
  const { families, categories, terms, negations, languages, counts } = rules;
  return { families, categories, terms, negations, languages, counts };
}
