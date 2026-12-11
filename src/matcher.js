// Finds the terms of the lexicon in unmasked text.
//
// Terms are indexed by the first three letters of their first word (or by the
// kind of number, or the family, they start with), so each word of the text is
// compared with the few terms that can start there, and each comparison reads
// a bounded number of words: a gap skips at most three words and a `<family>`
// reads one term of a family whose terms hold no `<...>`. Matching takes two
// passes (plain terms, then terms that refer to families) and the time grows
// in step with the length of the text. Nothing backtracks beyond a gap. No
// regular expressions. Internal: not part of the public API.

import { THOROUGH } from "targa-unmask";

import { GAP, GAP_WORDS, MONEY, MULT, NUMBER, PERCENT, PREFIX, REF, WORD, bundledRules } from "./rules.js";
import { isAlphanumeric, isHan, isWhitespace } from "./token.js";

/** The form rule words and text are compared in. */
export const UNMASK_OPTIONS = THOROUGH;

/** How many words before a term are searched for a negation. */
const NEGATION_REACH = 3;

/** How far back, in words, a word like "never" is looked for. */
const SENTENCE_REACH = 24;

/** Words that deny the rest of their sentence. */
const NEVER = new Set(["never", "nunca", "jamás", "jamas", "jamais", "никогда", "nem", "ni", "ни", "nor", "neither", "nada"]);

/** Is the word at `i` a negation of the whole sentence: one of NEVER, or 从不, 绝不, 决不, 不会, 不要, 不收? */
function strongNegation(tokens, i) {
  const text = tokens[i].text;
  if (NEVER.has(text)) return true;
  const next = i + 1 < tokens.length ? tokens[i + 1].text : null;
  return ((text === "从" || text === "绝" || text === "决") && next === "不") || (text === "不" && (next === "会" || next === "要" || next === "收"));
}

/** The first three characters of `s`. */
function first3(s) {
  let out = "";
  let n = 0;
  for (const ch of s) {
    if (n === 3) break;
    out += ch;
    n += 1;
  }
  return out;
}

function keyOf(piece) {
  switch (piece.type) {
    case WORD:
    case PREFIX:
      return first3(piece.text);
    case NUMBER:
      return "#n";
    case MONEY:
      return "#$";
    case PERCENT:
      return "#%";
    case MULT:
      return "#x";
    case GAP:
      return "#~";
    default:
      return `@${piece.family}`;
  }
}

function keysOfToken(token) {
  if (!token.number) return [first3(token.text)];
  const keys = ["#n"];
  if (token.money) keys.push("#$");
  if (token.percent) keys.push("#%");
  if (token.mult) keys.push("#x");
  return keys;
}

function fits(piece, token) {
  switch (piece.type) {
    case WORD:
      return !token.number && token.text === piece.text;
    case PREFIX:
      return !token.number && token.text.startsWith(piece.text);
    case NUMBER:
      return token.number;
    case MONEY:
      return token.number && token.money;
    case PERCENT:
      return token.number && token.percent;
    case MULT:
      return token.number && token.mult;
    default:
      return false;
  }
}

/** Compares two strings by code point, as Rust compares strings (UTF-8 byte order). */
function byCodePoint(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a.charCodeAt(i);
    const y = b.charCodeAt(i);
    if (x === y) continue;
    // A surrogate (an astral character) sorts after every other BMP unit.
    const sx = x >= 0xd800 && x <= 0xdfff;
    const sy = y >= 0xd800 && y <= 0xdfff;
    if (sx !== sy) return sx ? 1 : -1;
    return x - y;
  }
  return a.length - b.length;
}

