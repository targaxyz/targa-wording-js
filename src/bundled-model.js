// The model bundled with the package (data/model-v1.bin), decoded from
// src/model-data.js and checked once, on first use. Only the main entry point
// imports this module: "targa-wording/rules-only" leaves the model out of a
// bundle. Internal: not part of the public API.

import encoded from "./model-data.js";
import { parseModel } from "./model.js";

/** The bundled model file's bytes, decoded from src/model-data.js. */
export function bundledBytes() {
  const { alphabet, text, length } = encoded;
  const byteOf = new Map();
  for (let v = 0; v < alphabet.length; v++) byteOf.set(alphabet.charCodeAt(v), v);
  const out = new Uint8Array(length);
  const lookup = new Int16Array(0x10000).fill(-1);
  for (const [code, value] of byteOf) lookup[code] = value;
  let k = 0;
  for (let i = 0; i < text.length; i++) out[k++] = lookup[text.charCodeAt(i)];
  if (k !== length) throw new Error("model data is damaged");
  return out;
}

let bundled;

/** The bundled model, read and checked once; null only if the file is broken (a test makes sure it is not). */
export function bundledModel() {
  if (bundled === undefined) {
    try {
      bundled = parseModel(bundledBytes());
    } catch {
      bundled = null;
    }
  }
  return bundled;
}
