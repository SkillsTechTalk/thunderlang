# check floor_div: [[-7, 2], [7, -2], [7, 2], [0, 5]]
# check modulo: [[-7, 3], [7, -3]]
# check huge: [[123456789012, 987654321098]]
# check mixed: [[1, 2.5], [2, 2]]
# check join: [["a", 1]]
# check show: [[{"$float": 3}], [2]]
# check shout: [["straße"], ["ada"]]
# check has: [[[1, 2, 3], 2], [["a"], "b"]]
# check at: [[[10, 20, 30], 0], [[10, 20, 30], -1], [[10, 20], 5]]
# check last_or: [[[]], [[4, 5]]]
# check maybe: [[true], [false]]
# check half: [[{"$float": 7}], [7]]
def floor_div(a, b)
  q = a.to_i / b.to_i
  q
end

def modulo(a, b)
  a % b
end

def huge(a, b)
  a * b
end

def mixed(a, b)
  total = 0
  total = a + b
  total
end

def join(s, n)
  s + n
end

def show(x)
  puts x
end

def shout(s)
  s.upcase
end

def has(xs, x)
  xs.include?(x)
end

def at(xs, i)
  xs[i]
end

def last_or(xs)
  xs.last
end

def maybe(flag)
  if flag
    "yes"
  end
end

def half(x)
  x / 2
end