// Where the term ends if it matches at `at`: the shortest match. A term stays
// inside one sentence, and a gap never skips a negation. `table` holds the
// plain hits of the first pass, by first token: [family, end] pairs.
function matchAt(pieces, p, tokens, negations, table, at, start) {
  if (p === pieces.length) return at;
  const piece = pieces[p];
  if (piece.type === GAP) {
    for (let skip = 0; skip <= GAP_WORDS; skip++) {
      if (at + skip > tokens.length) break;
      if (skip > 0) {
        const t = tokens[at + skip - 1];
        if (t.afterBreak || negations.has(t.text)) break;
      }
      const end = matchAt(pieces, p + 1, tokens, negations, table, at + skip, start);
      if (end !== null) return end;
    }
    return null;
  }
  if (at >= tokens.length) return null;
  const token = tokens[at];
  if (piece.type === REF) {
    if (at > start && token.afterBreak) return null;
    const ends = [];
    for (const [f, end] of table[at]) if (f === piece.family && !ends.includes(end)) ends.push(end);
    ends.sort((a, b) => a - b);
    for (const end of ends) {
      const found = matchAt(pieces, p + 1, tokens, negations, table, end, start);
      if (found !== null) return found;
    }
    return null;
  }
  if ((at > start && token.afterBreak) || !fits(piece, token)) return null;
  return matchAt(pieces, p + 1, tokens, negations, table, at + 1, start);
}

/** The rules, indexed. */
export class Matcher {
  constructor(rules) {
    this.rules = rules;
    /** Plain terms by key. */
    this.plain = new Map();
    /** Terms that refer to families, by key. */
    this.composite = new Map();
    rules.terms.forEach((term, i) => {
      const index = term.composite ? this.composite : this.plain;
      const key = keyOf(term.pieces[0]);
      let list = index.get(key);
      if (!list) index.set(key, (list = []));
      list.push(i);
    });
    this.negations = new Set(rules.negations);
    const family = (name) => {
      const i = rules.families.findIndex((f) => f.name === name);
      return i < 0 ? null : i;
    };
    this.link = family("link");
    this.currency = family("currency");
    /** The family a denied warning becomes ("this is not a scam"). */
    this.reassurance = family("reassurance");
  }

  /**
   * Is the word at `at` denied by a negation just before it, in the same
   * clause? A plain negation reaches three words back. A word like "never"
   * denies the rest of its sentence.
   */
  negated(tokens, at) {
    let i = at;
    let steps = 0;
    let inClause = true;
    while (i > 0 && !tokens[i].afterBreak) {
      if (tokens[i].afterPause) inClause = false;
      i -= 1;
      steps += 1;
      if (inClause && steps <= NEGATION_REACH && this.negations.has(tokens[i].text)) return true;
      if (strongNegation(tokens, i)) return true;
      if (steps > SENTENCE_REACH) break;
    }
    return false;
  }

  /** Is the warning word at `at` denied right before it: "not a scam", "no es estafa", "不是骗局"? */
  deniedWarning(tokens, at) {
    for (let back = 1; back <= 2; back++) {
      if (at >= back && !tokens[at + 1 - back].afterPause && this.negations.has(tokens[at - back].text)) return true;
    }
    return false;
  }

  /** The plain terms that start at each token: [family, end] pairs. */
  firstPass(tokens, only) {
    const empty = [];
    const table = tokens.map(() => []);
    for (let at = 0; at < tokens.length; at++) {
      for (const key of keysOfToken(tokens[at])) {
        const candidates = this.plain.get(key);
        if (!candidates) continue;
        for (const i of candidates) {
          const term = this.rules.terms[i];
          if (only !== null && only !== term.family) continue;
          const end = matchAt(term.pieces, 0, tokens, this.negations, empty, at, at);
          if (end !== null && !table[at].some(([f, e]) => f === term.family && e === end)) table[at].push([term.family, end]);
        }
      }
    }
    return table;
  }

