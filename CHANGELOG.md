# Changelog

All notable changes to this package. Versions follow [semantic versioning](https://semver.org).

## 0.1.0 (2026-12-11)

- JavaScript port of targa-wording 0.1.0 (Rust): `find`, `findWith`,
  `findFields`, `score`, `signals`, `lexiconSizes`, `defaultOptions`,
  `CATEGORIES` and `MAX_TEXT`, with the same rule files, tokenizer, matcher
  and trained model. Findings are `targa-finding` objects; `toRust` gives
  exactly the Rust crate's JSON, checked on 17,523 inputs with the model and
  without.
- Ten categories (investment, job, romance, giveaway, marketplace,
  impersonation, phishing, adult, account_sale, extortion) from 46 signal
  families and about 26,600 terms in English, Spanish, Portuguese, Russian
  and Chinese; negation, quotes, warnings and guard families for honest text.
- The trained model (`data/model-v1.bin`, checked by checksum when it is
  loaded) gives integer head scores identical to Rust's on its 200 reference
  vectors; `{ model: false }` gives the rules alone.
- `targa-wording/rules-only`: the same functions without the model, for a
  browser bundle of about 174 kB gzipped instead of 693 kB.
- The rules and the model are bundled as modules (`src/rules-data.js`,
  `src/model-data.js`), built and checked by `scripts/build-data.mjs`: no
  file system at run time.
