// A small, strict JSON reader for the rule files under data/, the same one
// the Rust crate uses: duplicate keys, trailing commas and deep nesting are
// errors, and an error names the line. Objects keep their members in order
// as [key, value] pairs. Not part of the public API.

/** An object, with its members in the order written. */
export class Obj {
  constructor(members) {
    this.members = members;
  }
}

/** The member of an object, when `doc` is an object that has it. */
export function get(doc, key) {
  if (!(doc instanceof Obj)) return undefined;
  for (const [k, v] of doc.members) if (k === key) return v;
  return undefined;
}

/** The items of an array; none for anything else. */
export function items(doc) {
  return Array.isArray(doc) ? doc : [];
}

/** The members of an object; none for anything else. */
export function members(doc) {
  return doc instanceof Obj ? doc.members : [];
}

/** The strings of the array under `key`; an absent key is an empty list. Throws a message string. */
export function strings(doc, key) {
  const value = get(doc, key);
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw `"${key}" must be a list of strings`;
  for (const item of value) if (typeof item !== "string") throw `"${key}" must hold only strings`;
  return value;
}

/** The string-to-string pairs of the object under `key`; an absent key is an empty list. */
export function pairs(doc, key) {
  const value = get(doc, key);
  if (value === undefined) return [];
  if (!(value instanceof Obj)) throw `"${key}" must be an object of strings`;
  for (const [k, v] of value.members) if (typeof v !== "string") throw `"${key}"."${k}" must be a string`;
  return value.members;
}

/** Reads one JSON document; throws a message string on any error. */
export function parse(text) {
  const r = new Reader(text);
  const value = r.value();
  r.space();
  if (r.at !== text.length) throw r.fail("text after the end of the document");
  return value;
}

const HEX = /^[0-9a-fA-F]{4}$/;

class Reader {
  constructor(text) {
    this.text = text;
    this.at = 0;
    this.depth = 0;
  }

  fail(what) {
    let line = 1;
    const end = Math.min(this.at, this.text.length);
    for (let i = 0; i < end; i++) if (this.text.charCodeAt(i) === 10) line++;
    return `line ${line}: ${what}`;
  }

  space() {
    for (;;) {
      const c = this.text[this.at];
      if (c === " " || c === "\n" || c === "\r" || c === "\t") this.at++;
      else return;
    }
  }

  eat(c) {
    if (this.text[this.at] === c) {
      this.at++;
      return true;
    }
    return false;
  }

  word(word, value) {
    if (this.text.startsWith(word, this.at)) {
      this.at += word.length;
      return value;
    }
    throw this.fail("unknown word");
  }

  value() {
    this.space();
    this.depth++;
    if (this.depth > 32) throw this.fail("nested too deeply");
    const c = this.text[this.at];
    let value;
    if (c === "{") value = this.object();
    else if (c === "[") value = this.array();
    else if (c === '"') value = this.string();
    else if (c === "t") value = this.word("true", true);
    else if (c === "f") value = this.word("false", false);
    else if (c === "n") value = this.word("null", null);
    else if (c === "-" || (c >= "0" && c <= "9")) value = this.number();
    else throw this.fail("expected a value");
    this.depth--;
    return value;
  }

  object() {
    this.at++;
    const list = [];
    this.space();
    if (this.eat("}")) return new Obj(list);
    for (;;) {
      this.space();
      if (this.text[this.at] !== '"') throw this.fail("expected a key in quotes");
      const key = this.string();
      if (list.some(([k]) => k === key)) throw this.fail(`the key "${key}" appears twice`);
      this.space();
      if (!this.eat(":")) throw this.fail("expected ':' after a key");
      const value = this.value();
      list.push([key, value]);
      this.space();
      if (this.eat(",")) continue;
      if (this.eat("}")) return new Obj(list);
      throw this.fail("expected ',' or '}'");
    }
  }

  array() {
    this.at++;
    const list = [];
    this.space();
    if (this.eat("]")) return list;
    for (;;) {
      list.push(this.value());
      this.space();
      if (this.eat(",")) continue;
      if (this.eat("]")) return list;
      throw this.fail("expected ',' or ']'");
    }
  }

  number() {
    const start = this.at;
    while (this.at < this.text.length && "-+.eE0123456789".includes(this.text[this.at])) this.at++;
    const s = this.text.slice(start, this.at);
    // Rust's f64 parser: an optional sign, digits with an optional point, an
    // optional exponent. Number() alone would also take "" and "0x".
    if (!/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s)) throw this.fail("not a number");
    return Number(s);
  }

  hex4() {
    const digits = this.text.slice(this.at, this.at + 4);
    if (digits.length < 4) throw this.fail("short \\u escape");
    if (!HEX.test(digits)) throw this.fail("bad \\u escape");
    this.at += 4;
    return parseInt(digits, 16);
  }

  string() {
    this.at++;
    let out = "";
    for (;;) {
      const start = this.at;
      for (;;) {
        const c = this.text.charCodeAt(this.at);
        if (Number.isNaN(c) || c === 0x22 || c === 0x5c || c < 0x20) break;
        this.at++;
      }
      out += this.text.slice(start, this.at);
      const c = this.text[this.at];
      if (c === '"') {
        this.at++;
        return out;
      }
      if (c === "\\") {
        this.at++;
        const escape = this.text[this.at];
        if (escape === undefined) throw this.fail("unfinished escape");
        this.at++;
        const simple = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };
        if (Object.prototype.hasOwnProperty.call(simple, escape)) {
          out += simple[escape];
        } else if (escape === "u") {
          let unit = this.hex4();
          if (unit >= 0xd800 && unit < 0xdc00 && this.text.startsWith("\\u", this.at)) {
            this.at += 2;
            const low = this.hex4();
            if (low >= 0xdc00 && low < 0xe000) unit = 0x10000 + ((unit - 0xd800) << 10) + (low - 0xdc00);
            else throw this.fail("bad surrogate pair");
          }
          if (unit >= 0xd800 && unit < 0xe000) throw this.fail("bad \\u escape");
          out += String.fromCodePoint(unit);
        } else {
          throw this.fail("unknown escape");
        }
      } else if (c === undefined) {
        throw this.fail("unfinished string");
      } else {
        throw this.fail("control character in a string");
      }
    }
  }
}