  /**
   * Every term in `tokens` that counts, as `{ family, start, end, weak }`
   * string-index ranges of the text the tokens come from. Marks numbers next
   * to a currency word as money first.
   */
  hits(tokens) {
    if (this.currency !== null) {
      const table = this.firstPass(tokens, this.currency);
      table.forEach((found, at) => {
        for (const [, end] of found) {
          if (at > 0 && tokens[at - 1].number && !tokens[at].afterPause) tokens[at - 1].money = true;
          if (end < tokens.length && tokens[end].number && !tokens[end].afterPause) tokens[end].money = true;
        }
      });
    }
    const table = this.firstPass(tokens, null);
    const found = []; // family, first, end
    table.forEach((list, at) => {
      for (const [family, end] of list) found.push([family, at, end]);
    });
    for (let at = 0; at < tokens.length; at++) {
      const keys = keysOfToken(tokens[at]);
      for (const [f] of table[at]) keys.push(`@${f}`);
      keys.sort(byCodePoint);
      for (let k = 0; k < keys.length; k++) {
        if (k > 0 && keys[k] === keys[k - 1]) continue;
        const candidates = this.composite.get(keys[k]);
        if (!candidates) continue;
        for (const i of candidates) {
          const term = this.rules.terms[i];
          const end = matchAt(term.pieces, 0, tokens, this.negations, table, at, at);
          if (end !== null) found.push([term.family, at, end]);
        }
      }
    }
    const negated = new Map();
    const hits = [];
    const kept = new Set();
    const families = this.rules.families;
    for (let [family, first, end] of found) {
      const role = families[family].role;
      if (role === "helper") continue;
      if (role === "signal") {
        let denied = negated.get(first);
        if (denied === undefined) {
          denied = this.negated(tokens, first);
          negated.set(first, denied);
        }
        if (denied) continue;
      } else if (role === "warning" && this.deniedWarning(tokens, first)) {
        // "Not a scam, I promise" is not a warning but a reassurance, which scams use.
        if (this.reassurance === null) continue;
        family = this.reassurance;
      }
      let single = end - first === 1;
      if (!single && end - first <= 2) {
        single = true;
        for (let t = first; t < end; t++) if (!isOneHan(tokens[t].text)) single = false;
      }
      const hit = { family, start: tokens[first].start, end: tokens[end - 1].end, weak: single && families[family].loose };
      const key = `${family} ${hit.start} ${hit.end} ${hit.weak ? 1 : 0}`;
      if (!kept.has(key)) {
        kept.add(key);
        hits.push(hit);
      }
    }
    return hits;
  }
}

/** One Chinese or Japanese character and nothing else. */
function isOneHan(text) {
  const cp = text.codePointAt(0);
  return cp !== undefined && text.length === (cp > 0xffff ? 2 : 1) && isHan(cp);
}

let matcher;

/** The bundled rules, indexed once. */
export function bundledMatcher() {
  if (!matcher) matcher = new Matcher(bundledRules());
  return matcher;
}

/** Domain endings that make "word.ending" a web address. */
const TLDS = new Set(
  (
    "com net org io co me ly cc xyz top info biz site online app link click live shop store vip club pro cn ru su uk us br es pt de fr " +
    "tk ml ga cf gq icu buzz cyou rest work win bid loan page dev gl gd to ws in id ph vn mx ar cl pe ua kz by eu tv fm ai gg " +
    "sh so network finance exchange money cash support help services example test invalid tech space website world today news best life fun plus"
  ).split(" "),
);

const isAsciiWhitespace = (b) => b === 0x20 || b === 0x09 || b === 0x0a || b === 0x0c || b === 0x0d;
const isHost = (b) => (b >= 0x30 && b <= 0x39) || (b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a) || b === 0x2d || b === 0x5f;
const isRest = (b) => !(isAsciiWhitespace(b) || b >= 0x80 || b === 0x22 || b === 0x27 || b === 0x3c || b === 0x3e);

/** True when the word that starts at `i` follows an "@" in the same run of characters (an email's domain). */
function atSignBefore(text, i) {
  for (let k = i - 1; k >= 0; k--) {
    const b = text.charCodeAt(k);
    if (isAsciiWhitespace(b)) return false;
    if (b === 0x40) return true;
  }
  return false;
}

