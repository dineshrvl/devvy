mod devvy;
use serde_json::Value;

const NUMERALS: [(u32, &str); 13] = [
    (1000, "M"), (900, "CM"), (500, "D"), (400, "CD"), (100, "C"), (90, "XC"),
    (50, "L"), (40, "XL"), (10, "X"), (9, "IX"), (5, "V"), (4, "IV"), (1, "I"),
];

fn to_roman(mut n: u32) -> String {
    let mut out = String::new();
    for (value, symbol) in NUMERALS {
        while n >= value {
            out.push_str(symbol);
            n -= value;
        }
    }
    out
}

fn from_roman(text: &str) -> Option<u32> {
    let (mut rest, mut n) = (text, 0);
    for (value, symbol) in NUMERALS {
        while let Some(r) = rest.strip_prefix(symbol) {
            n += value;
            rest = r;
        }
    }
    (rest.is_empty() && n > 0 && to_roman(n) == text).then_some(n)
}

fn main() {
    devvy::run(|inputs: &Value, _options: &Value| {
        let text = devvy::text(inputs, "value").trim().to_uppercase();
        if let Ok(n) = text.parse::<u32>() {
            if !(1..=3999).contains(&n) {
                return Err("Give a number from 1 to 3999.".into());
            }
            return Ok(Value::from(to_roman(n)));
        }
        match from_roman(&text) {
            Some(n) => Ok(Value::from(n.to_string())),
            None => Err(format!("\"{text}\" is neither a number nor Roman numerals.").into()),
        }
    });
}
