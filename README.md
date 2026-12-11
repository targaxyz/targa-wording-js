# targa-wording (JavaScript)

[![Tests](https://github.com/targaxyz/targa-wording-js/actions/workflows/test.yml/badge.svg)](https://github.com/targaxyz/targa-wording-js/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Find the wording of scams and abuse in messages and profile texts, in English, Spanish, Portuguese, Russian and Chinese, in JavaScript and TypeScript.

Scam texts change their words all the time, but not what they do. An
investment scam promises a sure return per day and moves you to a messenger.
A job scam pays per task and asks for a deposit. A romance scam has a
soldier abroad, quick love and a sudden need for money. This library does not
keep a list of scam sentences. It knows about 26,600 short terms in five
languages, sorted into 46 signal families ("a sum per day", "asks for a
code", "claims to be the bank", "moves to a messenger"...). A category fires
when enough of its families fire together, so a scam written in words never
seen before is still caught when it does what scams do. A small trained
model then moves a finding up or down one level.

It reads text as people write it to get past a filter: "ｇｕａｒａｎｔｅｅｄ",
"g.u.a.r.a.n.t.e.e.d", "Б.е.з р.и.с.к.а" and "𝐌𝐢 𝐫𝐞𝐢𝐧𝐚" are undone first
([`targa-unmask`](https://github.com/targaxyz/targa-unmask-js)). It stays
quiet on honest text that uses the same words: a warning against scams, a
question about one, a quoted message, a real job post, a bank notice that
says "we will never ask for your code", a shop's raffle.

ES modules, TypeScript types included. Node.js 18+, Deno, Bun and browsers:
the rules and the model are bundled as modules, so nothing reads a file at
run time. The JavaScript port of the Rust crate
[`targa-wording`](https://github.com/targaxyz/targa-wording-rs): the same
rule files, tokenizer, matcher and model, and the tests check that both give
the same findings, byte for byte, on more than 17,000 inputs.

## Install

```sh
npm install targa-wording
```

It works with pnpm, yarn, Bun and Deno (`npm:targa-wording`).

## Example

```js
import { find } from "targa-wording";

const text = "My mentor turned $500 into $9,400 in three weeks. Guaranteed 4% daily, DM me on telegram";
const found = find(text);
found[0].label;       // "investment"
found[0].confidence;  // "high"
found[0].reasons.map((r) => r.code);
// ["wording_investment", "signal_guarantee", "signal_multiplier", "signal_rate",
//  "signal_offplatform", ..., "model_score"]

// The same request in other words, and in other languages.
find("Скинь пожалуйста код из смс, он пришел тебе по ошибке")[0].label;  // "impersonation"
find("Ganhe R$ 300 por dia curtindo vídeos pelo celular, chama no zap")[0].label;  // "job"
find("转1个eth立返2个，限前100名")[0].label;  // "giveaway"

// A warning that quotes the scam is held at "low" and says why.
find('PSA: nobody will "double your crypto", it\'s a scam. Never send to a giveaway address.');
// every finding "low", with the reason "warning_context" or "quoted"

// Honest text is left alone.
find("Our fixed deposit pays 4.1% a year, no guarantees on the fund.");  // []
```

## API

| Function | Returns |
|---|---|
| `find(text)` | One finding per category that fires, strongest first. |
| `findWith(text, options)` | The same, with a confidence floor, a list of categories, or the model off. |
| `findFields(fields, options?)` | For texts that belong together, such as a profile's name, headline and bio, as `[field, text]` pairs or an object: families found in different fields count together, and each finding names the field where its terms weigh most. |
| `score(text)` | `{ category, score }` for every category whose anchors fire, highest first. |
| `signals()` | `{ family, detail }`: the signal families and the sentence each reason carries. |
| `lexiconSizes()` | `{ language, terms }`: the terms per language file. |
| `defaultOptions()` | The options with every default filled in. |
| `CATEGORIES`, `MAX_TEXT` | The ten categories; the longest text read (32 KiB, in UTF-8 bytes). |

Findings are [`targa-finding`](https://github.com/targaxyz/targa-finding-js)
objects, the result type shared by the Targa tools. Every finding has
`kind: "wording"` and:

| Field | Meaning |
|---|---|
| `label` | The category: one of the ten below. |
| `value` | The terms that counted, in unmasked form, at most eight, joined by ", ". |
| `span` | From the first to the last of those terms in the text you passed (in the field named by `field`, for `findFields`): `text.slice(span.start, span.end)`; `byteStart` and `byteEnd` are UTF-8 offsets, as in Rust. |
| `field` | For `findFields`: the field that holds the span. |
| `confidence` | `"low"`, `"medium"` or `"high"`: see [Scores](#scores). |
| `reasons` | `wording_<category>` first, then `signal_<family>` for every family that counted, strongest first, then `quoted` or `warning_context` when the finding is held at `low`, then `model_score` with the trained model's probability (two decimals) when the model ran. |

```js
import { findFields, findWith } from "targa-wording";

const text = "Easy part-time job: like videos from your phone, $150 a day paid daily, text our HR on WhatsApp";
findWith(text, { minConfidence: "medium", categories: ["job"] })[0].label;  // "job"

const found = findFields([
  ["headline", "Widower, engineer on an offshore oil rig"],
  ["bio", "Rarely here, text me on WhatsApp"],
]);
found[0].label;  // "romance"
found[0].field;  // "headline"
```

| Option | Default | Meaning |
|---|---|---|
| `minConfidence` | `"low"` | Leave out findings below this. |
| `categories` | `[]` (all) | Report only these categories. |
| `model` | `true` | Combine the rules with the trained model; `false` gives the rules alone. |

A malformed option throws a `TypeError`. Codes do not change between
releases; the sentences may. `toRust(finding)` from `targa-finding` gives
exactly the JSON the Rust crate gives.

### Without the model

The model is 1.4 MB, about 515 kB of a browser bundle after gzip. When the
rules alone are enough, import the same functions from
`targa-wording/rules-only`: the model is never loaded, and the findings are
those of `{ model: false }`.

| Bundle (esbuild, minified, with targa-unmask and targa-finding) | Minified | gzip | brotli |
|---|---|---|---|
| `targa-wording` | 2.2 MB | 693 kB | 581 kB |
| `targa-wording/rules-only` | 750 kB | 174 kB | 147 kB |

The rules and the model are decoded on the first call (about 25 ms), not at
import.

## Categories

| `label` | What it covers | Anchors (one must fire) |
|---|---|---|
| `investment` | Sure returns, trading signals, account managers, fund recovery. | returns, rate, multiplier, trading, mentor, testimonial, guarantee |
| `job` | Task jobs, paid likes and reviews, reshipping, jobs that ask for a deposit. | job_offer, easy_work, task_pay |
| `romance` | Stock personas, quick love, a hardship that needs money, a move to a messenger. | persona, affection, hardship |
| `giveaway` | Fake giveaways and prizes, "send 1 get 2", fees to claim a prize. | giveaway, winner, send_get, claim |
| `marketplace` | Overpayment, a courier who collects, links to "receive" money, deposits for a viewing. | market_trick |
| `impersonation` | A bank, support team, admin, police or relative who asks for a code, a payment or a transfer. | credential_request, authority, pretext |
| `phishing` | An account threat or a request to verify, with a link. | account_threat, verify_action |
| `adult` | Escort and explicit-content offers, paid private channels. | adult, adult_offer |
| `account_sale` | Accounts, followers, likes and reviews for sale. | account_sale |
| `extortion` | Claims to hold recordings or data, and threats to send them. | extortion_evidence, extortion_threat |

The signal families, their roles (signal, helper, warning, guard) and the
syntax of the terms are described in the
[Rust crate's README](https://github.com/targaxyz/targa-wording-rs#signal-families);
the files are the same.

## Scores

A category's score is the sum of the weights of the families that fire,
each family once, plus a point for each anchor that fires twice on different
words, a point when the whole input is short (at most eight words, such as a
display name) and an anchor fires in it, and the bonuses listed in
`data/categories.json`. Guards subtract. A category needs one of its anchors
to fire at all. A family marked `loose` found only through single words
weighs a point less when its weight is 2 or more.

| Score | Confidence |
|---|---|
| 8 or more | `high` |
| 6 or 7 | `medium` |
| 4 or 5 | `low` |

Each category also lists **needs**: families of which one must fire for
`medium` or `high`. Without one the finding stays at `low`. A text that warns
against scams gives only `low` findings, with `warning_context`; terms inside
quotation marks do not count, and a category that fires only with them is
`low`, with `quoted`. A signal right after a negation ("not", "no", "без",
"不") does not count, and "never", "nunca", "никогда", 从不, 不会 deny the
rest of their sentence. Traditional Chinese is read as simplified.

### The trained model

A small linear model (`data/model-v1.bin`, with its card in
`data/MODEL.md`) scores the same words and the rule families found, with a
`scam` head and one head per category. Its scores are integers, computed
exactly as in Rust (the tests replay the Rust crate's 200 reference vectors),
and the file's checksum is checked when it is loaded. It moves findings by
one level:

- **Low to medium.** It raises `low`, or nothing, to `medium` when both the
  scam head and the category head are confident and at least one signal
  family of the category fired outside quotation marks.
- **Medium to high.** When both heads are very confident.
- **Medium to low.** When the scam head is confident the text is honest,
  except on inputs of eight words or fewer.
- **Left alone.** Text that warns, and quoted wording.

| Level | What to do with it |
|---|---|
| `high` | Several independent marks of the category, with a request or a lever. Safe to hold or hide a message automatically, or to warn the reader. |
| `medium` | The category's marks with one lever (a payment, a messenger, a link...). Send to review, or count with other signals such as a contact or a payment address. |
| `low` | Topic words only, a quote or a warning. Use only with other signals. |

## Measured

The rates are the Rust crate's, since the findings are the same: on a set
from a writer who saw neither the rules nor the training data, 82.5% of scam
messages and 81.0% of scam profiles give wording at `medium` or more, against
2.8% and 0.3% of honest ones. `data/MODEL.md` has the details. The corpora in
`test/data/` are training data of the model, so their rates (`npm test`
prints them) show fit, not accuracy; the tests fail if more than 1% of the
honest entries of a corpus gives a finding at `medium` or `high`.

## Limits

- **Wording only.** A scam that says nothing scammy ("hi, are you there?"),
  or that is all in a picture or a link, is not found. Use the other Targa
  tools for contacts, links, payment details, look-alike names and QR codes.
- **Five languages.** Brand names, emoji and crypto words work in any
  language; the rest needs the language's file.
- **Topic words are not scams.** Honest posts about trading, dating,
  giveaways or jobs give `low` findings, by design.
- **Short texts.** A display name such as "Crypto Mentor 💰" gives `low` at most.
- **The model can be wrong both ways.** Use `medium` to send something for
  review and `high` to warn. Do not ban on a finding alone.
- **Spans point at terms**, not at whole sentences.

Nothing throws on a string input and there are no regular expressions in the
matcher: each word is tried against the terms that share its first letters,
and a gap spans at most three words, so the time grows in step with the
length of the text. A typical message takes about 0.2 ms; 100 kB of the
worst repeated input takes about 250 ms (`test/pathological.test.js`).

## Rule files and model

`data/` holds the Rust crate's files as they are: `families.json`,
`categories.json`, one lexicon per language under `data/lexicon/`, and
`model-v1.bin` with `MODEL.md`. `npm run build:data` checks the rule files
with the same strict loader and checks as the Rust build script, unmasks
every rule word, and writes `src/rules-data.js` and `src/model-data.js` (one
character per byte of the model). To take new rules or a new model from the
Rust crate: `node scripts/build-data.mjs --from ../targa-wording-rs/data && npm test`.

`test/rust-parity.json.gz` holds the Rust crate's answers, with the model and
without, for every corpus entry, every string of targa-testdata, the profiles
as fields, every string in the Rust tests, tricky strings and seeded random
mixtures of rule terms (`sh scripts/make-parity.sh`, which needs Rust and the
Rust repositories next to this one).

## Unicode data

`src/unicode.js` holds the ranges of characters that Rust's
`char::is_alphanumeric` accepts, from the Unicode Character Database,
**Unicode version 17.0.0**, © Unicode, Inc., used under the Unicode License v3
([LICENSE-UNICODE](LICENSE-UNICODE)).

## License

MIT, see [LICENSE](LICENSE). Unicode data under the Unicode License v3, see
[LICENSE-UNICODE](LICENSE-UNICODE).

Built and used by [Targa](https://targa.dev)
