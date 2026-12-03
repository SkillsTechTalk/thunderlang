// Lists with a small function, typed.
// check openTitles: [[[{"title": "a", "done": false}, {"title": "b", "done": true}]], [[]]]
// check allDone: [[[{"title": "a", "done": false}]], [[{"title": "a", "done": true}]], [[]]]
// check startingWith: [[["apple", "avocado", "banana"], "a"], [[], "a"], [["Apple"], "a"]]
// check longOnes: [[["apple", "fig", "banana"], 3]]
// check countOpen: [[[{"title": "a", "done": false}, {"title": "b", "done": true}, {"title": "c", "done": false}]]]
interface Task {
  title: string;
  done: boolean;
}

export function openTitles(tasks: Task[]): string[] {
  return tasks.filter((t: Task) => !t.done).map((t) => t.title);
}

export function allDone(tasks: Task[]): boolean {
  return tasks.every((t) => t.done === true);
}

export function startingWith(words: string[], start: string): string[] {
  return words.filter((w) => w.startsWith(start));
}

export function longOnes(words: string[], least: number): string[] {
  return words.filter((w) => w.length > least);
}

export function countOpen(tasks: Task[]): number {
  return tasks.filter((t) => t.done === false).length;
}
