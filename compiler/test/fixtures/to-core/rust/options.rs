// Option checks: is_none and is_some.
// check missing: [[null], [3]]
// check given: [[null], [0]]
// check count_given: [[null, 1], [2, null], [5, 6]]
pub fn missing(n: Option<i32>) -> bool {
    n.is_none()
}

pub fn given(n: Option<i64>) -> bool {
    n.is_some()
}

pub fn count_given(a: Option<i32>, b: Option<i32>) -> i32 {
    let mut count = 0;
    if a.is_some() {
        count += 1;
    }
    if !b.is_none() {
        count += 1;
    }
    count
}
