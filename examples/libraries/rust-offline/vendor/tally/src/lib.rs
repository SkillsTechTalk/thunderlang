//! A tiny local crate for Thunder's offline example. Cargo reads it from this folder (see ../../.cargo/config.toml),
//! so the example builds with no network and no account.

/// Cents to whole dollars, rounded half away from zero (1250 cents is 13 dollars).
pub fn dollars(cents: i64) -> i64 {
    if cents >= 0 { (cents + 50) / 100 } else { (cents - 50) / 100 }
}

/// The text in capitals, with an exclamation mark.
pub fn shout(text: String) -> String {
    format!("{}!", text.to_uppercase())
}
