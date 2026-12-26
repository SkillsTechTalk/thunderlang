// thunder_runtime.py: written next to every generated Python program. It is plain Python (3.10+, standard
// library only), so the generated program runs without Thunder installed. Each function implements one rule
// from the "Semantics" section of docs/core.md; change both together.

export const RUNTIME_VERSION = '0.1.0';

export const PYTHON_RUNTIME = String.raw`"""Thunder runtime for generated Python (Thunder Core v0, runtime 0.1.0).

Written by the Thunder compiler next to the code it generates. Standard library only.
The rules implemented here are the Thunder semantics that must be the same in every target language:
exact decimals, money, division, rounding, positions that start at 1, "nothing", and errors that name
the Thunder line (read from the "# thunder:N" comments in the generated files).
"""
import bisect
import functools
import heapq
import json
import linecache
import re
import sys
import traceback
from contextlib import contextmanager
from dataclasses import fields, is_dataclass
import copy as _copy
from collections import deque as _deque
from datetime import date
from decimal import ROUND_HALF_EVEN, ROUND_HALF_UP, Decimal, DivisionByZero, InvalidOperation, localcontext

if hasattr(sys, "set_int_max_str_digits"):
    sys.set_int_max_str_digits(0)  # whole numbers have no limit


class ThunderError(Exception):
    """An error with a plain-words message. code is the stable Thunder code (TC5xx)."""

    code = "TC500"


class Stop(ThunderError):
    code = "TC507"


class RuleBroken(ThunderError):
    code = "TC504"


class ExpectationFailed(ThunderError):
    code = "TC505"


class KindMismatch(ThunderError, TypeError):
    code = "TC506"


class ConversionFailed(ThunderError, ValueError):
    code = "TC509"


class MissingValue(ThunderError, LookupError):
    code = "TC503"


class DividedByZero(ThunderError, ZeroDivisionError):
    code = "TC501"


# ---------------------------------------------------------------- numbers and money

def _is_number(x):
    return isinstance(x, (int, Decimal)) and not isinstance(x, bool)


class _NotGiven:
    def __repr__(self):
        return "not given"


NOT_GIVEN = _NotGiven()


def num(x):
    """A Python float that reaches Thunder becomes the exact decimal it is written as (19.99, never
    19.989999999999998). Everything else is left as it is, so text, lists and records pass through."""
    if isinstance(x, float) and not isinstance(x, bool):
        return Decimal(repr(x))
    return x


def _decimal(x):
    if isinstance(x, Decimal):
        return x
    if isinstance(x, bool):
        raise KindMismatch("A yes/no value was used where a number was needed.")
    if isinstance(x, int):
        return Decimal(x)
    if isinstance(x, float):
        return Decimal(repr(x))
    if x is None:
        raise KindMismatch("A value was nothing where a number was needed.")
    raise KindMismatch("%s was used where a number was needed." % _describe(x))


class Money:
    """An exact amount of money. Money adds to money; it multiplies and divides by plain numbers."""

    __slots__ = ("amount",)

    def __init__(self, amount):
        if isinstance(amount, Money):
            amount = amount.amount
        elif isinstance(amount, str):
            amount = Decimal(amount.replace(",", "").replace("$", "").strip())
        else:
            amount = _decimal(amount)
        object.__setattr__(self, "amount", amount)

    def __setattr__(self, name, value):
        raise AttributeError("Money cannot be changed; make new money instead.")

    def _other(self, other, verb):
        if isinstance(other, Money):
            return other.amount
        if other == 0 and _is_number(other):
            return Decimal(0)
        raise KindMismatch("I can't %s money and %s. Write the number as money, for example $5." % (verb, _describe(other)))

    def __add__(self, other):
        return Money(self.amount + self._other(other, "add"))

    __radd__ = __add__

    def __sub__(self, other):
        return Money(self.amount - self._other(other, "subtract"))

    def __rsub__(self, other):
        return Money(self._other(other, "subtract") - self.amount)

    def __mul__(self, other):
        if isinstance(other, Money):
            raise KindMismatch("Money can't be multiplied by money.")
        return Money(self.amount * _decimal(other))

    __rmul__ = __mul__

    def __truediv__(self, other):
        return divide(self, other)

    def __neg__(self):
        return Money(-self.amount)

    def __abs__(self):
        return Money(abs(self.amount))

    def _cmp(self, other):
        if other is None:
            return None
        return self._other(other, "compare")

    def __eq__(self, other):
        if other is None or isinstance(other, (str, bool)):
            return False
        return self.amount == self._cmp(other)

    def __ne__(self, other):
        return not self.__eq__(other)

    def __lt__(self, other):
        return self.amount < self._cmp(other)

    def __le__(self, other):
        return self.amount <= self._cmp(other)

    def __gt__(self, other):
        return self.amount > self._cmp(other)

    def __ge__(self, other):
        return self.amount >= self._cmp(other)

    def __hash__(self):
        return hash(("Money", self.amount))

    def __str__(self):
        a = self.amount
        places = max(2, -a.as_tuple().exponent) if a.as_tuple().exponent < 0 else 2
        text = format(abs(a), ",.%df" % places)
        return ("-$" if a < 0 else "$") + text

    def __repr__(self):
        return "Money(%r)" % format(self.amount, "f")


def divide(a, b):
    """Division always gives the exact answer as a decimal: 7 / 2 is 3.5, never 3."""
    if isinstance(a, Money):
        if isinstance(b, Money):
            if b.amount == 0:
                raise DividedByZero("You divided by zero.")
            return a.amount / b.amount
        d = _decimal(b)
        if d == 0:
            raise DividedByZero("You divided by zero.")
        return Money(a.amount / d)
    if isinstance(b, Money):
        raise KindMismatch("A plain number can't be divided by money.")
    x, y = _decimal(a), _decimal(b)
    if y == 0:
        raise DividedByZero("You divided by zero.")
    return x / y


def _whole_parts(a, b, words):
    for v in (a, b):
        if not (isinstance(v, int) and not isinstance(v, bool)):
            raise KindMismatch('"%s" divides whole numbers, but this is %s.' % (words, _describe(v)))
    if b == 0:
        raise DividedByZero("You divided by zero.")


def int_div(a, b):
    """a / b without the remainder: toward zero, so 7 / 2 is 3 and -7 / 2 is -3."""
    _whole_parts(a, b, "without the remainder")
    q = abs(a) // abs(b)
    return q if (a < 0) == (b < 0) else -q


def remainder(a, b):
    """What is left of a / b, with the sign of a: -7 / 2 leaves -1."""
    _whole_parts(a, b, "with its remainder")
    r = abs(a) % abs(b)
    return -r if a < 0 else r


def floor_div(a, b):
    """a / b rounded down: -7 / 2 is -4, as Python's //."""
    _whole_parts(a, b, "rounded down")
    return a // b


def modulo(a, b):
    """The remainder after dividing, with the sign of the divisor (7 mod 3 is 1, -7 mod 3 is 2)."""
    money = isinstance(a, Money)
    x = a.amount if money else _decimal(a)
    y = b.amount if isinstance(b, Money) else _decimal(b)
    if y == 0:
        raise DividedByZero("You divided by zero.")
    if isinstance(a, int) and isinstance(b, int):
        return int(a) % int(b)
    if x.is_infinite():
        raise KindMismatch("Infinity has no remainder.")
    if y.is_infinite():
        return a if x == 0 or (x < 0) == (y < 0) else b
    with localcontext() as exact:  # the remainder needs as many digits as the numbers have
        exact.prec = max(28, _digits(x, y))
        r = x % y
    r = +r
    if r != 0 and (r < 0) != (y < 0):
        r += y
    if money:
        return Money(r)
    return r


def _digits(x, y):
    """Digits enough to work exactly with both numbers."""
    top = max(x.adjusted(), y.adjusted())
    return top - min(x.as_tuple().exponent, y.as_tuple().exponent) + 2


def _places(places):
    """A number of decimal places: a whole number a program can work with."""
    n = int(places) if isinstance(places, Decimal) and places == places.to_integral_value() else places
    if not isinstance(n, int) or not -999999 <= n <= 999999:
        raise KindMismatch('"round" needs a whole number of places (at most 999999), but it is %s.' % _describe(places))
    return int(n)


def _rounded(d, places):
    if d.is_infinite():
        raise KindMismatch("Infinity can't be rounded.")
    with localcontext() as exact:
        exact.prec = max(28, d.adjusted() + places + 3)
        return d.quantize(Decimal(1).scaleb(-places), rounding=ROUND_HALF_UP)


def round_to(x, places=0):
    """Rounds half away from zero (2.5 -> 3, -2.5 -> -3), the way people round by hand."""
    places = _places(places)
    if isinstance(x, Money):
        return Money(_rounded(x.amount, places))
    if isinstance(x, int) and not isinstance(x, bool):
        return x if places >= 0 else int(_rounded(_decimal(x), places))  # to -2 places: to hundreds
    d = _rounded(_decimal(x), places)
    return int(d) if places == 0 else d


def _whole_near(x, way):
    if not _is_number(x):
        raise KindMismatch(f"Only a number can be rounded {way}, but this is {_describe(x)}.")
    return round_to(x)


def round_down(x):
    """The whole number below: 2.5 -> 2, -2.5 -> -3."""
    n = _whole_near(x, "down")
    return n - 1 if n > x else n


def round_up(x):
    """The whole number above: 2.5 -> 3, -2.5 -> -2."""
    n = _whole_near(x, "up")
    return n + 1 if n < x else n


# ---------------------------------------------------------------- showing values

def show(v):
    """A value the way Thunder says it: yes/no, nothing, $1.50, 3.5 (no trailing zeros), [1, 2]."""
    if v is None:
        return "nothing"
    if v is True:
        return "yes"
    if v is False:
        return "no"
    if isinstance(v, Decimal):
        if v.is_infinite():
            return "infinity" if v > 0 else "-infinity"
        text = format(v, "f")
        text = text.rstrip("0").rstrip(".") if "." in text else text
        return "0" if text == "-0" else text  # zero has no sign
    if isinstance(v, (list, tuple, _deque)):  # (a queue says its items front first, as a list of them would)
        return "[" + ", ".join(show(x) for x in v) + "]"
    if isinstance(v, ThunderSet):
        return "{" + ", ".join(show(x) for x in v) + "}"
    if isinstance(v, dict):
        return "{" + ", ".join("%s: %s" % (show(k), show(x)) for k, x in v.items()) + "}"
    if is_dataclass(v) and not isinstance(v, type):
        # (A name is shown as it was written: without the "_" added to keep clear of a Python word, as in type_ and Decimal_.)
        return "%s(%s)" % (type(v).__name__.rstrip("_"), ", ".join("%s: %s" % (f.name.replace("_", " ").strip(), show(getattr(v, f.name))) for f in fields(v)))
    if isinstance(v, date):
        return v.isoformat()
    return str(v)


def yes_no(v):
    """A condition or a comparison with yes/no needs a real yes/no value: "truthy" differs between languages."""
    if isinstance(v, bool):
        return v
    raise KindMismatch("This needs a yes/no value, but it is %s. Compare it instead, for example: is 0, is empty, is nothing." % _describe(v))


class function:
    """A function kept as a value (the function double): what it uses of the functions around it, and how to run it."""

    def __hash__(self):
        raise KindMismatch("A function can't be a key, or be in a set.")

    def __init__(self, id, text, n, caps, run):
        self.id, self.text, self.n, self.caps, self.run = id, text, n, caps, run

    def __str__(self):
        return "the function %s" % self.text

    __repr__ = __str__

    def __eq__(self, other):
        return isinstance(other, function) and self.id == other.id and all(same_one(a, b) for a, b in zip(self.caps, other.caps))


def make_function(id, text, n, caps, run):
    return function(id, text, n, caps, run)


def ready_call(f, xs):
    """check with x: the function a name holds with its values, ready to call (so the call itself is one call deep)."""
    if not isinstance(f, function):
        raise KindMismatch("This needs a function to call, but it is %s." % _describe(f))
    if len(xs) != f.n:
        raise KindMismatch('"%s" receives %d value%s, but %d %s given.' % (f.text, f.n, "" if f.n == 1 else "s", len(xs), "was" if len(xs) == 1 else "were"))
    return functools.partial(f.run, *f.caps, *xs)


def _describe(v):
    if v is None:
        return "nothing"
    if isinstance(v, bool):
        return "a yes/no value"
    if isinstance(v, str):
        return 'the text "%s"' % v
    if _is_number(v):
        return "the number %s" % show(v)
    if isinstance(v, Money):
        return str(v)
    if isinstance(v, function):
        return "the function %s" % v.text
    if isinstance(v, _deque):
        return "a queue"
    return "a value (%s)" % ("set" if isinstance(v, ThunderSet) else "list" if isinstance(v, list) else type(v).__name__)


# ---------------------------------------------------------------- conversions

# Digits (1234, 1_234), or groups of three with commas (1,234 and 12,345,678), then decimals after a point. A comma
# anywhere else ("1,23", "1.234,5") is not read: dropping it would give a different number than the one written.
_NUMBER = re.compile(r"[+-]?([0-9][0-9_]*|[1-9][0-9]{0,2}(,[0-9]{3})+)(\.[0-9]+)?")
_COMMA_HINT = " Write a comma only between groups of three digits (1,234), and a point before the decimals (12.5)."


def _comma_hint(x):
    return _COMMA_HINT if "," in x else ""


def to_number(x):
    if _is_number(x):
        return x
    if isinstance(x, Money):
        return x.amount
    if isinstance(x, float):
        return Decimal(repr(x))
    if isinstance(x, str):
        s = x.strip()
        if _NUMBER.fullmatch(s):
            digits = s.replace(",", "").replace("_", "")
            return int(digits) if "." not in s else Decimal(digits)
        raise ConversionFailed("%s is not a number.%s" % (_describe(x), _comma_hint(x)))
    raise ConversionFailed("%s is not a number." % _describe(x))


def to_whole(x):
    n = to_number(x)
    if isinstance(n, int):
        return n
    if n == n.to_integral_value():
        return int(n)
    raise ConversionFailed("%s is not a whole number." % show(n))


def to_money(x):
    if isinstance(x, Money):
        return x
    if isinstance(x, str):
        s = x.strip()
        neg = s.startswith("-")
        s = s.lstrip("-").lstrip("$")
        if _NUMBER.fullmatch(s):
            return Money(("-" if neg else "") + s.replace(",", ""))
        raise ConversionFailed("%s is not an amount of money.%s" % (_describe(x), _comma_hint(x)))
    return Money(to_number(x))


def to_text(x):
    return show(x)


def to_yes_no(x):
    if isinstance(x, bool):
        return x
    if isinstance(x, str) and x.strip().lower() in ("yes", "true"):
        return True
    if isinstance(x, str) and x.strip().lower() in ("no", "false"):
        return False
    raise ConversionFailed("%s is not yes or no." % _describe(x))


def to_date(x):
    if isinstance(x, date):
        return x
    found = _exact_date(str(x).strip())
    if found is None:
        raise ConversionFailed("%s is not a date (write it as YYYY-MM-DD)." % _describe(x))
    return found


# ---------------------------------------------------------------- lists, maps, records

def total_of(items):
    items = list(items)
    if not items:
        return 0
    result = items[0]
    for x in items[1:]:
        result = result + x
    return result


def _text(v, what):
    if not isinstance(v, str):
        raise KindMismatch("%s needs text, but it is %s." % (what, _describe(v)))
    return v


def starts_with(text, start):
    return _text(text, '"starts with"').startswith(_text(start, '"starts with"'))


def ends_with(text, end):
    return _text(text, '"ends with"').endswith(_text(end, '"ends with"'))


def joined(items, sep):
    """The items of a list as one text, with sep between them. Every item must be text (no silent conversion)."""
    sep = _text(sep, '"joined with"')
    out = []
    for i, x in enumerate(items):
        if not isinstance(x, str):
            raise KindMismatch('"joined with" joins text, but item %d is %s. Turn it into text first.' % (i + 1, _describe(x)))
        out.append(x)
    return sep.join(out)


def split_at(text, sep):
    """Text cut at each sep: "a,,b" split at "," is ["a", "", "b"] (empty parts are kept)."""
    sep = _text(sep, '"split at"')
    if sep == "":
        raise KindMismatch('"split at" needs something to split at, not empty text.')
    return _text(text, '"split at"').split(sep)


def parts_of(text):
    """The parts of text between runs of spaces, tabs and new lines; no empty parts, punctuation kept."""
    return _text(text, '"the parts of"').split()


def replacing(text, old, new):
    old = _text(old, '"replacing"')
    if old == "":
        raise KindMismatch('"replacing" needs something to replace, not empty text.')
    return _text(text, '"replacing"').replace(old, _text(new, '"replacing … with"'))


def sorted_values(items, descending=False):
    return sorted([num(x) for x in items], reverse=descending) if any(isinstance(x, float) for x in items) else sorted(items, reverse=descending)


def absolute(v):
    if isinstance(v, Money):
        return Money(abs(v.amount))
    if isinstance(v, bool) or not isinstance(v, (int, float, Decimal)):
        raise KindMismatch('"the absolute value of" needs a number or money, but it is %s.' % _describe(v))
    return abs(num(v))


def _json_ready(v):
    if v is None or isinstance(v, (bool, str, int)):
        return v
    if isinstance(v, float):
        return Decimal(repr(v))
    if isinstance(v, Decimal):
        return v
    if isinstance(v, Money):
        raise KindMismatch("Money has no JSON form of its own: use its amount, for example price's amount.")
    if isinstance(v, (list, tuple)):
        return [_json_ready(x) for x in v]
    if isinstance(v, ThunderSet):
        return [_json_ready(x) for x in v]
    if isinstance(v, dict):
        out = {}
        for k, x in v.items():
            if not isinstance(k, str):
                raise KindMismatch("A JSON object's keys are text, but one is %s." % _describe(k))
            out[k] = _json_ready(x)
        return out
    if is_dataclass(v):
        return {f.name: _json_ready(getattr(v, f.name)) for f in fields(v)}
    raise KindMismatch("%s has no JSON form." % _describe(v))


def json_text(v):
    """A value as JSON text, written as Python's json.dumps writes it (", " and ": "); numbers exactly."""
    def write(o):
        if isinstance(o, Decimal):
            return format(o, "f") if o == o.to_integral_value() and "E" in str(o) else str(o)
        if isinstance(o, list):
            return "[%s]" % ", ".join(write(x) for x in o)
        if isinstance(o, dict):
            return "{%s}" % ", ".join("%s: %s" % (json.dumps(k), write(x)) for k, x in o.items())
        return json.dumps(o)
    return write(_json_ready(v))


def _comma_too_many(e):
    """Python before 3.13 reports a comma before the end of a list or object as something missing after it."""
    closer = e.doc[e.pos:e.pos + 1]
    what = {"]": "array", "}": "object"}.get(closer)
    before = e.doc[:e.pos].rstrip()
    if what and before.endswith(",") and e.msg.startswith("Expecting"):
        return json.JSONDecodeError("Illegal trailing comma before end of " + what, e.doc, len(before) - 1)
    return e


def json_data(text):
    """JSON text read into lists, maps, text, yes/no, nothing, and exact numbers (never binary floats)."""
    try:
        data = _read_json(_text(text, '"the JSON data in"'))
        return _whole_text(data) if "\\u" in text else data
    except json.JSONDecodeError as e:
        e = _comma_too_many(e)
        raise ConversionFailed("This is not JSON: %s (line %d, column %d)." % (e.msg, e.lineno, e.colno))
    except ValueError as e:
        raise ConversionFailed("This is not JSON: %s." % e)


def _whole_text(v):
    """JSON data whose text any target can show: half of a surrogate pair becomes U+FFFD."""
    if isinstance(v, str):
        return _LONE.sub("\ufffd", v)
    if isinstance(v, list):
        return [_whole_text(x) for x in v]
    if isinstance(v, dict):
        return {_whole_text(k): _whole_text(x) for k, x in v.items()}
    return v


def words_of(text):
    """The words in text: split at spaces, with punctuation at either end removed ("dog." is "dog"; "don't" stays)."""
    words = []
    for piece in str(text).split():
        word = piece.strip(_PUNCTUATION)
        if word:
            words.append(word)
    return words


_PUNCTUATION = ".,;:!?\"'()[]{}<>\u201c\u201d\u2018\u2019\u2026-"


def average_of(items):
    items = list(items)
    if not items:
        raise MissingValue("I can't take the average of an empty list.")
    return divide(total_of(items), len(items))


def smallest_of(items):
    items = list(items)
    if not items:
        raise MissingValue("An empty list has no smallest item.")
    return min(items)


def largest_of(items):
    items = list(items)
    if not items:
        raise MissingValue("An empty list has no largest item.")
    return max(items)


def first_of(items):
    if isinstance(items, _deque):
        if not items:
            raise MissingValue("An empty queue has no first item.")
        return items[0]
    items = list(items)
    if not items:
        raise MissingValue("An empty list has no first item.")
    return items[0]


def last_of(items):
    if isinstance(items, _deque):
        if not items:
            raise MissingValue("An empty queue has no last item.")
        return items[-1]
    items = list(items)
    if not items:
        raise MissingValue("An empty list has no last item.")
    return items[-1]


def item_at(items, position, *default):
    """Positions start at 1: item 1 is the first item."""
    if not isinstance(position, int) or isinstance(position, bool):
        raise KindMismatch("A position in a list is a whole number, not %s." % _describe(position))
    if 1 <= position <= len(items):
        return items[position - 1]
    if default:
        return default[0]
    raise MissingValue("There is no item %d: the %s." % (position, _size(items)))


def _size(items):
    n = len(items)
    return "%s has %d %s%s" % (("text", n, "letter", "" if n == 1 else "s") if isinstance(items, str) else ("queue" if isinstance(items, _deque) else "list", n, "item", "" if n == 1 else "s"))


def index_in(c, i):
    """xs at index i: i counted from 0, checked against xs, then the position (i + 1) the lookup takes."""
    if not isinstance(i, int) or isinstance(i, bool):
        raise KindMismatch("An index is a whole number, not %s." % _describe(i))
    if not isinstance(c, (list, tuple, str, _deque)) or 0 <= i < len(c):
        return i + 1
    what = ("text", "letter") if isinstance(c, str) else ("queue" if isinstance(c, _deque) else "list", "item")
    n = len(c)
    if n == 0:
        raise MissingValue("There is no index %d: the %s is empty." % (i, what[0]))
    raise MissingValue("There is no index %d: the %s has %d %s%s (indexes 0 to %d)." % (i, what[0], n, what[1], "" if n == 1 else "s", n - 1))


def set_item(items, position, value):
    item_at(items, position)
    items[position - 1] = value


def set_entry(container, key, value):
    """Set an entry when the kind is not known in advance: a list position (from 1) or a map key."""
    if isinstance(container, list):
        set_item(container, key, value)
    elif isinstance(container, dict):
        container[_key_to_keep(container, key)] = value
    elif container is None:
        raise MissingValue("This value is nothing, so it has no entry for %s." % show(key))
    else:
        raise KindMismatch("%s has no entries that can be changed." % _describe(container))


def entry(container, key, *default):
    if isinstance(container, (list, tuple, str, _deque)):
        return item_at(container, key, *default)
    if isinstance(container, dict):
        key = keyed(key)
        kept = _key_found(container, key)
        if kept is not _NO_KEY:
            return container[kept]
        if default:
            return default[0]
        raise MissingValue("There is no entry for %s." % show(key))
    if container is None:
        raise MissingValue("This value is nothing, so it has no entry for %s." % show(key))
    raise KindMismatch("%s has no entries." % _describe(container))


def _field_names(key):
    yield key
    yield key.replace(" ", "_")
    yield key.lower()
    yield key.lower().replace(" ", "_")
    yield key.lower().replace(" ", "_") + "_"


def _date_for(v, what):
    if not isinstance(v, date):
        raise KindMismatch("%s, but this is %s." % (what, _describe(v)))
    return v


def moved_date(n, step, way, start):
    """3 days after due. A month or a year later is the same day of the month, or the month's last day when it is shorter."""
    what = '"%ss %s"' % (step, way)
    _whole_for(n, what + " moves by")
    _date_for(start, what + " needs a date")
    by = -n if way == "before" else n
    try:
        if step in ("day", "week"):
            return date.fromordinal(start.toordinal() + by * (7 if step == "week" else 1))
        year, month = divmod(start.year * 12 + start.month - 1 + by * (12 if step == "year" else 1), 12)
        leap = (year % 4 == 0 and year % 100 != 0) or year % 400 == 0
        last = (31, 29 if leap else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)[month]
        return date(year, month + 1, min(start.day, last))
    except (ValueError, OverflowError):
        raise ConversionFailed("%s %s %s %s is outside the calendar (the years 1 to 9999)." % (n, step if n == 1 else step + "s", way, start.isoformat())) from None


def days_from(start, end):
    """days from start to due: below 0 when due is earlier."""
    what = '"days from \u2026 to \u2026" needs two dates'
    return _date_for(end, what).toordinal() - _date_for(start, what).toordinal()


def get_field(obj, key):
    """A field read from a value whose kind is not known in advance (a CSV row, a value from Python)."""
    if isinstance(obj, date) and key.lower() in ("day", "month", "year", "weekday"):
        return ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")[obj.weekday()] if key.lower() == "weekday" else getattr(obj, key.lower())
    if obj is None:
        raise MissingValue("This value is nothing, so it has no %s." % key)
    if isinstance(obj, dict):
        for k in _field_names(key):
            if k in obj:
                return obj[k]
        lowered = {str(k).strip().lower(): v for k, v in obj.items()}
        if key.lower() in lowered:
            return lowered[key.lower()]
        raise MissingValue('There is no field "%s". Fields here: %s.' % (key, ", ".join(str(k) for k in obj)))
    for k in _field_names(key):
        if hasattr(obj, k):
            return getattr(obj, k)
    raise MissingValue('%s has no field "%s".' % (_describe(obj), key))


def set_field(obj, key, value):
    if isinstance(obj, dict):
        obj[key] = value
        return
    for k in _field_names(key):
        if hasattr(obj, k):
            if k == "which" and hasattr(type(obj), "__thunder_alts__"):
                raise KindMismatch("Which alternative a %s is can't be changed." % type(obj).__name__)
            setattr(obj, k, value)
            return
    raise MissingValue('%s has no field "%s".' % (_describe(obj), key))


def add_to(target, value):
    if isinstance(target, (list, _deque)):
        target.append(value)
        return target
    if isinstance(target, ThunderSet):
        target[_key_to_keep(target, value)] = True
        return target
    return num(target) + num(value)


def remove_from(target, value):
    if isinstance(target, dict):
        value = keyed(value)
        kept = _key_found(target, value)
        if kept is _NO_KEY:
            raise MissingValue(("%s is not in the set, so it can't be removed." if isinstance(target, ThunderSet) else "There is no entry for %s to remove.") % show(value))
        del target[kept]
        return
    at = next((i for i, y in enumerate(target) if y is value or same_as(y, value)), -1)
    if at < 0:
        raise MissingValue("%s is not in the list, so it can't be removed." % show(value))
    del target[at]


def pairs_of(container):
    if isinstance(container, dict) and not isinstance(container, ThunderSet):
        return list(container.items())
    return list(container)


def read_file(path):
    try:
        with open(path, encoding="utf-8") as f:
            return f.read()
    except FileNotFoundError:
        raise MissingValue('There is no file "%s" (looked in the folder the program runs in).' % path) from None
    except IsADirectoryError:
        raise MissingValue('"%s" is a folder, not a file. Read a file inside it, like "%s/name.txt".' % (path, path.rstrip("/\\"))) from None


# ---------------------------------------------------------------- files opened in a block

class OpenFile:
    """Open file "log.txt" to write as log: ... Closed once: by Close, by who it was handed to, or at the end."""

    def __init__(self, path, file):
        self.path, self.file, self.open = path, file, True

    def use(self):
        if not self.open:
            raise KindMismatch('The file "%s" is already closed.' % self.path)
        return self.file


def open_file(path, mode):
    if not isinstance(path, str):
        raise TypeError("expected str, bytes or os.PathLike object, not %s" % ("NoneType" if path is None else "object"))
    try:
        return OpenFile(path, open(path, "rb") if mode == "read" else open(path, "wb", buffering=0))
    except FileNotFoundError:
        raise MissingValue(('There is no file "%s" (looked in the folder the program runs in).' if mode == "read" else '"%s" can\'t be written: there is no such folder.') % path) from None
    except IsADirectoryError:
        raise MissingValue(('"%s" is a folder, not a file. Read a file inside it, like "%s/name.txt".' % (path, path.rstrip("/\\"))) if mode == "read" else ('"%s" is a folder, so it can\'t be written as a file.' % path)) from None


def next_line(f):
    line = f.use().readline()
    if not line:
        return None
    text = line.decode("utf-8", "replace")
    text = text[:-1] if text.endswith("\n") else text
    return text[:-1] if text.endswith("\r") else text


def write_line(f, value):
    data = (show(value) + "\n").encode("utf-8")
    file = f.use()
    while data:
        data = data[file.write(data):]


def close_file(f):
    file = f.use()
    f.open = False
    file.close()


def open_library(v):
    """Open sqlite.connect("shop.db") as shop: what a library opened. It has to have a way to close, or be
    a Python block ("with"), like a transaction: saved at the end, undone when a line fails."""
    if not callable(getattr(v, "close", None)) and not _is_block(v):
        raise ThunderError("This can't be opened for a block: %s has nothing that closes it. Use Set instead." % ("nothing" if v is None else "a " + type(v).__name__))
    return v


def _is_block(v):
    return not callable(getattr(v, "close", None)) and hasattr(type(v), "__enter__") and hasattr(type(v), "__exit__")


class closed_after:
    """with closed_after(f): the file is closed once, however the block ends. A problem inside is the one told."""

    def __init__(self, file):
        self.file = file

    def __enter__(self):
        return self.file.__enter__() if _is_block(self.file) else self.file

    def __exit__(self, kind, problem, trace):
        if _is_block(self.file):
            self.file.__exit__(kind, problem, trace)
            return False
        if not isinstance(self.file, OpenFile) or self.file.open:
            try:
                if isinstance(self.file, OpenFile):
                    close_file(self.file)
                else:
                    self.file.close()
            except Exception:
                if kind is None:
                    raise
        return False


# ---------------------------------------------------------------- parts of lists, sets, whole-number work

class ListKey(list):
    """A list used as a map key or kept in a set: compared by what is in it, and kept as it was then."""

    def __init__(self, items):
        super().__init__(keyed(x) for x in items)
        self._hash = hash(tuple(self))

    def __hash__(self):
        return self._hash


def keyed(v):
    """What a map or set uses to find v (a Python list can't be a key)."""
    return ListKey(v) if isinstance(v, (list, tuple)) and not isinstance(v, ListKey) else v


# Yes/no is not a number. Python says it is (True == 1, and they are one key of a dict), so equality and keys are
# checked here wherever a yes/no value could meet a number.

def same_as(a, b):
    """a is b, as Thunder means it: Python's ==, except that yes/no equals only yes/no."""
    if a is b:
        return True
    ta, tb = type(a), type(b)
    if ta is bool or tb is bool:
        return False
    if ta is str or tb is str or ta is int or tb is int:
        return a == b
    if isinstance(a, (list, tuple)) and isinstance(b, (list, tuple)):
        return isinstance(a, tuple) == isinstance(b, tuple) and len(a) == len(b) and all(x is y or same_as(x, y) for x, y in zip(a, b))
    if isinstance(a, _deque) or isinstance(b, _deque):
        return isinstance(a, _deque) and isinstance(b, _deque) and len(a) == len(b) and all(x is y or same_as(x, y) for x, y in zip(a, b))
    if isinstance(a, dict) and isinstance(b, dict):
        return isinstance(a, ThunderSet) == isinstance(b, ThunderSet) and len(a) == len(b) and all(_key_found(b, k) is not _NO_KEY and same_as(v, b[k]) for k, v in a.items())
    if is_dataclass(a) and not isinstance(a, type) and type(a) is type(b):
        return all(same_as(getattr(a, f.name), getattr(b, f.name)) for f in fields(a))
    return a == b


def is_in(x, container):
    """x is in a list, a set, a map (as a key), or text."""
    if isinstance(container, dict):
        return _key_found(container, keyed(x)) is not _NO_KEY
    if isinstance(container, (list, tuple, _deque)):
        return any(y is x or same_as(y, x) for y in container)
    return x in container


_NO_KEY = object()


class _Probe:
    """Finds the key a dict holds where Python finds the key asked for: the dict asks each candidate whether it equals this."""

    __slots__ = ("key", "kept")

    def __init__(self, key):
        self.key = key
        self.kept = _NO_KEY

    def __hash__(self):
        return hash(self.key)

    def __eq__(self, other):
        if other == self.key:
            self.kept = other
            return True
        return False


def _key_alike(a, b):
    """Whether two keys Python counts as one are one key in Thunder too: not when just one of them is yes/no."""
    if a is True or a is False or b is True or b is False:
        return type(a) is type(b)
    if isinstance(a, (list, tuple)):
        return all(_key_alike(x, y) for x, y in zip(a, b))
    return True


def _key_kept(container, key):
    """The key the map or set holds where Python finds the key asked for, or _NO_KEY. Asked only where yes/no could meet a number."""
    if key not in container:
        return _NO_KEY
    t = type(key)
    if t is bool or t is int or t is Decimal:
        probe = _Probe(key)
        if probe in container and probe.kept is not _NO_KEY:
            return probe.kept
    return next(k for k in container if k == key)


def _may_differ(key):
    t = type(key)
    return t is bool or (t is int and (key == 0 or key == 1)) or t is Decimal or isinstance(key, (list, tuple))


def _key_found(container, key):
    """The key as the map or set holds it, or _NO_KEY when it has none: true does not find the key 1."""
    if not _may_differ(key):
        return key if key in container else _NO_KEY
    kept = _key_kept(container, key)
    return kept if kept is _NO_KEY or _key_alike(kept, key) else _NO_KEY


def _key_to_keep(container, key):
    """The key to keep a value under. Yes and 1 (or no and 0) can't both be keys: Python can't keep them apart there."""
    key = keyed(key)
    if _may_differ(key):
        kept = _key_kept(container, key)
        if kept is not _NO_KEY and not _key_alike(kept, key):
            if isinstance(container, ThunderSet):
                raise KindMismatch("This set already holds %s, so %s can't be in it too. Keep yes/no and numbers in separate sets." % (show(kept), show(key)))
            raise KindMismatch("This map already has the key %s, so %s can't be a key in it too. Keep yes/no and numbers in separate maps." % (show(kept), show(key)))
    return key


def map_of(*pairs):
    """A map written out, where a key could be yes/no next to a number: {key: value, ...} with each key checked."""
    out = {}
    for k, v in pairs:
        out[_key_to_keep(out, k)] = v
    return out


class ThunderSet(dict):
    """A set: each item once, in the order they were added."""

    def __eq__(self, other):
        return isinstance(other, ThunderSet) and dict.__eq__(self, other)

    def __ne__(self, other):
        return not self == other

    __hash__ = None


def _whole_for(v, what):
    if not isinstance(v, int) or isinstance(v, bool):
        raise KindMismatch("%s a whole number, not %s." % (what, _describe(v)))
    return v


def _changeable(v, what):
    if not isinstance(v, list):
        raise KindMismatch("%s a list, but it is %s." % (what, _describe(v)))
    return v


def _sliced(v, start, end, what):
    if not isinstance(v, (list, tuple, str)):
        raise KindMismatch("%s a list or text, but it is %s." % (what, _describe(v)))
    start = max(start, 1)
    end = len(v) if end is None else min(end, len(v))
    part = v[start - 1:end] if end >= start else v[:0]
    return part if isinstance(v, str) else list(part)


def items_between(start, end, v):
    """Items start to end of v, positions from 1; what is not there is left out."""
    what = '"items \u2026 to \u2026 of"'
    return _sliced(v, _whole_for(start, what + " starts at"), None if end is None else _whole_for(end, what + " ends at"), what + " needs")


def first_items(n, v):
    return _sliced(v, 1, _whole_for(n, '"the first \u2026 of" takes'), '"the first \u2026 of" needs')


def last_items(n, v):
    _whole_for(n, '"the last \u2026 of" takes')
    if not isinstance(v, (list, tuple, str)):
        _sliced(v, 1, None, '"the last \u2026 of" needs')
    return _sliced(v, len(v) - n + 1 if n > 0 else 1, None if n > 0 else 0, '"the last \u2026 of" needs')


def items_reversed(v):
    return v[::-1] if isinstance(v, str) else list(v)[::-1]


def items_numbered(v, start):
    _whole_for(start, '"numbered from" starts at')
    return [[i, x] for i, x in enumerate(v, start)]


def items_paired(a, b):
    return [[x, y] for x, y in zip(a, b)]


def whole_numbers(start, end, step, down):
    for v in (start, end, step):
        _whole_for(v, '"from \u2026 to \u2026 by" counts with')
    if step < 1:
        raise KindMismatch('"by" needs a whole number of at least 1, not %d.' % step)
    return list(range(start, end - 1, -step) if down else range(start, end + 1, step))


def _taking(v, which):
    if isinstance(v, _deque):
        if which not in ("first", "last"):
            raise KindMismatch("A queue gives its first or its last item, not its %s: take it from a list (\u2026 as a list)." % which)
        if not v:
            raise MissingValue("The queue is empty, so there is no %s item to take." % which)
        return v
    if not isinstance(v, ThunderSet):
        _changeable(v, "Items are taken from")
    if not v:
        raise MissingValue("The list is empty, so there is no %s item to take." % which)
    return v


def _take(v, x):
    del v[x]
    return x


def take_first(v):
    _taking(v, "first")
    return v.popleft() if isinstance(v, _deque) else _take(v, next(iter(v))) if isinstance(v, dict) else v.pop(0)


def take_last(v):
    _taking(v, "last")
    return _take(v, next(reversed(v))) if isinstance(v, dict) else v.pop()


def take_smallest(v):
    _taking(v, "smallest")
    best = min(v)
    return _take(v, best) if isinstance(v, dict) else v.pop(v.index(best))


def take_largest(v):
    _taking(v, "largest")
    best = max(v)
    return _take(v, best) if isinstance(v, dict) else v.pop(v.index(best))


def take_at(key, v):
    if isinstance(v, dict):
        key = keyed(key)
        kept = _key_found(v, key)
        if kept is _NO_KEY:
            raise MissingValue("There is no entry for %s to take." % show(key))
        return v.pop(kept)
    item_at(_changeable(v, "Items are taken from"), key)
    return v.pop(key - 1)


def insert_at(v, position, x):
    _changeable(v, "Items are inserted into")
    _whole_for(position, "A position in a list is")
    if not 1 <= position <= len(v) + 1:
        raise MissingValue("Nothing can be inserted at %d: the list has %d item%s." % (position, len(v), "" if len(v) == 1 else "s"))
    v.insert(position - 1, x)


def position_of(x, v):
    if isinstance(v, str):
        i = v.find(x) if isinstance(x, str) else -1
    else:
        i = next((i for i, y in enumerate(v) if y is x or same_as(y, x)), -1)
    if i < 0:
        raise MissingValue("%s is not in %s, so it has no position." % (show(x), "the text" if isinstance(v, str) else "the list"))
    return i + 1


def count_in(x, v):
    return v.count(_text(x, '"the count of \u2026 in" a text')) if isinstance(v, str) else sum(1 for y in v if y is x or same_as(y, x))


# A list in heap order, the binary search, and counting every item in one pass. Heap order is Python's own heapq, so
# the list holds its items in the places every other target puts them; the search is Python's bisect.


def _heap_list(v):
    return _changeable(v, "Heap order is kept in")


def heap_add(v, x):
    heapq.heappush(_heap_list(v), x)


def take_heap(v):
    if not _heap_list(v):
        raise MissingValue("The list is empty, so there is no smallest item to take.")
    return heapq.heappop(v)


def heap_order(v):
    heapq.heapify(_heap_list(v))


def take_heap_after(v, x):
    return heapq.heappushpop(_heap_list(v), x)


def take_heap_before(v, x):
    if not _heap_list(v):
        raise MissingValue("The list is empty, so there is no smallest item to take.")
    return heapq.heapreplace(v, x)


def _searched(v):
    if not isinstance(v, (list, tuple)):
        raise KindMismatch("A sorted list is searched, but this is %s." % _describe(v))
    return v


def count_below(x, v):
    return bisect.bisect_left(_searched(v), x)


def count_at_most(x, v):
    return bisect.bisect_right(_searched(v), x)


def count_each(v):
    if not isinstance(v, (list, tuple, str)):
        raise KindMismatch('"the count of each item in" counts in a list or text, but this is %s.' % _describe(v))
    out = {}
    for x in v:
        key = _key_to_keep(out, x)
        out[key] = out.get(key, 0) + 1
    return out


def queue_of(items):
    """a queue of xs: the items of a list (or a set, the keys of a map, the letters of a text, another queue), first one at the front."""
    if not isinstance(items, (list, tuple, str, dict, _deque)):
        raise TypeError("'%s' object is not iterable" % type(items).__name__)
    return _deque(items)


def add_front(v, x):
    """Add x to the front of q."""
    if not isinstance(v, _deque):
        raise KindMismatch("Only a queue takes an item at its front (for a list: Insert x at 1 in the list): this needs a queue, but it is %s." % _describe(v))
    v.appendleft(x)


def set_of(items):
    out = ThunderSet()
    for x in items:
        out[_key_to_keep(out, x)] = True
    return out


def map_from(pairs):
    out = {}
    for pair in pairs_of(pairs):
        k, v = pair
        out[_key_to_keep(out, k)] = v
    return out


def unpacked(v, n):
    if not isinstance(v, (list, tuple, str)):
        raise KindMismatch("%d names need a list of %d items, but this is %s." % (n, n, _describe(v)))
    if len(v) != n:
        raise MissingValue("%d names need a list of %d items, but this one has %d." % (n, n, len(v)))
    return list(v)


def sorted_by(items, keys, descending):
    return [x for _, x in sorted(zip(keys, items), key=lambda pair: pair[0], reverse=descending)]


def sort_keyed(items, keys, descending):
    _changeable(items, "Only a list can be sorted: this needs")
    items[:] = sorted_by(items, keys, descending)


def to_power(a, b):
    _whole_for(b, 'The power in "**" is')
    if isinstance(a, int) and not isinstance(a, bool):
        return a ** b if b >= 0 else divide(1, a ** -b)
    out, x, n = Decimal(1), _decimal(a), abs(b)
    while n:
        if n & 1:
            out = out * x
        n >>= 1
        if n:
            x = x * x
    return out if b >= 0 else divide(1, out)


def whole_part(v):
    """The whole part of 3.7 is 3, and of -3.7 is -3: what is after the point is dropped."""
    if not _is_number(v):
        raise KindMismatch('"the whole part of" needs a number, but it is %s.' % _describe(v))
    if isinstance(v, Decimal) and v.is_infinite():
        raise KindMismatch("Infinity has no whole part.")
    return int(v)


_BITS = "Work on bits needs"


def bits_and(a, b):
    return _whole_for(a, _BITS) & _whole_for(b, _BITS)


def bits_or(a, b):
    return _whole_for(a, _BITS) | _whole_for(b, _BITS)


def bits_xor(a, b):
    return _whole_for(a, _BITS) ^ _whole_for(b, _BITS)


def _places_moved(n):
    if _whole_for(n, _BITS) < 0:
        raise KindMismatch("Bits are shifted by a whole number of at least 0, not %d." % n)
    return n


def shifted_left(a, n):
    return _whole_for(a, _BITS) << _places_moved(n)


def shifted_right(a, n):
    return _whole_for(a, _BITS) >> _places_moved(n)


def _copyable(v):
    return isinstance(v, (list, dict, _deque)) or (is_dataclass(v) and not isinstance(v, type))


def _copy_shell(v):
    """A new list, map, set, or record of v's own kind, emptied (a record keeps its fields until they are filled)."""
    c = _copy.copy(v)
    if isinstance(c, list):
        del c[:]
    elif isinstance(c, (dict, _deque)):
        c.clear()
    return c


_LN10_120 = 2302585092994045684017991454684364207601101488628772976033327900967572609677352480235997205089598298341967784042286248633


def _tdiv(a, b):
    """Whole-number division toward zero, as the other languages divide."""
    q = abs(a) // abs(b)
    return -q if (a < 0) != (b < 0) else q


def exp(v):
    """e to the power of x, as Decimal(x).exp() gives it (28 digits), in the same whole-number steps as every runtime.
    Below -1000000 the answer is 0 (math.exp gives 0.0 already below -745); above 1000000 it stops."""
    x = _decimal(v)
    if x.is_infinite():
        raise KindMismatch("Infinity has no power of e.")
    if x == 0:
        return Decimal(1)
    sign, digits, e = x.as_tuple()
    c = int("".join(map(str, digits)))
    big_x = (c * 10 ** (e + 120) if e >= -120 else c // 10 ** (-e - 120)) * (-1 if sign else 1)
    limit = 1000000 * 10 ** 120
    if big_x < -limit:
        return Decimal(0)
    if big_x > limit:
        raise KindMismatch("e to the power of a number above 1000000 is too large to work out.")
    twice = 2 * big_x
    q = _tdiv(twice + _LN10_120 if twice >= 0 else twice - _LN10_120, 2 * _LN10_120)
    s = 10 ** 80
    r = _tdiv(big_x - q * _LN10_120, 10 ** 40)
    total, term, i = s, s, 1
    while term != 0:
        term = _tdiv(term * r, i * s)
        total += term
        i += 1
    with localcontext() as ctx:
        ctx.prec = 28
        ctx.rounding = ROUND_HALF_EVEN
        ctx.Emin, ctx.Emax = -999999999, 999999999
        return +Decimal((0, tuple(int(d) for d in str(total)), q - 80))


def copy_of(v):
    """a copy of x: a new list, map, set, or record holding the same items (a list inside it is still shared)."""
    return _copy.copy(v) if _copyable(v) else v


def full_copy_of(v):
    """a full copy of x: every list, map, set, and record inside copied too, one table per copy (a row in the grid
    twice is one new row twice; a list that holds itself becomes a new one that holds itself). No deep calls."""
    if not _copyable(v):
        return v
    made, todo = {}, []

    def copied(x):
        if not _copyable(x):
            return x
        c = made.get(id(x))
        if c is None:
            c = _copy_shell(x)
            made[id(x)] = c
            todo.append((x, c))
        return c

    top = copied(v)
    while todo:
        a, b = todo.pop()
        if isinstance(a, (list, _deque)):
            b.extend(copied(x) for x in a)
        elif isinstance(a, dict):
            for k, x in a.items():
                dict.__setitem__(b, k, copied(x))
        else:
            for f in fields(a):
                object.__setattr__(b, f.name, copied(getattr(a, f.name)))
    return top


def same_one(a, b):
    """The very same record, list, or map; for other values (numbers, text), the same value."""
    return a is b or (not isinstance(a, (list, dict, _deque)) and not is_dataclass(a) and same_as(a, b))


def is_digit(text):
    return re.fullmatch("[0-9]+", _text(text, '"is a digit"')) is not None


def is_letter(text):
    return _text(text, '"is a letter"').isalpha()


def code_of(text):
    if len(_text(text, '"the code of"')) != 1:
        raise KindMismatch('"the code of" needs one letter, but it is %s.' % _describe(text))
    return ord(text)


def character_of(code):
    if not isinstance(code, int) or isinstance(code, bool) or not 0 <= code <= 1114111 or 55296 <= code <= 57343:
        raise KindMismatch("\"the character of\" needs a letter's number, but it is %s." % _describe(code))
    return chr(code)


def binary_text(n):
    if not isinstance(n, int) or isinstance(n, bool):
        raise KindMismatch('"the binary text of" needs a whole number, but it is %s.' % _describe(n))
    return format(n, "b")


def gcd_of(items):
    result = 0
    for x in list(items):
        if not isinstance(x, int) or isinstance(x, bool):
            raise KindMismatch('"the greatest common divisor of" needs whole numbers, but one is %s.' % _describe(x))
        x = abs(x)
        while x:
            result, x = x, result % x
    return result


# ---------------------------------------------------------------- rules and tests

def never(broken, text, rule=0, value=None):
    """A Never rule: raise RuleBroken when the forbidden thing has happened."""
    if broken:
        raise RuleBroken("%s (the rule on line %d), but the value is %s." % (text, rule, show(value)))



def expect_true(ok, text):
    if ok is not True:
        raise ExpectationFailed("%s, but it was not true." % text)


_CHECKS = {
    "is": lambda a, b: same_as(a, b),
    "is not": lambda a, b: not same_as(a, b),
    "at least": lambda a, b: a >= b,
    "at most": lambda a, b: a <= b,
    "more than": lambda a, b: a > b,
    "less than": lambda a, b: a < b,
    "nothing": lambda a, b: a is None,
    "not nothing": lambda a, b: a is not None,
    "empty": lambda a, b: len(a) == 0,
    "positive": lambda a, b: a > 0,
    "negative": lambda a, b: a < 0,
    "zero": lambda a, b: same_as(a, 0),
    "between": lambda a, b: b[0] <= a <= b[1],
    "in": lambda a, b: is_in(a, b),
    "contains": lambda a, b: is_in(b, a),
}


def expect_value(actual, check, expected, text):
    negate = check.startswith("not ") and check not in _CHECKS
    ok = _CHECKS[check[4:] if negate else check](actual, expected)
    if negate:
        ok = not ok
    if not ok:
        raise ExpectationFailed("%s, but it was %s." % (text, show(actual)))


@contextmanager
def expect_failure(text, message=None):
    try:
        yield
    except Exception as e:
        if message is not None and message not in explain(e):
            raise ExpectationFailed('%s, but it failed with "%s".' % (text, explain(e))) from None
        return
    raise ExpectationFailed("%s, but it did not fail." % text)


# ---------------------------------------------------------------- errors in Thunder words

def _unset_name(error):
    """A name in the program read before any line set it: Python's own error for it, raised on a generated line."""
    if not isinstance(error, NameError) or not error.__traceback__:
        return None
    name = re.search(r"'(\w+)'", str(error))
    frames = traceback.extract_tb(error.__traceback__)
    return name.group(1).replace("_", " ").strip() if name and frames and _source_of(frames[-1].filename) else None


def explain(error):
    """The error as a sentence a person can act on."""
    if isinstance(error, ThunderError):
        return str(error)
    if isinstance(error, (ZeroDivisionError, DivisionByZero)):
        return "You divided by zero."
    if isinstance(error, InvalidOperation):
        return "This calculation has no answer (for example, zero divided by zero)."
    if isinstance(error, KeyError):
        return "There is no entry for %s." % show(error.args[0] if error.args else None)
    if isinstance(error, (TypeError, AttributeError)) and "NoneType" in str(error):
        return "A value was nothing where a value was needed."
    if isinstance(error, TypeError):
        return "Values of different kinds were mixed (%s)." % error
    if isinstance(error, RecursionError):
        return "A function called itself too deeply (more than 997 calls inside each other), so it was stopped. Check that it has a step that answers without calling itself and that each call comes closer to it, or use a loop (Repeat, For each) for a long count."
    unset = _unset_name(error)
    if unset is not None:
        return '"%s" has no value here: the line that sets it has not run.' % unset
    if isinstance(error, FileNotFoundError):
        return "There is no file %s." % error.filename
    return "%s: %s" % (type(error).__name__, error)


def _code(error):
    if isinstance(error, ThunderError):
        return error.code
    if isinstance(error, (ZeroDivisionError, DivisionByZero)):
        return "TC501"
    if isinstance(error, (TypeError, AttributeError)) and "NoneType" in str(error):
        return "TC502"
    if isinstance(error, KeyError):
        return "TC503"
    if isinstance(error, TypeError):
        return "TC506"
    if isinstance(error, RecursionError):
        return "TC512"
    if _unset_name(error) is not None:
        return "TC503"
    return "TC508"


_MARK = re.compile(r"#\s*thunder:(\d+)\s*$")
_SOURCE = re.compile(r"^# Generated by the Thunder compiler from (.+)\.$")


def _source_of(filename):
    first = linecache.getline(filename, 1).strip()
    m = _SOURCE.match(first)
    return m.group(1) if m else None


def thunder_place(tb):
    """(thunder file, line, from_python): the innermost generated line the error passed through."""
    frames = traceback.extract_tb(tb)
    innermost_generated = None
    for i in range(len(frames) - 1, -1, -1):
        f = frames[i]
        if f.name == "__setattr__":
            continue
        src = _source_of(f.filename)
        if not src:
            continue
        m = _MARK.search(linecache.getline(f.filename, f.lineno).rstrip())
        if m:
            innermost_generated = (src, int(m.group(1)), i)
            break
    if not innermost_generated:
        return None, None, False
    src, line, i = innermost_generated
    outside = frames[i + 1:]
    from_python = any(_source_of(f.filename) is None and not f.filename.endswith("thunder_runtime.py") and f.filename != "<string>" for f in outside)
    return src, line, from_python


def _callers(tb):
    """The Thunder lines that led to the error, outermost first (where each function was called from)."""
    lines = []
    for f in traceback.extract_tb(tb):
        if f.name in ("__setattr__", "run", "run_tests") or not _source_of(f.filename):
            continue
        m = _MARK.search(linecache.getline(f.filename, f.lineno).rstrip())
        if m:
            lines.append(int(m.group(1)))
    return lines[:-1]


def _caller_chain(lines):
    """"line 3, 998 times over, then line 5": a run of three or more of one line is said once."""
    parts, i = [], 0
    while i < len(lines):
        j = i
        while j < len(lines) and lines[j] == lines[i]:
            j += 1
        if j - i >= 3:
            parts.append("line %s, %d times over" % (lines[i], j - i))
        else:
            parts.extend("line %s" % n for n in lines[i:j])
        i = j
    return ", then ".join(parts)


def describe_error(error):
    placed = getattr(error, "thunder_where", None)  # a stored list's file: its Store line
    src, line, from_python = (*placed, False) if placed else thunder_place(error.__traceback__)
    message = explain(error)
    code = _code(error)
    # Any error Thunder has no words for came from Python code reached through "Use" (TC508), even when that
    # code is built into Python and leaves no Python frame of its own (math.sqrt(-1)).
    if (from_python or code == "TC508") and not isinstance(error, ThunderError):
        message = "Python code used by this line failed: " + message
        code = "TC508"
    where = "%s, line %d" % (src, line) if src else "In the program"
    callers = _callers(error.__traceback__)
    if callers and src:
        where += " (reached from %s)" % _caller_chain(list(reversed(callers)))
    return "%s: %s  [%s]" % (where, message, code)


# ── Stored lists (Store habits as a list of Habit): data/<name>.json, the format of store-format.mjs ─────────────
_STORES = []
_STORE_KINDS = {"whole": "a whole number", "number": "a number", "money": "money", "text": "text", "bool": "yes or no", "date": "a date"}


def new_store(source, line, name, cls, kinds):
    """A stored list: empty until the program starts (run fills it), saved when the program finishes well.
    A file it can't read is reported at its Store line (source, line), as on the Thunder engine and TypeScript."""
    items = []
    _STORES.append((source, line, name, cls, kinds, items))
    return items


_JS_SPACE = "\t\n\v\f\r                  　﻿"
_DECIMAL_TEXT = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?")
_WHOLE_TEXT = re.compile(r"-?[0-9]+")
_GROUPED = re.compile(r"-?[0-9]{1,3}(?:,[0-9]{3})+\.[0-9]{2,}")  # how 2.0.0 saved money of $1,000 or more
_DATE_TEXT = re.compile(r"([0-9]{4})-?([0-9]{2})-?([0-9]{2})")
_LONE = re.compile("[\ud800-\udfff]")


def _exact(text):
    """Decimal text as an exact number, or None (NaN and Infinity are not numbers)."""
    text = text.strip(_JS_SPACE).replace("_", "")
    if not _DECIMAL_TEXT.fullmatch(text):
        return None
    try:
        d = Decimal(text)
    except InvalidOperation:
        return None
    return d


def _fits(d, has):
    """Whether a number's size in digits is one a program can work with: less from outside than from its own files."""
    most = 999999 if has == "the file has" else 9999
    return isinstance(d, Decimal) and abs(d.as_tuple().exponent) <= most and abs(d.adjusted()) <= most


def _exact_date(text):
    m = _DATE_TEXT.fullmatch(text)
    if not m:
        return None
    try:
        return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    except ValueError:
        return None


def _json_string(text):
    """A JSON string written as JavaScript writes it: half a surrogate pair is escaped, other text is kept."""
    return _LONE.sub(lambda m: "\\u%04x" % ord(m.group()), json.dumps(text, ensure_ascii=False))


def _read_data(text):
    """JSON from outside the program (a file, a request, a service): as _read_json, and not nested too deeply."""
    try:
        value = _read_json(text)
    except RecursionError:
        raise ValueError("it is nested too deeply") from None
    depth = most = 0
    for m in re.finditer(r'"(?:\\.|[^"\\])*"|[\[\]{}]', text):
        if m.group() in "[{":
            depth += 1
            most = max(most, depth)
        elif m.group() in "]}":
            depth -= 1
    if most > 500:
        raise ValueError("it is nested too deeply")
    return value


class _NotJson(Exception):
    pass


def _bad_constant(name):
    raise _NotJson(name)


def _read_json(text):
    """JSON text as Thunder values, its numbers exactly as they are written. A ValueError says why it is not JSON."""
    try:
        return json.loads(text, parse_float=_json_number, parse_constant=_bad_constant)
    except _NotJson:  # NaN and Infinity, which Python reads and JSON does not have: say where the first one is
        for m in re.finditer(r'"(?:\\.|[^"\\])*"|-?Infinity|NaN', text):
            if not m.group().startswith('"'):
                raise json.JSONDecodeError("Expecting value", text, m.start()) from None
        raise ValueError("it has a value JSON does not have") from None


def _json_number(text):
    try:
        d = Decimal(text)
    except InvalidOperation:
        d = None
    if not _fits(d, "the file has"):
        raise ValueError("a number is too large")
    return d


def _shown_json(x):
    """A value read from JSON, shown as JSON again."""
    if isinstance(x, str):
        return _json_string(x)
    if isinstance(x, list):
        return "[%s]" % ", ".join(_shown_json(y) for y in x)
    if isinstance(x, dict):
        return "{%s}" % ", ".join("%s: %s" % (_json_string(k), _shown_json(y)) for k, y in x.items())
    if x is None or isinstance(x, bool):
        return json.dumps(x)
    return str(x)


def _money_text(amount):
    """Money as the amount, exact and never grouped: 1500.00, -0.005."""
    text = format(amount, "f")
    if amount == 0:
        text = text.lstrip("-")
    whole, dot, part = text.partition(".")
    return "%s.%s" % (whole, part.ljust(2, "0"))


def _whole_json(n):
    return str(n) if -(2 ** 53 - 1) <= n <= 2 ** 53 - 1 else '"%d"' % n


def _store_encode(v, kind, where):
    """A field's value as JSON, written by its kind. A value that does not fit its field is refused."""
    if kind.startswith("?"):
        return "null" if v is None else _store_encode(v, kind[1:], where)
    if kind == "whole":
        if isinstance(v, int) and not isinstance(v, bool):
            return _whole_json(v)
        if isinstance(v, Decimal) and v == v.to_integral_value():
            return _whole_json(int(v))
    elif kind == "number":
        if _is_number(v):
            return '"%s"' % v
    elif kind == "money":
        if isinstance(v, Money):
            return '"%s"' % _money_text(v.amount)
        if _is_number(v):
            return '"%s"' % _money_text(_decimal(v))
    elif kind == "date":
        if isinstance(v, str):
            v = _exact_date(v) or v
        if isinstance(v, date):
            return '"%s"' % v.isoformat()
    elif kind == "bool":
        if isinstance(v, bool):
            return "true" if v else "false"
    elif isinstance(v, str):
        return _json_string(v)
    raise ConversionFailed("%s should be %s, but it is %s." % (where, _STORE_KINDS.get(kind, "a value"), _describe(v)))


def _store_decode(x, kind, where, has="the file has"):
    if isinstance(kind, tuple):  # in an answer: a record inside it, or a list of them, or one that may be missing
        if kind[0] == "?":
            return None if x is None else _store_decode(x, kind[1], where, has)
        if kind[0] != "[":
            return _record_from(x, kind[0], kind[1], where, has)
        if not isinstance(x, list):
            raise ConversionFailed("%s should be a list, written [ … ], but %s %s." % (where, has, _shown_json(x)))
        return [_store_decode(y, kind[1], "%s, item %d" % (where, i + 1), has) for i, y in enumerate(x)]
    if kind.startswith("?"):
        return None if x is None else _store_decode(x, kind[1:], where, has)
    if kind.startswith("["):  # only in what another program sent: a stored record's fields are plain values
        if not isinstance(x, list):
            raise ConversionFailed("%s should be a list, written [ … ], but %s %s." % (where, has, _shown_json(x)))
        return [_store_decode(y, kind[1:], "%s, item %d" % (where, i + 1), has) for i, y in enumerate(x)]

    def bad():
        return ConversionFailed("%s should be %s, but %s %s." % (where, _STORE_KINDS.get(kind, "a value"), has, _shown_json(x)))

    def number(text):
        d = _exact(text)
        if d is None or not _fits(d, has):
            raise bad()
        return d

    whole = isinstance(x, int) and not isinstance(x, bool)
    fits = _fits(x, has)
    if kind == "whole":
        if whole:
            return x
        if isinstance(x, str) and _WHOLE_TEXT.fullmatch(x):
            return int(x)
        if fits and x == x.to_integral_value():
            return int(x)
    elif kind == "number":
        if whole:
            return x
        if isinstance(x, str):
            return int(x) if _WHOLE_TEXT.fullmatch(x) else number(x)
        if fits:
            return int(x) if x == x.to_integral_value() else x
    elif kind == "money":
        if whole or fits:
            return Money(Decimal(x))
        if isinstance(x, str):
            return Money(number(x.replace(",", "") if has != "the request has" and _GROUPED.fullmatch(x) else x))
    elif kind == "text":
        if isinstance(x, str) and not (has == "the request has" and _LONE.search(x)):
            return x
    elif kind == "bool":
        if isinstance(x, bool):
            return x
    elif kind == "date":
        found = _exact_date(x) if isinstance(x, str) else None
        if found is not None:
            return found
    else:
        return x
    raise bad()


def _store_file(name):
    return "data/%s.json" % name


def _fill_stores():
    import os
    for source, line, name, cls, kinds, items in _STORES:
        path = _store_file(name)
        if not os.path.exists(path):
            continue
        try:
            items[:] = _read_store(path, cls, kinds)
        except Exception as error:  # noqa: BLE001 - reported at the Store line
            error.thunder_where = (source, line)
            raise


def _read_store(path, cls, kinds):
    """The records in a store's file; a problem names the item and field."""
    with open(path, encoding="utf-8", newline="") as fh:
        text = fh.read()
    try:
        rows = _read_data(text)
    except json.JSONDecodeError as error:
        error = _comma_too_many(error)
        raise ConversionFailed("%s is not a list Thunder can read (%s (line %d, column %d))." % (path, error.msg, error.lineno, error.colno))
    except ValueError as error:
        raise ConversionFailed("%s is not a list Thunder can read (%s)." % (path, error))
    if not isinstance(rows, list):
        raise ConversionFailed("%s should hold a list, written [ … ]." % path)
    items = []
    for i, row in enumerate(rows):
        item = _record_from(row, cls, kinds, "%s, item %d" % (path, i + 1))
        extra = {k: x for k, x in row.items() if k not in kinds}
        if extra:
            vars(item)["_thunder_extra"] = extra  # kept in the file; the program does not see them
        items.append(item)
    return items


def _sent_name(name):
    """A field's name as it is sent: id, type, filter. (In code it ends with "_", id_, where Python has that word already.)"""
    return name.rstrip("_") or name


def _record_from(row, cls, kinds, where, has="the file has"):
    """A record from a JSON object, each field read by its kind; a problem names where it is and the field."""
    if not isinstance(row, dict):
        raise ConversionFailed("%s should be a record, written { … }." % where)
    given = {}
    for field_name, kind in kinds.items():
        key = field_name if field_name in row or has == "the file has" else _sent_name(field_name)
        if key not in row:
            if kind[0] == "?":
                given[field_name] = None
                continue
            raise ConversionFailed('%s has no "%s".' % (where, key))
        given[field_name] = _store_decode(row[key], kind, '%s, "%s"' % (where, key), has)
    # Which alternative it is, and the fields that alternative has.
    alts = getattr(cls, "__thunder_needs__", None)
    if alts is not None:
        which = given["which"]
        if which not in alts:
            raise ConversionFailed('%s, "which" should be %s, but %s %s.' % (where, " or ".join(alts), has, _json_string(which)))
        for field_name in alts[which]:
            if given[field_name] is None:
                raise ConversionFailed('%s is %s, so it needs "%s".' % (where, which, field_name))
    return cls(**given)


def _json_lines(x, pad):
    """Data read from JSON, written as JavaScript's JSON.stringify(x, null, 2) writes it (numbers as they are held)."""
    if isinstance(x, list) and x:
        return "[\n%s\n%s]" % (",\n".join("%s  %s" % (pad, _json_lines(y, pad + "  ")) for y in x), pad)
    if isinstance(x, dict) and x:
        return "{\n%s\n%s}" % (",\n".join("%s  %s: %s" % (pad, _json_string(k), _json_lines(y, pad + "  ")) for k, y in x.items()), pad)
    return _shown_json(x)


def _store_text(path, cls, kinds, items):
    """A stored list as the text of its file."""
    rows = []
    for i, item in enumerate(items):
        where = "%s, item %d" % (path, i + 1)
        if not is_dataclass(item):
            raise ConversionFailed("%s should be a record, but it is %s." % (where, _describe(item)))
        which = getattr(item, "which", None)
        for f in getattr(cls, "__thunder_needs__", {}).get(which, ()) if isinstance(which, str) else ():
            if getattr(item, f, None) is None:
                raise ConversionFailed('%s, "%s" should have a value, because it is %s, but it is nothing.' % (where, f, which))
        written = ["    %s: %s" % (_json_string(f), _store_encode(getattr(item, f, None), kind, '%s, "%s"' % (where, f))) for f, kind in kinds.items()]
        # Then the fields its file had that the record does not have (_read_store), as they were.
        for f, x in getattr(item, "_thunder_extra", {}).items():
            if f not in kinds:
                written.append("    %s: %s" % (_json_string(f), _json_lines(x, "    ")))
        rows.append("  {\n%s\n  }" % ",\n".join(written) if written else "  {}")
    return "[\n%s\n]\n" % ",\n".join(rows) if rows else "[]\n"


def _save_stores():
    import os
    # Every list is written as text first, so one that can't be saved stops the save before any file is changed.
    texts = []
    for source, line, name, cls, kinds, items in _STORES:
        path = _store_file(name)
        try:
            texts.append((path, _store_text(path, cls, kinds, items)))
        except Exception as error:  # noqa: BLE001 - reported at the Store line
            error.thunder_where = (source, line)
            raise
    for path, text in texts:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path + ".saving", "w", encoding="utf-8", newline="") as fh:
            fh.write(text)
    for path, text in texts:
        os.replace(path + ".saving", path)


def _stores_now():
    """What stored lists hold now: the lists, and everything in them. Gives back a function that puts it all back as it
    was (a request that does not finish well changes nothing)."""
    was, todo = {}, [store[-1] for store in _STORES]
    while todo:
        v = todo.pop()
        if id(v) in was:
            continue
        if isinstance(v, list):
            was[id(v)] = (v, list(v))
            todo.extend(v)
        elif isinstance(v, dict):
            was[id(v)] = (v, dict(v))
            todo.extend(v.values())
        elif isinstance(v, tuple):
            todo.extend(v)
        elif is_dataclass(v) and not isinstance(v, type):
            was[id(v)] = (v, dict(vars(v)))
            todo.extend(vars(v).values())

    def back():
        for v, old in was.values():
            if isinstance(v, list):
                v[:] = old
            else:
                held = v if isinstance(v, dict) else vars(v)  # (a record's rules are not checked again)
                held.clear()
                held.update(old)
    return back


def calling(endpoint, *args):
    """calling POST /habits: an endpoint called directly. When it does not finish well, stored lists are put back, as
    the server does."""
    back = _stores_now()
    sys.setrecursionlimit(sys.getrecursionlimit() + 1)  # this function's own frame is not counted
    try:
        return endpoint(*args)
    except BaseException:
        back()
        raise
    finally:
        sys.setrecursionlimit(sys.getrecursionlimit() - 1)


# ── HTTP (When someone calls GET /habits: and the answer from GET "…"): data in the stored-list format ──────────
class CallFailed(ThunderError):
    code = "TC510"


class SecretMissing(ThunderError):
    code = "TC511"


class Secret:
    """the secret "PAYMENT_KEY": shown, printed, or turned into text by mistake, it reads [secret NAME], never its value."""

    __slots__ = ("name", "_value")

    def __init__(self, name, value):
        object.__setattr__(self, "name", name)
        object.__setattr__(self, "_value", value)

    def __setattr__(self, key, value):
        raise AttributeError("a secret can't be changed")

    def __repr__(self):
        return "[secret %s]" % self.name

    __str__ = __repr__
    __hash__ = None

    def __eq__(self, other):
        # Compared in a time that depends only on the lengths, so timing tells nothing of how much matched.
        import hmac
        theirs = other._value if isinstance(other, Secret) else other
        if not isinstance(theirs, str):
            return False
        return hmac.compare_digest(self._value.encode("utf-8"), theirs.encode("utf-8"))

    def __ne__(self, other):
        return not self.__eq__(other)


def secret(name):
    """the secret "NAME": read from the environment; missing or empty is a failure."""
    import os
    value = os.environ.get(name, "")
    if value == "":
        raise SecretMissing("The secret \"%s\" is not set. Set the environment variable %s where the program runs (never in the program itself)." % (name, name))
    return Secret(name, value)


def _secret_header(using, method, url):
    key, header = using
    if any(c in key._value for c in "\r\n\0"):
        raise CallFailed("%s %s was not called: the secret \"%s\" has a line break in it, so it can't be sent in a header." % (method, url, key.name))
    return {header: key._value} if header else {"Authorization": "Bearer " + key._value}


_ANSWER_STATUS = [None]


def answer_status(status):
    """Give … with status 201: the status this request answers with (a direct call in a test ignores it)."""
    _ANSWER_STATUS[0] = status


_ANSWER_COOKIES = []


def answer_cookie(name, text):
    """Set the cookie "session" to token (None: Remove the cookie): sent with this request's answer."""
    _ANSWER_COOKIES.append((name, text))


def _cookie_value(header, name):
    """A cookie's text from a request's Cookie header, or None."""
    for part in (header or "").split(";"):
        key, equals, value = part.partition("=")
        if equals and key.strip() == name:
            try:
                return _decoded_part(value.strip())
            except ValueError:
                return None
    return None


def _cookie_header(name, text, host):
    """The Set-Cookie header. Page scripts can't read such a cookie (HttpOnly), other sites can't send it
    (SameSite=Strict), and away from this machine it travels only over https (Secure)."""
    import urllib.parse
    here = re.match(r"(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?\Z", host or "", re.I)
    kept = "" if text is None else urllib.parse.quote(text, safe="!'()*")
    return "%s=%s; Path=/; HttpOnly; SameSite=Strict%s%s" % (name, kept, "" if here else "; Secure", "; Max-Age=0" if text is None else "")


def stop_with(message, status):
    """Stop with "…" and status 404: a Stop that an endpoint answers with that status."""
    error = Stop(message)
    error.status = status
    return error


def data_json(v):
    """A value as JSON data, written by its kind: whole numbers as numbers (text when too large), numbers and money as
    exact text, dates as "2026-11-28", records as objects. The same on every target."""
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, str):
        return _json_string(v)
    if isinstance(v, int):
        return _whole_json(v)
    if isinstance(v, Decimal):
        return '"%s"' % v
    if isinstance(v, Money):
        return '"%s"' % _money_text(v.amount)
    if isinstance(v, date):
        return '"%s"' % v.isoformat()
    if isinstance(v, (list, tuple)):
        return "[%s]" % ",".join([data_json(x) for x in v])
    if isinstance(v, dict):
        out = []
        for k, x in v.items():
            if not isinstance(k, str):
                raise KindMismatch("A JSON object's keys are text, but one is %s." % show(k))
            out.append("%s:%s" % (_json_string(k), data_json(x)))
        return "{%s}" % ",".join(out)
    if is_dataclass(v):
        alts = getattr(type(v), "__thunder_alts__", None)
        # An alternative of a data type: "which" and the fields it has.
        names = [f.name for f in fields(v)] if alts is None else ["which", *alts.get(v.which, ())]
        return "{%s}" % ",".join(["%s:%s" % (_json_string(_sent_name(n)), data_json(getattr(v, n))) for n in names])
    raise KindMismatch("%s can't be sent as JSON." % show(v))


def _unreachable_reason(error):
    """Why a service could not be reached, in words that are the same on every target."""
    import http.client
    import socket
    import ssl
    import zlib
    reason = getattr(error, "reason", error)
    if isinstance(reason, (TimeoutError, socket.timeout)):
        return "no answer within 30 seconds"
    if isinstance(reason, ConnectionRefusedError):
        return "nothing is answering there"
    if isinstance(reason, socket.gaierror):
        return "the address could not be found"
    if isinstance(reason, (ConnectionError, http.client.IncompleteRead)):
        return "the connection closed before the whole answer came"
    if isinstance(reason, ssl.SSLError):
        return "a secure connection could not be made"
    if isinstance(reason, (zlib.error, EOFError, http.client.HTTPException)):
        return "the answer could not be read"
    return str(reason)


def _call_address(url):
    """An address as it is sent (its spaces and letters outside ASCII encoded). A ValueError says why it can't be."""
    import urllib.parse
    if not isinstance(url, str) or not re.match(r"[\x00-\x20]*https?://", url, re.I):
        raise ValueError("the address should start with http:// or https://")
    try:
        parts = urllib.parse.urlsplit(re.sub(r"[\t\r\n]", "", url.strip("".join(map(chr, range(0x21))))))
        host, port = parts.hostname, parts.port
        if host and ":" in host:
            host = "[%s]" % host
        elif host:
            host = host.encode("idna").decode("ascii")
        if not host or re.search(r"[\x00-\x20%<>^|]", host):
            raise ValueError
    except ValueError:
        raise ValueError("the address can't be read") from None
    if parts.username or parts.password:
        raise ValueError("the address can't have a password in it")
    path = urllib.parse.quote(parts.path.replace("\\", "/") or "/", safe="%/:@!$&'()*+,;=~[]|")
    query = urllib.parse.quote(parts.query, safe="%/:@!$&()*+,;=~[]|?\x60{}^\\")
    return "%s://%s%s%s%s" % (parts.scheme, host, "" if port is None else ":%d" % port, path, "?" + query if query else "")


def _answer_text(reply):
    """An answer as text: unpacked when it was sent compressed, and read as UTF-8."""
    import zlib
    data = reply.read()
    packed = (reply.headers.get("Content-Encoding") or "").strip().lower()
    if data and packed in ("gzip", "x-gzip", "deflate"):
        try:
            data = zlib.decompress(data, 47)
        except zlib.error:
            if packed != "deflate":
                raise
            data = zlib.decompress(data, -15)
    text = data.decode("utf-8", "replace")
    return text[1:] if text.startswith("\ufeff") else text


def _call(method, url, data, extra=None):
    """Call a service, following where it redirects to: (status, text). Redirects are followed as on every target."""
    import urllib.error
    import urllib.parse
    import urllib.request

    class Stay(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args):
            return None

    Stay.http_error_308 = urllib.request.HTTPRedirectHandler.http_error_302
    opener = urllib.request.build_opener(Stay)
    for _ in range(21):
        headers = {"Accept": "application/json"}
        if data is not None:
            headers["Content-Type"] = "application/json"
        headers.update(extra or {})
        request = urllib.request.Request(_call_address(url), data=data, method=method, headers=headers)
        try:
            with opener.open(request, timeout=30) as reply:
                return reply.status, _answer_text(reply)
        except urllib.error.HTTPError as error:
            with error:
                to = error.headers.get("Location")
                # A call that sends a secret is not redirected: the secret only goes where the program says.
                if error.code not in (301, 302, 303, 307, 308) or not to or extra:
                    return error.code, _answer_text(error)
                url = urllib.parse.urljoin(url, to)
                if urllib.parse.urlsplit(url).scheme.lower() not in ("http", "https"):
                    raise ValueError("it redirected to an address that is not http or https") from None
                if (error.code in (301, 302) and method == "POST") or (error.code == 303 and method not in ("GET", "HEAD")):
                    method, data = "GET", None
    raise ValueError("it redirected too many times")


def http_call(method, url, body, read_as, using=None):
    """the answer from GET "…": the answer's text, or records read from it (read_as = (record, kinds, many)).
    using = (secret, header or None): sent as Authorization: Bearer, or in the header named."""
    import http.client
    import zlib
    where = "The answer from %s %s" % (method, url)
    data = data_json(body).encode("utf-8") if body is not None else None
    try:
        status, text = _call(method, url, data, _secret_header(using, method, url) if using else None)
    except (OSError, ValueError, EOFError, zlib.error, http.client.HTTPException) as error:  # URLError is an OSError
        raise CallFailed("%s %s could not be reached (%s)." % (method, url, _unreachable_reason(error)))
    if using and 300 <= status <= 399:
        raise CallFailed("%s %s answered %d, a redirect. A call that sends a secret is not redirected, so the secret only goes to the address the program names: call the new address instead." % (method, url, status))
    if not 200 <= status <= 299:
        shown = text.strip().replace(using[0]._value, "[secret %s]" % using[0].name) if using else text.strip()
        raise CallFailed("%s %s answered %d: %s" % (method, url, status, shown[:300]))
    if read_as is None:
        return text
    cls, kinds, many = read_as
    try:
        answer = _read_data(text)
    except ValueError:
        raise ConversionFailed("%s is not JSON Thunder can read." % where)
    if many:
        if not isinstance(answer, list):
            raise ConversionFailed("%s should be a list, written [ … ]." % where)
        return [_record_from(row, cls, kinds, "%s, item %d" % (where, i + 1), "it has") for i, row in enumerate(answer)]
    return _record_from(answer, cls, kinds, where, "it has")


def _input_value(raw, kind, where, from_text):
    """A request's input read by its kind. Path and query parts are text, so yes/no is written yes, no, true, or false."""
    plain = kind.lstrip("?")
    if from_text and plain == "bool" and isinstance(raw, str) and raw.lower() in ("yes", "no", "true", "false"):
        raw = raw.lower() in ("yes", "true")
    return _store_decode(raw, kind, where, "the request has")


def _decoded_part(part):
    """A part of a path with its %XX read, or a ValueError."""
    import urllib.parse
    if re.search(r"%(?![0-9A-Fa-f]{2})", part):
        raise ValueError(part)
    return urllib.parse.unquote_to_bytes(part).decode("utf-8")


def _decoded_parts(path):
    try:
        return [_decoded_part(p) for p in path.split("/") if p]
    except ValueError:
        return None


class _BadRequest(Exception):
    pass


def _request_body(headers, rfile):
    """The bytes a request sends, whole or in chunks."""
    if "chunked" in (headers.get("Transfer-Encoding") or "").lower():
        data = b""
        while True:
            size = rfile.readline(1000).split(b";")[0].strip()
            if not re.fullmatch(rb"[0-9A-Fa-f]{1,8}", size):
                raise _BadRequest
            if int(size, 16) == 0:
                while rfile.readline(65536).strip():
                    pass
                return data
            data += rfile.read(int(size, 16))
            rfile.readline(1000)
    length = (headers.get("Content-Length") or "0").strip()
    if not re.fullmatch(r"[0-9]{1,15}", length):
        raise _BadRequest
    return rfile.read(int(length))


def _serve(routes):
    """Answer requests on this machine, one at a time, until stopped (Ctrl+C). Stored lists are saved after each
    request that finishes well."""
    import os
    import threading
    import urllib.parse
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    host = os.environ.get("THUNDER_HOST", "127.0.0.1")
    port = int(os.environ.get("THUNDER_PORT", "8080"))
    table = []
    for method, path, handler, inputs in routes:
        parts = [(p, (_decoded_parts(p) or [p])[0]) for p in path.split("/") if p]
        table.append((method, path, parts, handler, inputs))
    one_at_a_time = threading.Lock()
    deepest = sys.getrecursionlimit()

    def match(parts, request_parts):
        if len(parts) != len(request_parts):
            return None
        found = {}
        for (want, text), got in zip(parts, request_parts):
            if want.startswith("{") and want.endswith("}"):
                found[want[1:-1].strip().lower()] = got
            elif text != got:
                return None
        return found

    def target(asked):
        """The path a request asks for, its decoded parts (None when they can't be read), and its query."""
        asked = re.sub(r"#.*\Z", "", re.sub(r"\Ahttps?://[^/?#]*", "", asked, flags=re.I), flags=re.S)
        path, _, query = asked.partition("?")
        path = "/" + path.lstrip("/")
        pairs = [p.partition("=") for p in query.split("&") if p]
        plain = lambda text: urllib.parse.unquote(text.replace("+", " "), errors="replace")  # noqa: E731
        return path, _decoded_parts(path), {plain(k): plain(v) for k, _, v in pairs}

    class Handler(BaseHTTPRequestHandler):
        server_version = "Thunder"
        timeout = 30  # a connection that sends nothing is closed

        def send_json(self, status, text, cookies=()):
            data = text.encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            for name, kept in cookies:
                self.send_header("Set-Cookie", _cookie_header(name, kept, self.headers.get("Host")))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(data)
            print("%s %s -> %d" % (self.command, self.path, status), flush=True)

        def answer(self, status, value):
            self.send_json(status, data_json(value))

        def handle_any(self):
            try:
                sent = _request_body(self.headers, self.rfile)
            except _BadRequest:
                return self.answer(400, {"problem": "The request's body can't be read."})
            with one_at_a_time:
                # An endpoint may nest calls as deeply as a program can: the server's own frames are not counted.
                depth, frame = 0, sys._getframe()
                while frame is not None:
                    depth, frame = depth + 1, frame.f_back
                sys.setrecursionlimit(deepest + depth - 2)
                self.handle_one(sent)

        def handle_one(self, sent):
            path_asked, request_parts, query = target(self.path)
            if request_parts is None:
                return self.answer(400, {"problem": "The address %s can't be read." % path_asked})
            # When two endpoints fit, literal parts win over {parts}, then the first one written.
            chosen, rank, methods = None, None, []
            for method, path, parts, handler, inputs in table:
                found = match(parts, request_parts)
                if found is None:
                    continue
                methods.append(method)
                if method == self.command:
                    literal = [want.startswith("{") and want.endswith("}") for want, _ in parts]
                    if rank is None or literal < rank:
                        chosen, rank = (method, path, handler, inputs, found), literal
            if chosen is None:
                if methods:
                    return self.answer(405, {"problem": "%s answers only %s." % (path_asked, ", ".join(methods))})
                return self.answer(404, {"problem": "Nothing here answers %s %s." % (self.command, path_asked)})
            method, path, handler, inputs, found = chosen
            body = {}
            if sent:
                try:
                    body = _read_data(sent.decode("utf-8"))
                except ValueError:
                    return self.answer(400, {"problem": "The request's body is not JSON Thunder can read."})
                if not isinstance(body, dict):
                    return self.answer(400, {"problem": "The request's body should be a JSON object, written { … }."})
            args = {}
            try:
                for text, py_name, kind, source, has_default in inputs:
                    key = text.lower()
                    if source.startswith("cookie "):
                        # Never taken from the address or the body: anyone can write those.
                        kept = _cookie_value(self.headers.get("Cookie"), source[7:])
                        if kept is not None:
                            args[py_name] = _input_value(kept, kind, '"%s"' % text, True)
                        elif not has_default:
                            if not kind.startswith("?"):
                                return self.answer(400, {"problem": "%s %s needs the cookie \"%s\"." % (method, path, source[7:])})
                            args[py_name] = None
                    elif source == "path":
                        args[py_name] = _input_value(found[key], kind, '"%s"' % text, True)
                    elif key in query:
                        args[py_name] = _input_value(query[key], kind, '"%s"' % text, True)
                    elif py_name in query:
                        args[py_name] = _input_value(query[py_name], kind, '"%s"' % text, True)
                    elif text in body or key in body or py_name in body:
                        raw = body[text] if text in body else body[key] if key in body else body[py_name]
                        args[py_name] = _input_value(raw, kind, '"%s"' % text, False)
                    elif not has_default:
                        if kind.startswith("?"):
                            args[py_name] = None
                        else:
                            return self.answer(400, {"problem": "%s %s needs %s (%s)." % (method, path, text, _STORE_KINDS.get(kind, kind))})
            except ThunderError as error:
                return self.answer(400, {"problem": explain(error)})
            _ANSWER_STATUS[0] = None
            _ANSWER_COOKIES.clear()
            # A request that does not finish well changes nothing: stored lists are put back, and nothing is saved.
            back = _stores_now()
            try:
                data = data_json(handler(**args))
                _save_stores()
            except Exception as error:  # noqa: BLE001 - reported in Thunder words, the server keeps answering
                back()
                if isinstance(error, Stop):
                    return self.answer(getattr(error, "status", 400), {"problem": explain(error)})
                if isinstance(error, RuleBroken):
                    return self.answer(422, {"problem": explain(error)})
                return self.failed(error)
            self.send_json(_ANSWER_STATUS[0] or 200, data, list(_ANSWER_COOKIES))

        def failed(self, error):
            print(describe_error(error), file=sys.stderr, flush=True)
            return self.answer(500, {"problem": explain(error)})

        def __getattr__(self, name):
            if name.startswith("do_"):  # every method: the ones no endpoint answers get 404 or 405
                return self.handle_any
            raise AttributeError(name)

        def log_message(self, *args):
            pass

    class Server(ThreadingHTTPServer):
        daemon_threads = True
        request_queue_size = 128

        def handle_error(self, request, client_address):
            pass  # a connection that broke off: nobody to answer

    if hasattr(threading, "stack_size"):
        threading.stack_size(64 * 1024 * 1024)
    try:
        server = Server((host, port), Handler)
    except OSError as error:
        import errno
        if error.errno == errno.EADDRINUSE:
            print("Port %d is already in use. Choose another, for example --port %d." % (port, port + 1), file=sys.stderr)
        else:
            print("Could not answer on %s:%d (%s)." % (host, port, errno.errorcode.get(error.errno, error)), file=sys.stderr)
        sys.exit(1)
    print("Thunder is answering on http://%s:%d" % (host, port), flush=True)
    for method, path, handler, inputs in routes:
        print("  %s %s" % (method, path), flush=True)
    print("Press Ctrl+C to stop.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("Stopped answering.", flush=True)
    finally:
        server.server_close()


def run(main, file=None, routes=None):
    """Runs a generated program; an error is reported against the Thunder line, then the program exits with 1.
    Stored lists are filled first and saved only when the program finishes well. With endpoints, it then answers
    requests until stopped."""
    if sys.version_info < (3, 11):
        sys.setrecursionlimit(sys.getrecursionlimit() + 1)  # (it counts one call more than newer Pythons do)
    try:
        _fill_stores()
        main()
        _save_stores()
    except KeyboardInterrupt:
        raise
    except Exception as error:  # noqa: BLE001 - every error is reported in Thunder words
        print(describe_error(error), file=sys.stderr)
        sys.exit(1)
    if routes:
        _serve(routes)


def run_tests(modules):
    """Runs every Test block (THUNDER_TESTS in each module). Prints one line per test; exits 1 if any failed."""
    passed = failed = 0
    for module in modules:
        source = getattr(module, "THUNDER_SOURCE", module.__name__)
        for name, test, line in getattr(module, "THUNDER_TESTS", []):
            for store in _STORES:  # each Test starts with empty stored lists
                store[-1].clear()
            try:
                test()
            except Exception as error:  # noqa: BLE001
                failed += 1
                print("FAIL  %s (%s, line %d)" % (name, source, line))
                print("      " + describe_error(error))
            else:
                passed += 1
                print("PASS  %s (%s, line %d)" % (name, source, line))
    total = passed + failed
    print("%d test%s: %d passed, %d failed" % (total, "" if total == 1 else "s", passed, failed))
    sys.exit(1 if failed else 0)
`;
