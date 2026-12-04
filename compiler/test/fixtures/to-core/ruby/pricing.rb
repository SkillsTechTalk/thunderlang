# check subtotal: [[[199, 250, 1000]], [[]], [[1.5, 2.25]]]
# check discount: [[15000, true], [15000, false], [9999, true]]
# check shipping: [[0], [4999], [5000]]
# check grade: [[95], [72], [40]]
# check report: [[3, 1500]]
# check per_person: [[1000, 3], [-1000, 3], [10, 0]]
# check bucket: [[7], [-7], [0]]
# check label: [["Ada", 2]]
# check valid_username?: [["ada"], [""], ["ab"], ["  ada  "]]
# check first_name: [[["Ada", "Grace"]], [[]]]
# check big: [[50000, 50000]]
# check count_long: [[["a", "abcd", "abcdef"], 3]]
FREE_SHIPPING = 5000

def subtotal(prices)
  total = 0
  prices.each do |p|
    total += p
  end
  total
end

def discount(amount, member)
  if member && amount >= 10000
    return amount * 10 / 100
  end
  0
end

def shipping(amount)
  return 0 if amount == 0
  return 0 if amount >= FREE_SHIPPING
  499
end

def grade(score)
  if score >= 90
    "A"
  elsif score >= 70
    "B"
  else
    "C"
  end
end

def report(items, total)
  puts "items: #{items}"
  puts "total: #{total}"
end

def per_person(total, people)
  raise ArgumentError, "no people" if people == 0
  share = total / people
  share
end

def bucket(n)
  n % 3
end

def label(name, count)
  "#{name} x#{count}"
end

def valid_username?(name)
  trimmed = name.strip
  return false if trimmed.empty?
  trimmed.length >= 3
end

def first_name(names)
  raise "no names" if names.empty?
  names.first
end

def big(a, b)
  a * b
end

def count_long(words, min)
  count = 0
  words.each do |w|
    count += 1 if w.length > min
  end
  count
end
