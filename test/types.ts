// Compiled in CI (tsc --noEmit) to check the published types.
import { toRust, type Confidence, type RustFinding } from "targa-finding";
import {
  CATEGORIES,
  MAX_TEXT,
  defaultOptions,
  find,
  findFields,
  findWith,
  lexiconSizes,
  score,
  signals,
  training,
  type Category,
  type Options,
  type WordingFinding,
} from "targa-wording";

const options: Options = { minConfidence: "medium", categories: ["job", "romance"], model: false };
const found: WordingFinding[] = [
  ...find("Guaranteed 4% daily, DM me on telegram"),
  ...findWith("Easy job, $150 a day", options),
  ...findFields([["headline", "Widower on an oil rig"], ["bio", "text me on WhatsApp"]]),
  ...findFields({ display_name: "Crypto Mentor", bio: "DM me" }, { minConfidence: "high" }),
];
const label: Category | undefined = found[0]?.label;
const field: string | undefined = found[0]?.field;
const start: number | undefined = found[0]?.span?.byteStart;
const confidence: Confidence | undefined = found[0]?.confidence;
const rust: RustFinding[] = found.map(toRust);
const top: number | undefined = score("send 1 get 2")[0]?.score;
const families: string[] = signals().map((s) => s.family);
const sizes: number = lexiconSizes().reduce((n, s) => n + s.terms, 0);
const all: readonly Category[] = CATEGORIES;
const limit: number = MAX_TEXT;
const model: boolean = defaultOptions().model;
const bits: number | null = training.bundledBits();
export { label, field, start, confidence, rust, top, families, sizes, all, limit, model, bits };

import * as lite from "targa-wording/rules-only";
const liteFound: WordingFinding[] = lite.findWith("send 1 get 2", { minConfidence: "low" });
const liteOff: false = lite.defaultOptions().model;
export { liteFound, liteOff };
