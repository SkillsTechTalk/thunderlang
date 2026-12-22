/** The rule as the app has it today. Amounts are whole cents. */
export function deliveryFee(totalCents: number, member: boolean): number {
  if (totalCents < 0) throw new Error("a total can't be negative");
  return member || totalCents >= 5000 ? 0 : 495;
}
