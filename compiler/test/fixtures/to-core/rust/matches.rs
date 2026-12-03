// match on whole numbers, text, and yes/no; methods written in impl Trait for Type.
// check grade: [[95], [100], [101], [85], [80], [0], [-3]]
// check day_kind: [["sat"], ["sun"], ["mon"], [""]]
// check label: [[1], [2], [7], [-1]]
// check sign: [[true], [false]]
// check report: [[3], [4]]
// check Rect.area: [[{"w": 3, "h": 4}], [{"w": 0, "h": 9}]]
// check Rect.describe: [[{"w": 3, "h": 4}], [{"w": 5, "h": 5}]]
pub fn grade(score: i32) -> &'static str {
    match score {
        90..=100 => "A",
        80..90 => "B",
        0 => {
            "zero"
        }
        _ => "F",
    }
}

pub fn day_kind(day: &str) -> String {
    let kind = match day {
        "sat" | "sun" => "weekend",
        _ => "weekday",
    };
    kind.to_string()
}

pub fn label(n: i64) -> i64 {
    return match n {
        1 => 10,
        2 | 3 => n * 100,
        _ => -1,
    };
}

pub fn sign(up: bool) -> i32 {
    match up {
        true => 1,
        false => -1,
    }
}

pub fn report(n: i32) {
    match n % 2 {
        0 => println!("even"),
        _ => println!("odd {}", n),
    }
}

pub trait Shape {
    fn area(&self) -> i64;
    fn describe(&self) -> String;
}

pub struct Rect {
    pub w: i64,
    pub h: i64,
}

impl Shape for Rect {
    fn area(&self) -> i64 {
        self.w * self.h
    }

    fn describe(&self) -> String {
        match self.w == self.h {
            true => String::from("square"),
            false => String::from("rectangle"),
        }
    }
}

// Refused: an arm with a guard.
pub fn guarded(n: i32) -> i32 {
    match n {
        x if x > 5 => 1,
        _ => 0,
    }
}

// Refused: a pattern that binds a name.
pub fn bound(n: Option<i32>) -> i32 {
    match n {
        Some(x) => x,
        None => 0,
    }
}
