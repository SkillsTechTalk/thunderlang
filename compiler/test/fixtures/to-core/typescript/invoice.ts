// check lineTotal: [[19.99, 3], [0, 4]]
// check invoiceTotal: [[[10, 20.5, 3.25], 0.07], [[], 0.07]]
// check status: [[0, 100], [40, 100], [100, 100], [120, 100]]
// check overdue: [[10, 30], [31, 30]]
// check summary: [["INV-1", 3]]
// check average: [[[2, 4, 9]], [[]]]
const TAX_RATE: number = 0.07;

export function lineTotal(price: number, quantity: number): number {
  return price * quantity;
}

export function invoiceTotal(lines: number[], taxRate: number): number {
  let sum = 0;
  for (const amount of lines) {
    sum += amount;
  }
  return sum + sum * taxRate;
}

export function status(paid: number, due: number): string {
  if (paid <= 0) {
    return "unpaid";
  } else if (paid < due) {
    return "partly paid";
  } else if (paid === due) {
    return "paid";
  }
  return "overpaid";
}

export function overdue(days: number, terms: number): boolean {
  return days > terms;
}

export function summary(id: string, items: number): string {
  return `${id}: ${items} items`;
}

export function average(values: number[]): number {
  if (values.length === 0) {
    throw new Error("no values");
  }
  let total = 0;
  for (const v of values) {
    total += v;
  }
  return total / values.length;
}
