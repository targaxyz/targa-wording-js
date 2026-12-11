// The trained scorer: a linear model over hashed features, with int8 weights,
// one head for "scam" and one per category.
//
// Everything up to the head scores is integer arithmetic, so this port gets
// the Rust crate's scores bit for bit (data/MODEL.md has the exact steps):
//
// 1. Words, as the rules read them, with ASCII digits turned into "0"; at most
//    MAX_WORDS over all fields in order.
// 2. Features, each hashed with FNV-1a 32 over a tag byte and then UTF-8
//    bytes: 1 every run of 1 to 4 characters of " " + words joined by " " +
//    " "; 2 every word; 3 every two neighbouring words joined by a space; 4
//    every rule family found outside quotation marks; 5 every one inside.
// 3. Bucket: ((h >> bits) ^ h) & (2^bits - 1). Each distinct bucket counts once.
// 4. Head score: bias + the int8 weights of the active buckets.
//
// The bundled model is read in bundled-model.js, so that the rules-only entry
// point never loads it. Internal: not part of the public API.

/** FNV-1a offset basis: the documented seed of every hash. */
export const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** Words read per input, over all fields. */
export const MAX_WORDS = 1024;

/** Longest character n-gram. */
const MAX_GRAM = 4;

const MAGIC = "TWM1";

/** Feeds one byte to an FNV-1a hash. */
const feed = (h, b) => Math.imul(h ^ b, FNV_PRIME) >>> 0;

/** Feeds the UTF-8 bytes of one code point. A lone surrogate is fed as U+FFFD, as TextEncoder writes it. */
function feedCode(h, cp) {
  if (cp < 0x80) return feed(h, cp);
  if (cp < 0x800) return feed(feed(h, 0xc0 | (cp >> 6)), 0x80 | (cp & 0x3f));
  if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
  if (cp < 0x10000) return feed(feed(feed(h, 0xe0 | (cp >> 12)), 0x80 | ((cp >> 6) & 0x3f)), 0x80 | (cp & 0x3f));
  return feed(feed(feed(feed(h, 0xf0 | (cp >> 18)), 0x80 | ((cp >> 12) & 0x3f)), 0x80 | ((cp >> 6) & 0x3f)), 0x80 | (cp & 0x3f));
}

/** Feeds the UTF-8 bytes of a string. */
function feedString(h, s) {
  for (let i = 0; i < s.length; i++) {
    let cp = s.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < s.length) {
      const low = s.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        cp = ((cp - 0xd800) << 10) + (low - 0xdc00) + 0x10000;
        i += 1;
      }
    }
    h = feedCode(h, cp);
  }
  return h;
}

/** FNV-1a 32 of a whole byte string, with no tag: the model checksum. */
export function checksum(bytes) {
  let h = FNV_OFFSET;
  for (let i = 0; i < bytes.length; i++) h = feed(h, bytes[i]);
  return h;
}

/** A word as the model reads it: ASCII digits become "0". */
export function modelWord(word) {
  let out = "";
  let from = 0;
  for (let i = 0; i < word.length; i++) {
    const c = word.charCodeAt(i);
    if (c >= 0x31 && c <= 0x39) {
      out += `${word.slice(from, i)}0`;
      from = i + 1;
    }
  }
  return from === 0 ? word : out + word.slice(from);
}

/**
 * The active buckets of an input: its words (already in model form) and the
 * rule families found, as [name, quoted] pairs. Sorted, each once.
 */
export function features(words, families, bits) {
  const mask = (1 << bits) - 1;
  const bucket = (h) => ((h >>> bits) ^ h) & mask;
  const out = [];
  // Character n-grams over " w1 w2 ... ".
  const chars = [0x20];
  for (const word of words) {
    for (const ch of word) chars.push(ch.codePointAt(0));
    chars.push(0x20);
  }
  const start1 = feed(FNV_OFFSET, 1);
  for (let start = 0; start < chars.length; start++) {
    let h = start1;
    for (let n = 1; n <= MAX_GRAM && start + n - 1 < chars.length; n++) {
      h = feedCode(h, chars[start + n - 1]);
      out.push(bucket(h));
    }
  }
  const start2 = feed(FNV_OFFSET, 2);
  const start3 = feed(FNV_OFFSET, 3);
  for (let i = 0; i < words.length; i++) {
    out.push(bucket(feedString(start2, words[i])));
    if (i + 1 < words.length) out.push(bucket(feedString(feed(feedString(start3, words[i]), 0x20), words[i + 1])));
  }
  for (const [family, inside] of families) out.push(bucket(feedString(feed(FNV_OFFSET, inside ? 5 : 4), family)));
  out.sort((a, b) => a - b);
  let k = 0;
  for (let i = 0; i < out.length; i++) if (i === 0 || out[i] !== out[i - 1]) out[k++] = out[i];
  out.length = k;
  return out;
}

/** Reads a model file (layout in data/MODEL.md), checking its magic, version, sizes and checksum. Throws on any mistake. */
export function parseModel(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError("a model file is a Uint8Array");
  if (bytes.length < 8) throw new Error("model file too short");
  const bodyLength = bytes.length - 4;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (checksum(bytes.subarray(0, bodyLength)) !== view.getUint32(bodyLength, true)) throw new Error("model checksum does not match");
  let at = 0;
  const take = (n) => {
    if (at + n > bodyLength) throw new Error("model file too short");
    at += n;
    return at - n;
  };
  const u8 = () => bytes[take(1)];
  const i32 = () => view.getInt32(take(4), true);
  const magic = take(4);
  if (String.fromCharCode(...bytes.subarray(magic, magic + 4)) !== MAGIC) throw new Error("not a model file");
  const version = u8();
  if (version !== 1) throw new Error(`model version ${version} not supported`);
  const bits = u8();
  if (bits < 8 || bits > 20) throw new Error(`hash bits ${bits} out of range`);
  const count = u8();
  if (view.getUint32(take(4), true) !== FNV_OFFSET) throw new Error("model hashed with another seed");
  const heads = [];
  for (let k = 0; k < count; k++) {
    const len = u8();
    const from = take(len);
    let name;
    try {
      name = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(from, from + len));
    } catch {
      throw new Error("head name is not UTF-8");
    }
    const scale = view.getFloat32(take(4), true);
    if (!Number.isFinite(scale) || scale <= 0) throw new Error(`head ${name}: bad scale`);
    heads.push({ name, scale, bias: i32(), raise: i32(), high: i32(), demote: i32() });
  }
  const size = 1 << bits;
  const from = take(count * size);
  if (at !== bodyLength) throw new Error("trailing bytes in model file");
  const weights = new Int8Array(bytes.buffer, bytes.byteOffset + from, count * size);
  return { bits, heads, weights, size };
}

/** The score of every head, in order. */
export function scores(model, active) {
  return model.heads.map((head, k) => {
    const base = k * model.size;
    let acc = head.bias;
    for (const b of active) if (b < model.size) acc += model.weights[base + b];
    return acc;
  });
}

/** The index of the head with this name, or -1. */
export const headIndex = (model, name) => model.heads.findIndex((h) => h.name === name);

/** The probability a head gives, rounded to two decimals. */
export function probability(head, score) {
  const p = 1 / (1 + Math.exp(-(score * head.scale)));
  return Math.round(p * 100) / 100;
}
