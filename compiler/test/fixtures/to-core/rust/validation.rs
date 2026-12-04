// check valid_username: [["ada"], [""], ["ab"], ["  ada  "]]
// check age_group: [[3], [13], [19], [20], [65]]
// check halve: [[7], [-7]]
// check remainder: [[7, 3], [-7, 3]]
// check first: [[[4, 5]], [[]]]
// check shout: [["hi"]]
// check count_long: [[["a", "abcd", "abcdef"], 3]]
// check same: [["a", "a"], ["a", "b"]]
pub fn valid_username(name: &str) -> bool {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return false;
    }
    trimmed.len() >= 3 && trimmed.len() <= 16
}

pub fn age_group(age: i32) -> String {
    if age < 13 {
        return String::from("child");
    } else if age < 20 {
        return String::from("teen");
    } else if age < 65 {
        return String::from("adult");
    }
    String::from("senior")
}

pub fn halve(n: i64) -> i64 {
    n / 2
}

pub fn remainder(a: i64, b: i64) -> i64 {
    a % b
}

pub fn first(xs: &[i64]) -> i64 {
    xs[0]
}

pub fn shout(s: &str) -> String {
    let mut out = s.to_uppercase();
    out.push_str("!");
    out
}

pub fn count_long(words: &[&str], min: usize) -> usize {
    let mut count = 0;
    for w in words {
        if w.len() > min {
            count += 1;
        }
    }
    count
}

pub fn same(a: &str, b: &str) -> bool {
    a == b
}
