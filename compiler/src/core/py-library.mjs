// Bodies for library operations that can be expressed entirely in Thunder.
// The printer reserves a fresh name and emits only what the program calls.
// These are ordinary editable rules shared by the engine and every target.

export const padDigits = `value and width:
  Set digits to (the absolute value of value) as text
  Set sign to "-" when value is below 0 otherwise ""
  Set zeros to width - (the count of digits) - (the count of sign)
  Give sign + ("0" * zeros) + digits when zeros is above 0
  Give sign + digits`;

// Choose the left item on a tie. Merge adjacent runs, doubling their size on each pass.
export const stableSort = `sequence and compare:
  Set result to a copy of sequence
  Set width to 1
  Set size to the count of result
  While width is below size:
    Set merged to []
    Set start to 1
    While start is at most size:
      Set middle to the smallest of [start + width, size + 1]
      Set limit to the smallest of [middle + width, size + 1]
      Set left, right to start, middle
      While left is below middle or right is below limit:
        When right is below limit and (left is middle or (compare with (result at right) and (result at left)) is below 0):
          Add result at right to merged
          Increase right by 1
        Otherwise:
          Add result at left to merged
          Increase left by 1
      Set start to limit
    Set result to merged
    Set width to width * 2
  Give result`;

export const nextCount = `counter:
  Set previous to counter at 1
  Increase counter at 1 by 1
  Give previous`;

// Reduce x to [1, 2), then use log(x) = 2(t + t³/3 + ...), t = (x-1)/(x+1).
// With t below 1/3 the omitted tail after 30 terms is below 1e-30.
export const naturalLog = `value:
  Stop with "math domain error" when value is at most 0 or value is infinity
  Set reduced to value
  Set exponent to 0
  While reduced is at least 2:
    Set reduced to reduced / 2
    Increase exponent by 1
  While reduced is below 1:
    Set reduced to reduced * 2
    Decrease exponent by 1
  Set ratio to (reduced - 1) / (reduced + 1)
  Set term to ratio
  Set total to 0.0
  For each i below 30:
    Increase total by term / (2 * i + 1)
    Set term to term * ratio * ratio
  Give exponent * 0.6931471805599453094172321215 + 2 * total`;

export const nearestEven = `numerator and denominator:
  Set base to the whole part of (numerator / denominator)
  Set twice to 2 * (numerator - base * denominator)
  Give base + 1 when twice is above denominator or (twice is denominator and base mod 2 is 1)
  Give base`;

// Convert the magnitude to a 53-bit significand, then round the resulting
// fraction at the requested scale. This keeps binary ties distinct from decimal ties.
export const halfEven = (nearest) => `value and factor:
  Set magnitude to the absolute value of value
  Stop with "a finite number is required" when magnitude is infinity
  Give 0 when magnitude * factor is below 0.25
  Set divisor to 1
  Set multiplier to 1
  While magnitude is below 4503599627370496:
    Set magnitude to magnitude * 2
    Set divisor to divisor * 2
  While magnitude is at least 9007199254740992:
    Set magnitude to magnitude / 2
    Set multiplier to multiplier * 2
  Set bits to ${nearest} with magnitude and 1
  Set rounded to ${nearest} with (bits * multiplier * factor) and divisor
  Give -rounded when value is below 0
  Give rounded`;
