// The rules, compiled: the signal families, the categories that weigh them and
// the terms of every language, as scripts/build-data.mjs wrote them from the
// rule files under data/ into src/rules-data.js. Internal: not part of the
// public API.

import data from "./rules-data.js";

// The kinds of piece a term is made of.
/** This exact word. */
export const WORD = 0;
/** A word that starts with this stem (written `stem*`). */
export const PREFIX = 1;
/** Any number (`{n}`). */
export const NUMBER = 2;
/** A number marked as money (`{$}`). */
export const MONEY = 3;
/** A percentage (`{%}`). */
export const PERCENT = 4;
/** A multiplier such as "x10" (`{x}`). */
export const MULT = 5;
/** Up to GAP_WORDS words of any kind (`~`). */
export const GAP = 6;
/** Any term of a family (`<family>`). */
export const REF = 7;

/** The most words a `~` skips. */
export const GAP_WORDS = 3;

const SLOTS = { [NUMBER]: "{n}", [MONEY]: "{$}", [PERCENT]: "{%}", [MULT]: "{x}", [GAP]: "~" };
const FROM_SLOT = new Map([
  ["{n}", NUMBER],
  ["{$}", MONEY],
  ["{%}", PERCENT],
  ["{x}", MULT],
  ["~", GAP],
]);

/**
 * A term as one line: its pieces separated by spaces, a stem with a trailing
 * "*", a family reference as "<index>". Words are runs of letters (or one
 * Chinese character or emoji), so they never hold a space or start with
 * "{", "~" or "<".
 */
export function encodeTerm(pieces) {
  return pieces
    .map((p) => (p.type === WORD ? p.text : p.type === PREFIX ? `${p.text}*` : p.type === REF ? `<${p.family}>` : SLOTS[p.type]))
    .join(" ");
}

function decodePiece(s) {
  const slot = FROM_SLOT.get(s);
  if (slot !== undefined) return { type: slot };
  if (s.startsWith("<")) return { type: REF, family: Number(s.slice(1, -1)) };
  if (s.endsWith("*")) return { type: PREFIX, text: s.slice(0, -1) };
  return { type: WORD, text: s };
}

/** Rules in the compact form src/rules-data.js holds. */
export function compile(rules) {
  return {
    families: rules.families.map((f) => [f.name, f.role, f.detail, f.loose ? 1 : 0]),
    categories: rules.categories,
    terms: rules.terms.map((t) => `${t.family} ${encodeTerm(t.pieces)}`).join("\n"),
    negations: rules.negations,
    languages: rules.languages,
    counts: rules.counts,
  };
}

/** Rules from their compact form. */
export function decode(compact) {
  const terms = compact.terms.split("\n").map((line) => {
    const space = line.indexOf(" ");
    const pieces = line
      .slice(space + 1)
      .split(" ")
      .map(decodePiece);
    return { pieces, family: Number(line.slice(0, space)), composite: pieces.some((p) => p.type === REF) };
  });
  return {
    families: compact.families.map(([name, role, detail, loose]) => ({ name, role, detail, loose: loose === 1 })),
    categories: compact.categories,
    terms,
    negations: compact.negations,
    languages: compact.languages,
    counts: compact.counts,
  };
}

let bundled;

/** The bundled rules, decoded once. */
export function bundledRules() {
  if (!bundled) bundled = decode(data);
  return bundled;
}

/** The weight of a family in a category: 0 when it has none. */
export function weight(category, family) {
  for (const [f, w] of category.weights) if (f === family) return w;
  return 0;
}
