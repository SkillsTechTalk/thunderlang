// The one place the app asks for a delivery fee. The same as delivery.py: "old" answers unless you say otherwise.
import { deliveryFee as oldFee } from './deliveryOld.ts';
import { delivery_fee as rule } from './generated/typescript/delivery_rule.ts';
import { money, show } from './generated/typescript/thunder_runtime.mjs';

export type Who = 'old' | 'compare' | 'thunder';

function thunderFee(totalCents: number, member: boolean): number {
  if (!Number.isInteger(totalCents)) throw new Error(`${totalCents} is not whole cents`);
  const sign = totalCents < 0 ? '-' : '', n = Math.abs(totalCents);
  const fee = rule(money(`${sign}${Math.floor(n / 100)}.${String(n % 100).padStart(2, '0')}`), member);
  return Math.round(Number(show(fee).replace(/[$,]/g, '')) * 100);
}

export function deliveryFee(totalCents: number, member: boolean, who: Who = 'old', warn: (text: string) => void = console.warn): number {
  if (who === 'thunder') return thunderFee(totalCents, member);
  if (who !== 'compare') return oldFee(totalCents, member);
  const ask = (f: (t: number, m: boolean) => number) => { try { return { fee: f(totalCents, member) }; } catch (stopped) { return { stopped }; } };
  const old = ask(oldFee), now = ask(thunderFee); // nothing that happens in the second one reaches the customer
  if (old.fee !== now.fee) warn(`delivery differs: totalCents=${totalCents} member=${member} old=${old.fee ?? 'stopped'} thunder=${now.fee ?? 'stopped'}`);
  if ('stopped' in old) throw old.stopped;
  return old.fee!;
}
