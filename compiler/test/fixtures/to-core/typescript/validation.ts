// check validUsername: [["ada"], [""], ["ab"]]
// check ageGroup: [[3], [13], [19], [20], [65]]
// check pick: [[["a", "b"], 1], [["a"], 5]]
// check tally: [[["a", "b", "a"], "a"]]
// check joinNames: [[["Ada", "Grace"]], [[]]]
export function validUsername(name: string): boolean {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    return false;
  }
  return trimmed.length >= 3 && trimmed.length <= 16;
}

export function ageGroup(age: number): string {
  if (age < 13) {
    return "child";
  } else if (age < 20) {
    return "teen";
  } else if (age < 65) {
    return "adult";
  }
  return "senior";
}

export function pick(items: string[], i: number): string {
  return items[i];
}

export function tally(words: string[], wanted: string): number {
  let n = 0;
  for (const w of words) {
    if (w === wanted) {
      n += 1;
    }
  }
  return n;
}

export function joinNames(names: string[]): string {
  return names.join(", ");
}
