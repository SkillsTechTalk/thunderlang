// check subtotal: [[[199, 250, 1000]], [[]]]
// check discount: [[15000, true], [15000, false], [9999, true]]
// check shipping: [[0], [4999], [5000]]
// check per_person: [[1000, 3], [-1000, 3], [10, 0]]
// check report: [[3, 1500]]
// check grade: [[95], [72], [40]]
// check count_above: [[[1, 5, 9, 12], 4], [[], 0]]
// check label: [["Ada", 2]]
// check average: [[[1.5, 2.5, 3.0]], [[0.1, 0.2]]]
// check big: [[60000, 60000], [3, 4]]
const FREE_SHIPPING: i64 = 5000;

pub fn subtotal(prices: &[i64]) -> i64 {
    let mut total = 0;
    for p in prices {
        total += p;
    }
    total
}

pub fn discount(amount: i64, member: bool) -> i64 {
    if member && amount >= 10000 {
        return amount / 10;
    }
    0
}

pub fn shipping(amount: i64) -> i64 {
    if amount == 0 {
        return 0;
    }
    if amount >= FREE_SHIPPING {
        return 0;
    }
    499
}

pub fn per_person(total: i64, people: i64) -> i64 {
    if people == 0 {
        panic!("no people");
    }
    total / people
}

pub fn report(items: i64, total: i64) {
    println!("items: {}", items);
    println!("total: {}", total);
}

pub fn grade(score: i32) -> &'static str {
    if score >= 90 {
        "A"
    } else if score >= 70 {
        "B"
    } else {
        "C"
    }
}

pub fn count_above(values: &Vec<i64>, limit: i64) -> usize {
    let mut count = 0;
    for i in 0..values.len() {
        if values[i] > limit {
            count += 1;
        }
    }
    count
}

pub fn label(name: &str, count: i64) -> String {
    format!("{} x{}", name, count)
}

pub fn average(values: &[f64]) -> f64 {
    let mut sum = 0.0;
    for v in values {
        sum += v;
    }
    sum / values.len() as f64
}

pub fn big(a: i32, b: i32) -> i32 {
    a * b
}
