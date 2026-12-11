// targa-wording without the trained model: the rules alone. The same
// functions as the main entry point; the `model` option has no effect.
import type { Category, Fields, Options, WordingFinding } from "./index.js";

export type { Category, Confidence, Fields, Finding, Kind, Options, Reason, Span, WordingFinding } from "./index.js";
export { CATEGORIES, MAX_TEXT, explain, lexiconSizes, score, signals } from "./index.js";

/** The scam and abuse wording in `text`, by the rules alone: one finding per category that fires, strongest first. */
export declare function find(text: string): WordingFinding[];

/** `find`, with options. Throws a TypeError for a malformed option. */
export declare function findWith(text: string, options?: Options): WordingFinding[];

/** The wording of several texts that belong together, such as the fields of a profile, by the rules alone. */
export declare function findFields(fields: Fields, options?: Options): WordingFinding[];

/** Every category, every confidence; the model is off here. */
export declare function defaultOptions(): { minConfidence: "low"; categories: string[]; model: false };