/**
 * The web addresses in unmasked text: "http://", "https://", "www." and
 * "name.ending" with a known ending, as string-index ranges. Every character
 * outside ASCII stops an address, so string indices step as the Rust crate's
 * bytes do. Linear.
 */
export function links(text) {
  const n = text.length;
  const out = [];
  let i = 0;
  while (i < n) {
    const b = text.charCodeAt(i);
    const startsWord = i === 0 || (!isHost(text.charCodeAt(i - 1)) && text.charCodeAt(i - 1) !== 0x2e);
    if (startsWord && isHost(b)) {
      // A run of labels separated by dots.
      let end = i;
      let lastDot = -1;
      while (end < n && (isHost(text.charCodeAt(end)) || (text.charCodeAt(end) === 0x2e && end + 1 < n && isHost(text.charCodeAt(end + 1))))) {
        if (text.charCodeAt(end) === 0x2e) lastDot = end;
        end += 1;
      }
      const word = text.slice(i, end);
      const scheme = text.startsWith("http://", i) || text.startsWith("https://", i);
      const dotted = (lastDot >= 0 && lastDot > i + 1 && TLDS.has(text.slice(lastDot + 1, end))) || word.startsWith("www.");
      // An email address or a member access in code is not a link.
      const email = (i > 0 && text.charCodeAt(i - 1) === 0x40) || text.charCodeAt(end) === 0x40;
      const call = text.charCodeAt(end) === 0x28;
      if ((scheme || dotted) && !(email || call) && !(dotted && !scheme && atSignBefore(text, i))) {
        let stop = end;
        while (stop < n && isRest(text.charCodeAt(stop))) stop += 1;
        // Leave trailing punctuation out.
        while (stop > end && ".,)!?:;".includes(text[stop - 1])) stop -= 1;
        out.push([i, stop]);
        i = Math.max(stop, i + 1);
        continue;
      }
      i = Math.max(end, i + 1);
    } else {
      i += 1;
    }
  }
  return out;
}

const QUOTE_PAIRS = new Map([
  [0x201c, 0x201d],
  [0x201e, 0x201c],
  [0xab, 0xbb],
  [0x300c, 0x300d],
  [0x300e, 0x300f],
  [0x2018, 0x2019],
]);

/** The longest quotation, in UTF-8 bytes. */
const MAX_QUOTE = 300;

const isSymmetric = (c) => c === 0x22 || c === 0x27 || c === 0x2019;

/**
 * The string-index ranges of `text` that stand between quotation marks: “…”,
 * «…», „…“, 「…」, 『…』, ‘…’, and "…" or '…' when the mark opens and closes a
 * stretch of words (not an apostrophe inside a word). At most 300 bytes each;
 * an unclosed quote quotes nothing.
 */
export function quoted(text) {
  const out = [];
  let open = null; // { from, fromByte, close }
  let prev = -1;
  let byte = 0;
  const n = text.length;
  let i = 0;
  while (i < n) {
    const c = text.codePointAt(i);
    const w = c > 0xffff ? 2 : 1;
    const next = i + w < n ? text.codePointAt(i + w) : -1;
    if (open !== null) {
      const symmetricClose = isSymmetric(c) && !(prev >= 0 && isWhitespace(prev)) && !(next >= 0 && isAlphanumeric(next));
      if (c === open.close && (!isSymmetric(c) || symmetricClose)) {
        out.push([open.from, i]);
        open = null;
      } else if (byte - open.fromByte > MAX_QUOTE) {
        open = null;
      }
    }
    if (open === null) {
      let close = QUOTE_PAIRS.get(c);
      if (close === undefined && (c === 0x22 || c === 0x27) && !(prev >= 0 && isAlphanumeric(prev)) && next >= 0 && !isWhitespace(next)) {
        close = c;
      }
      if (close !== undefined) open = { from: i + w, fromByte: byte + utf8(c), close };
    }
    prev = c;
    byte += utf8(c);
    i += w;
  }
  return out;
}

const utf8 = (cp) => (cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4);
