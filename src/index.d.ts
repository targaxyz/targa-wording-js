import type { Confidence, Finding } from "targa-finding";

export type { Confidence, Finding, Kind, Reason, Span } from "targa-finding";

/** A category: a finding's `label`, and its reason code `wording_<category>`. */
export type Category =
  | "investment"
  | "job"
  | "romance"
  | "giveaway"
  | "marketplace"
  | "impersonation"
  | "phishing"
  | "adult"
  | "account_sale"
  | "extortion";

/** The ten categories, in the order the rules list them. */
export declare const CATEGORIES: readonly Category[];

/** The longest text read, in UTF-8 bytes (32 KiB); the rest is not checked. Each field given to findFields has this limit. */
export declare const MAX_TEXT: number;

/** What to report. Every field is optional. */
export interface Options {
  /** Leave out findings below this confidence. Default "low". */
  minConfidence?: Confidence;
  /** Report only these categories; empty (the default) reports all. */
  categories?: readonly (Category | string)[];
  /** Combine the rules with the trained model. Default true; false gives the rules alone. */
  model?: boolean;
}

/** A wording finding: `kind` is always "wording". */
export interface WordingFinding extends Finding {
  kind: "wording";
  /** The category. */
  label: Category;
}

/** Several texts that belong together, such as the fields of a profile: [field, text] pairs, or an object of them. */
export type Fields = readonly (readonly [string, string])[] | Readonly<Record<string, string>>;

/**
 * The scam and abuse wording in `text`, with the default options: one finding
 * per category that fires, strongest first.
 *
 * `value` holds the terms that counted, in plain, unmasked form, at most
 * eight, joined by ", "; the span runs from the first to the last of them in
 * `text`. Reasons: `wording_<category>`, then `signal_<family>` for each
 * family that counted, strongest first, then `quoted` or `warning_context`
 * when the finding is held at "low", then `model_score` when the model ran.
 * Reads at most MAX_TEXT bytes.
 */
export declare function find(text: string): WordingFinding[];

/** `find`, with options. Throws a TypeError for a malformed option. */
export declare function findWith(text: string, options?: Options): WordingFinding[];

/**
 * The wording of several texts that belong together, such as a profile's
 * name, headline and bio. Families that fire in different fields count
 * together; each finding names in `field` the field where its terms weigh
 * most, and its span counts in that field's text.
 */
export declare function findFields(fields: Fields, options?: Options): WordingFinding[];

/** Every category, every confidence, the model on: a fresh object each call. */
export declare function defaultOptions(): { minConfidence: Confidence; categories: string[]; model: boolean };

/**
 * The score of every category whose anchors fire in `text`, highest first:
 * the sum of the weights of the families that fire outside quotation marks,
 * plus bonuses. 4 is "low", 6 "medium", 8 "high". The model does not change it.
 */
export declare function score(text: string): { category: Category; score: number }[];

/** The signal families, as in reason codes `signal_<family>`, with the sentence each reason carries. */
export declare function signals(): { family: string; detail: string }[];

/** The number of terms in each language file of the bundled lexicon (`common` holds those every language shares). */
export declare function lexiconSizes(): { language: string; terms: number }[];

/** The families found in `text` and the words behind each, for debugging rules. Not part of the stable API. */
export declare function explain(text: string): [family: string, words: string][];

/** A part of an input for the training helpers: [field or null, text]. */
export type Part = readonly [string | null, string];

/** Helpers to check the model against the Rust crate and its reference vectors. Not part of the stable API. */
export declare const training: {
  /** The hash bits of the bundled model, or null if it failed to load. */
  bundledBits(): number | null;
  /** Whether the bundled model loaded and passed its checksum. */
  bundledModelLoads(): boolean;
  /** The active feature buckets of some parts, for `bits` hash bits: sorted, each once. */
  features(parts: readonly Part[], bits: number): number[];
  /** The head names and integer scores a model file gives some parts. The file is parsed once per array: do not change it afterwards. */
  scores(model: Uint8Array, parts: readonly Part[]): [head: string, score: number][];
  /** The findings with a model file other than the bundled one. */
  findWithModel(model: Uint8Array, parts: readonly Part[], options?: Options): WordingFinding[];
};
