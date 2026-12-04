// check Counter.bump: [[{"count": 0, "step": 2}], [{"count": 5, "step": 1}]]
// check Counter.over: [[{"count": 10, "step": 1}, 5], [{"count": 1, "step": 1}, 5]]
export class Counter {
  private count: number = 0;
  readonly step: number;

  constructor(step: number) {
    this.step = step;
  }

  bump(): number {
    this.count = this.count + this.step;
    return this.count;
  }

  over(limit: number): boolean {
    return this.count > limit;
  }
}
