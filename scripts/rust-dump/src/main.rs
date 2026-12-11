//! Reads a JSON array of cases on stdin (a text, or [[field, text], ...]) and
//! writes {"signals", "sizes", "cases": [{"case", "m", "r", "s"}]}: the
//! findings with the model ("m") and with the rules alone ("r"), and for a
//! text its category scores ("s").
use std::io::Read;

use serde_json::{json, Value};
use targa_wording::{find, find_fields, find_with, lexicon_sizes, score, signals, Options};

fn main() {
    let mut input = String::new();
    std::io::stdin().read_to_string(&mut input).unwrap();
    let cases: Vec<Value> = serde_json::from_str(&input).unwrap();
    let rules = Options::new().model(false);
    let out: Vec<Value> = cases
        .iter()
        .map(|case| match case {
            Value::String(t) => json!({"case": case, "m": find(t), "r": find_with(t, &rules), "s": score(t)}),
            Value::Array(items) => {
                let owned: Vec<(String, String)> = items
                    .iter()
                    .map(|p| (p[0].as_str().unwrap().to_owned(), p[1].as_str().unwrap().to_owned()))
                    .collect();
                let fields: Vec<(&str, &str)> = owned.iter().map(|(f, t)| (f.as_str(), t.as_str())).collect();
                json!({"case": case, "m": find_fields(&fields, &Options::new()), "r": find_fields(&fields, &rules)})
            }
            _ => panic!("a case is a text or a list of [field, text]"),
        })
        .collect();
    let doc = json!({"signals": signals(), "sizes": lexicon_sizes(), "cases": out});
    println!("{}", serde_json::to_string(&doc).unwrap());
}
