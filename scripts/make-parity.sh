#!/bin/sh
# Records the Rust crate's answers in test/rust-parity.json.gz. Needs Rust and
# the repositories targa-wording-rs, targa-rs, targa-unmask-rs and
# targa-testdata next to this one. Build output goes to a temporary
# directory; nothing is written in the Rust repositories.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
node "$here/scripts/parity-texts.mjs" "$here/../targa-wording-rs" "$here/../targa-testdata" > "$work/cases.json"
CARGO_TARGET_DIR="$work/target" cargo run --quiet --release \
  --manifest-path "$here/scripts/rust-dump/Cargo.toml" < "$work/cases.json" | gzip -9n > "$here/test/rust-parity.json.gz"
echo "wrote test/rust-parity.json.gz"
